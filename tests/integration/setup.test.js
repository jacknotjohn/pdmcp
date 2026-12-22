// User Story 1: an agent sets up a session (REST).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, tokenFromLink } from '../helpers.js';

let srv;
test.before(async () => {
  srv = await startServer();
});
test.after(async () => {
  await srv.close();
});

const MESSY = `# Q3 ideas
- Dark mode
- Dark-mode support
- SSO with Okta: enterprise sign-in
- Bulk edit
- Usage alerts - warn customers before they hit plan limits
- Audit log`;

test('template describes cards, formats and limits', async () => {
  const r = await srv.get('/api/v1/template');
  assert.equal(r.status, 200);
  assert.equal(r.body.schema.properties.title.maxLength, 80);
  assert.ok(r.body.guidance.length > 3);
  assert.deepEqual(r.body.limits.items_per_session, { min: 3, max: 60 });
});

test('messy import: preview with duplicate and missing-description warnings, nothing saved', async () => {
  const r = await srv.post('/api/v1/import', { body: { content: MESSY } });
  assert.equal(r.status, 200);
  assert.equal(r.body.format_detected, 'markdown');
  assert.equal(r.body.count, 6);
  const dup = r.body.warnings.find((w) => w.code === 'DUPLICATE_LIKELY');
  assert.deepEqual(dup.items, [0, 1]);
  const missing = r.body.warnings.find((w) => w.code === 'MISSING_DESCRIPTION');
  assert.deepEqual(missing.items, [0, 1, 3, 5]);
  assert.ok(r.body.suggested_questions.length >= 1);
  assert.equal(srv.db.prepare('SELECT COUNT(*) n FROM sessions').get().n, 0);
});

test('draft lifecycle: create → validate (warnings, not blockers) → publish → links', async () => {
  const preview = await srv.post('/api/v1/import', { body: { content: MESSY } });
  const created = await srv.post('/api/v1/sessions', {
    body: { title: 'Q3 roadmap', items: preview.body.items, settings: { target: 80 } },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.session.status, 'draft');
  const admin = created.body.admin_token;
  assert.ok(Buffer.from(admin, 'base64url').length >= 16);
  assert.match(created.body.links.admin, /\/admin#/);
  const codes = created.body.warnings.map((w) => w.code);
  for (const c of ['DUPLICATE_LIKELY', 'MISSING_DESCRIPTION', 'LONG_SESSION', 'NO_GROUPS']) assert.ok(codes.includes(c), c);

  // Open link does not work while the session is a draft.
  const openToken = tokenFromLink(created.body.links.open);
  const join = await srv.post('/api/v1/join', { token: openToken, body: { name: 'Early' } });
  assert.equal(join.status, 409);
  assert.equal(join.body.error.code, 'SESSION_NOT_OPEN');

  const v = await srv.post('/api/v1/admin/validate', { token: admin });
  assert.equal(v.body.ready, true);
  assert.deepEqual(v.body.blocking, []);
  assert.ok(v.body.warnings.some((w) => w.code === 'LONG_SESSION'));
  assert.ok(v.body.suggested_questions.some((q) => /intentional/.test(q)));

  // Revise: drop the duplicate, add descriptions, add groups, accept the long target as-is.
  const items = created.body.session.items;
  await srv.del(`/api/v1/admin/items/${items[1].id}`, { token: admin });
  for (const it of items.filter((i) => !i.description && i.id !== items[1].id)) {
    const r = await srv.patch(`/api/v1/admin/items/${it.id}`, { token: admin, body: { description: `Why ${it.title} matters.` } });
    assert.equal(r.status, 200);
  }
  await srv.patch('/api/v1/admin/session', { token: admin, body: { settings: { groups: ['Eng', 'Sales'] } } });
  const v2 = await srv.post('/api/v1/admin/validate', { token: admin });
  const codes2 = v2.body.warnings.map((w) => w.code);
  assert.ok(!codes2.includes('DUPLICATE_LIKELY'));
  assert.ok(!codes2.includes('MISSING_DESCRIPTION'));
  assert.ok(codes2.includes('LONG_SESSION'));

  const pub = await srv.post('/api/v1/admin/publish', { token: admin });
  assert.equal(pub.status, 200);
  assert.equal(pub.body.session.status, 'open');
  assert.equal(pub.body.session.settings.target, 80);
  assert.match(pub.body.links.open, /\/join#/);

  const people = await srv.post('/api/v1/admin/participants', {
    token: admin,
    body: { participants: [{ name: 'Ana', group: 'eng' }, { name: 'Raj', group: 'Sales' }] },
  });
  assert.equal(people.status, 201);
  assert.equal(people.body.participants[0].group, 'Eng');
  const me = await srv.get('/api/v1/me', { token: tokenFromLink(people.body.participants[0].link) });
  assert.equal(me.body.name, 'Ana');
  // Personal links can be shown again later.
  const list = await srv.get('/api/v1/admin/participants', { token: admin });
  assert.equal(list.body.participants[0].link, people.body.participants[0].link);
});

test('hard limits reject with a clear message: fewer than 3 or more than 60 cards', async () => {
  const two = await srv.post('/api/v1/sessions', { body: { title: 'Two', items: ['A', 'B'] } });
  assert.equal(two.status, 201); // drafts may be short
  const pub = await srv.post('/api/v1/admin/publish', { token: two.body.admin_token });
  assert.equal(pub.status, 422);
  assert.equal(pub.body.error.code, 'LIMIT_ITEMS');
  assert.match(pub.body.error.message, /3-60/);

  const many = Array.from({ length: 61 }, (_, i) => `Feature ${i}`);
  const big = await srv.post('/api/v1/sessions', { body: { title: 'Big', items: many } });
  assert.equal(big.status, 422);
  assert.equal(big.body.error.code, 'LIMIT_ITEMS');
});

test('participant limit and unknown groups are rejected', async () => {
  const c = await srv.post('/api/v1/sessions', { body: { title: 'P', items: ['A', 'B', 'C'], settings: { groups: ['Eng'] } } });
  const admin = c.body.admin_token;
  const bad = await srv.post('/api/v1/admin/participants', { token: admin, body: { participants: [{ name: 'X', group: 'Legal' }] } });
  assert.equal(bad.status, 400);
  const lots = Array.from({ length: 101 }, (_, i) => ({ name: `P${i}` }));
  const over = await srv.post('/api/v1/admin/participants', { token: admin, body: { participants: lots } });
  assert.equal(over.status, 422);
  assert.equal(over.body.error.code, 'LIMIT_PARTICIPANTS');
});

test('invalid tokens get one uniform message', async () => {
  const a = await srv.get('/api/v1/admin/session', { token: 'x'.repeat(43) });
  const b = await srv.get('/api/v1/admin/session');
  const c = await srv.get('/api/v1/me', { token: 'y'.repeat(43) });
  for (const r of [a, b, c]) {
    assert.equal(r.status, 401);
    assert.equal(r.body.error.message, a.body.error.message);
  }
});

test('bad input is a 400 with a helpful message', async () => {
  const r = await srv.post('/api/v1/sessions', { body: { items: ['A'] } });
  assert.equal(r.status, 400);
  assert.match(r.body.error.message, /title/);
  const bad = await fetch(`${srv.base}/api/v1/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
  assert.equal(bad.status, 400);
  const s = await srv.post('/api/v1/sessions', { body: { title: 'S', settings: { target: 0 } } });
  assert.equal(s.status, 400);
});

test('rate limits return 429 with retry guidance', async () => {
  const limited = await startServer({ rateLimits: { disabled: false, createPerHour: 2, votePerMinute: 100, generalPerMinute: 600 } });
  try {
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await limited.post('/api/v1/sessions', { body: { title: `S${i}` } })).status);
    assert.deepEqual(statuses, [201, 201, 429]);
    const r = await limited.post('/api/v1/sessions', { body: { title: 'again' } });
    assert.equal(r.body.error.code, 'RATE_LIMITED');
    assert.ok(r.body.error.details.retry_after_seconds > 0);
  } finally {
    await limited.close();
  }
});

test('current_setup lists what is decided; questions only cover what is not', async () => {
  const items = ['Alpha', 'Beta', 'Gamma'].map((title) => ({ title, description: `${title} does a thing` }));
  const fresh = (await srv.post('/api/v1/sessions', { body: { title: 'Setup check', items } })).body;
  const v1 = (await srv.post('/api/v1/admin/validate', { token: fresh.admin_token })).body;
  assert.ok(v1.current_setup.some((l) => l.startsWith('Groups: not set yet')));
  assert.ok(v1.current_setup.some((l) => l.startsWith('Deadline: not set yet')));
  assert.ok(v1.current_setup.some((l) => /suggested minimum, not a cap/.test(l)));
  assert.ok(v1.warnings.some((w) => w.code === 'NO_GROUPS'));
  assert.ok(v1.suggested_questions.some((q) => /deadline/i.test(q)));
  assert.ok(v1.suggested_questions.some((q) => /compare groups/i.test(q)));
  assert.ok(v1.suggested_questions.some((q) => /Who should vote/.test(q)));

  // The PM decides: no groups, a deadline, one named voter.
  const deadline = new Date(Date.now() + 86400000).toISOString();
  await srv.patch('/api/v1/admin/session', { token: fresh.admin_token, body: { settings: { groups: [], deadline } } });
  await srv.post('/api/v1/admin/participants', { token: fresh.admin_token, body: { participants: [{ name: 'Jack' }] } });
  const v2 = (await srv.post('/api/v1/admin/validate', { token: fresh.admin_token })).body;
  assert.ok(!v2.warnings.some((w) => w.code === 'NO_GROUPS'), 'groups: [] confirms one combined ranking');
  assert.deepEqual(v2.suggested_questions, []);
  assert.ok(v2.current_setup.includes('Groups: none (one combined ranking, on purpose)'));
  assert.ok(v2.current_setup.includes(`Deadline: ${deadline} (voting closes automatically)`));
  assert.ok(v2.current_setup.includes('Personal links: 1 (Jack)'));

  // An explicit "no deadline" also stops the question.
  await srv.patch('/api/v1/admin/session', { token: fresh.admin_token, body: { settings: { deadline: null } } });
  const v3 = (await srv.get('/api/v1/admin/session', { token: fresh.admin_token })).body;
  assert.ok(v3.current_setup.includes('Deadline: none (you close voting yourself)'));
  assert.ok(!v3.suggested_questions.some((q) => /deadline/i.test(q)));
});

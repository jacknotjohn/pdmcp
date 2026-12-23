// Feature 002: RICE scoring over the REST API (setup, estimates, revisions, results, exports, copy).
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

const CARDS = [
  { title: 'Alpha', description: 'First', known: { reach: 3 } },
  { title: 'Bravo', description: 'Second' },
  { title: 'Charlie', description: 'Third', known: { confidence: { value: 80, mode: 'suggested' } } },
  { title: 'Delta', description: 'Fourth' },
];

async function riceSession({ settings = {}, items = CARDS } = {}) {
  const created = await srv.post('/api/v1/sessions', {
    body: { title: 'RICE test', exercise_type: 'rice', items, settings: { groups: ['Eng', 'Sales'], rice: { assignment: 'split' }, ...settings } },
  });
  assert.equal(created.status, 201, created.text);
  return created.body;
}

async function people(admin, list) {
  const r = await srv.post('/api/v1/admin/participants', { token: admin, body: { participants: list.map(([name, group]) => ({ name, group })) } });
  return Object.fromEntries(r.body.participants.map((p) => [p.name, tokenFromLink(p.link)]));
}

/** Answer every card the participant is shown, using answers[title] (or skip if missing). */
async function answerAll(token, answers) {
  for (let k = 0; k < 20; k++) {
    const next = await srv.get('/api/v1/me/next', { token });
    assert.equal(next.status, 200, next.text);
    if (!next.body.task) return;
    const t = next.body.task;
    const a = answers[t.item.title];
    const body = a ? { key: t.key, estimates: a.estimates, note: a.note } : { key: t.key, skipped: true };
    const r = await srv.post('/api/v1/me/responses', { token, body });
    assert.equal(r.status, 201, r.text);
  }
}

test('setup asks at most three structured questions, and answered ones drop out', async () => {
  const c = await srv.post('/api/v1/sessions', { body: { title: 'Fresh', exercise_type: 'rice', items: ['A', 'B', 'C'] } });
  assert.equal(c.status, 201);
  assert.deepEqual(c.body.setup_questions.map((q) => q.id), ['assignment', 'effort_unit', 'known_values']);
  for (const q of c.body.setup_questions) assert.equal(q.options.filter((o) => o.default).length, 1);
  assert.ok(c.body.suggested_questions.some((q) => q.startsWith('Who should estimate what?')));
  // The 001 standing questions (deadline, voters, groups) are not asked for RICE (FR-203).
  assert.ok(!c.body.suggested_questions.some((q) => /deadline|Who should vote/i.test(q)));
  assert.ok(c.body.current_setup.some((l) => l.startsWith('Who scores what: Everyone scores everything (default)')));
  assert.ok(c.body.current_setup.some((l) => l === 'Effort unit: person-months (default)'));
  assert.equal(c.body.session.settings.target, 3);

  const u = await srv.patch('/api/v1/admin/session', { token: c.body.admin_token, body: { settings: { rice: { effort_unit: 'person-weeks', known_values: 'none' } } } });
  assert.deepEqual(u.body.setup_questions.map((q) => q.id), ['assignment']);
  assert.ok(u.body.current_setup.includes('Effort unit: person-weeks'));
  assert.ok(u.body.current_setup.includes('Known values: none (everyone estimates)'));
  const v = await srv.post('/api/v1/admin/validate', { token: c.body.admin_token });
  assert.deepEqual(v.body.setup_questions.map((q) => q.id), ['assignment']);
});

test('pairwise sessions are unchanged: no setup questions, standing questions still asked', async () => {
  const c = await srv.post('/api/v1/sessions', { body: { title: 'Pairwise', items: ['A', 'B', 'C'] } });
  assert.deepEqual(c.body.setup_questions, []);
  assert.ok(c.body.suggested_questions.some((q) => /deadline/.test(q)));
  assert.equal(c.body.session.settings.rice, undefined);
  assert.equal(c.body.session.settings.target, 5);
});

test('split by expertise without an Eng group warns and asks which group estimates Effort', async () => {
  const c = await srv.post('/api/v1/sessions', { body: { title: 'No eng', exercise_type: 'rice', items: ['A', 'B', 'C'], settings: { groups: ['Dev', 'Sales'], rice: { assignment: 'split' } } } });
  assert.ok(c.body.warnings.some((w) => w.code === 'RICE_NO_ENG_GROUP'));
  assert.ok(c.body.suggested_questions.some((q) => q.startsWith('Which group should estimate Effort?')));
  const custom = await srv.patch('/api/v1/admin/session', { token: c.body.admin_token, body: { settings: { rice: { assignment: { effort: ['dev'], reach: ['Sales'], impact: ['Sales'], confidence: ['Sales'] } } } } });
  assert.equal(custom.status, 200, custom.text);
  assert.ok(!custom.body.warnings.some((w) => w.code === 'RICE_NO_ENG_GROUP'));
  assert.ok(custom.body.current_setup.some((l) => l.includes('Effort: Dev')));
  const bad = await srv.patch('/api/v1/admin/session', { token: c.body.admin_token, body: { settings: { rice: { assignment: { effort: ['Ops'] } } } } });
  assert.equal(bad.status, 400);
});

test('known values: validated, shown, editable and clearable', async () => {
  const c = await riceSession();
  const [alpha, , charlie] = c.session.items;
  assert.deepEqual(alpha.known, { reach: { value: 3, mode: 'locked' } });
  assert.deepEqual(charlie.known, { confidence: { value: 80, mode: 'suggested' } });
  assert.equal(c.setup_questions.find((q) => q.id === 'known_values'), undefined); // answered by giving values
  assert.ok(c.current_setup.some((l) => l.includes('"Alpha" Reach 3 locked')));
  const bad = await srv.post('/api/v1/sessions', { body: { title: 'x', exercise_type: 'rice', items: [{ title: 'A', known: { effort: 0 } }] } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error.message, /Effort/);
  const bad2 = await srv.post('/api/v1/sessions', { body: { title: 'x', exercise_type: 'rice', items: [{ title: 'A', known: { reach: 4 } }] } });
  assert.equal(bad2.status, 400);
  const upd = await srv.patch(`/api/v1/admin/items/${alpha.id}`, { token: c.admin_token, body: { known: { effort: { value: 2, mode: 'suggested' } } } });
  assert.deepEqual(upd.body.item.known, { effort: { value: 2, mode: 'suggested' } });
  const keep = await srv.patch(`/api/v1/admin/items/${alpha.id}`, { token: c.admin_token, body: { title: 'Alpha!' } });
  assert.deepEqual(keep.body.item.known, { effort: { value: 2, mode: 'suggested' } });
  const cleared = await srv.patch(`/api/v1/admin/items/${alpha.id}`, { token: c.admin_token, body: { known: null } });
  assert.equal(cleared.body.item.known, undefined);
  const added = await srv.post('/api/v1/admin/items', { token: c.admin_token, body: { items: [{ title: 'Echo', known: { impact: 0.5 } }] } });
  assert.deepEqual(added.body.added[0].known, { impact: { value: 0.5, mode: 'locked' } });
});

test('participants see only their factors, locked values are not asked, answers can be revised', async () => {
  const c = await riceSession();
  await srv.post('/api/v1/admin/publish', { token: c.admin_token });
  const t = await people(c.admin_token, [['Eve', 'Eng'], ['Sam', 'Sales']]);
  const eve = await srv.get('/api/v1/me/next', { token: t.Eve });
  assert.deepEqual(eve.body.task.factors.map((f) => f.factor), ['effort']);
  assert.equal(eve.body.task.factors[0].unit, 'person-months');
  assert.equal(eve.body.progress.target, 4);
  const sam = await srv.get('/api/v1/me/next', { token: t.Sam });
  assert.equal(sam.body.task.item.title, 'Alpha');
  assert.deepEqual(sam.body.task.factors.map((f) => f.factor), ['impact', 'confidence']); // Reach is locked
  assert.deepEqual(sam.body.task.known.map((k) => k.factor), ['reach']);

  const bad = await srv.post('/api/v1/me/responses', { token: t.Eve, body: { key: eve.body.task.key, estimates: { effort: -1 } } });
  assert.equal(bad.status, 400);
  const first = await srv.post('/api/v1/me/responses', { token: t.Eve, body: { key: eve.body.task.key, estimates: { effort: 2 }, note: 'first guess' } });
  assert.equal(first.status, 201);
  assert.equal(first.body.progress.answered, 1);
  const again = await srv.post('/api/v1/me/responses', { token: t.Eve, body: { key: eve.body.task.key, estimates: { effort: 3 }, note: 'revised' } });
  assert.equal(again.status, 201);
  assert.equal(again.body.progress.answered, 1);
  const mine = await srv.get(`/api/v1/me/task?key=${eve.body.task.key}`, { token: t.Eve });
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body.task.answer.estimates, { effort: 3 });
  assert.equal(mine.body.task.answer.note, 'revised');
  const none = await srv.get('/api/v1/me/task?key=nope', { token: t.Eve });
  assert.equal(none.status, 404);

  // A suggested value is offered as the starting point.
  await srv.post('/api/v1/me/responses', { token: t.Sam, body: { key: sam.body.task.key, estimates: { impact: 2, confidence: 100 } } });
  await srv.post('/api/v1/me/responses', { token: t.Sam, body: { key: (await srv.get('/api/v1/me/next', { token: t.Sam })).body.task.key, skipped: true } });
  const charlie = (await srv.get('/api/v1/me/next', { token: t.Sam })).body.task;
  assert.equal(charlie.item.title, 'Charlie');
  assert.equal(charlie.factors.find((f) => f.factor === 'confidence').suggested, 80);

  const me = await srv.get('/api/v1/me', { token: t.Sam });
  assert.equal(me.body.session.revisable, true);
  assert.equal(me.body.progress.cards.length, 4);
  assert.equal(me.body.progress.cards.find((x) => x.title === 'Bravo').skipped, true);
});

test('a group with nothing to score is warned about, and its members are told', async () => {
  const c = await srv.post('/api/v1/sessions', {
    body: { title: 'Idle group', exercise_type: 'rice', items: ['A', 'B', 'C'], settings: { groups: ['Eng', 'Sales', 'Legal'], rice: { assignment: { effort: ['Eng'], reach: ['Sales'], impact: ['Sales'], confidence: ['Sales'] } } } },
  });
  assert.ok(c.body.warnings.some((w) => w.code === 'RICE_GROUP_NOTHING_TO_SCORE' && w.message.startsWith('Legal')));
  await srv.post('/api/v1/admin/publish', { token: c.body.admin_token });
  const t = await people(c.body.admin_token, [['Lou', 'Legal']]);
  const next = await srv.get('/api/v1/me/next', { token: t.Lou });
  assert.equal(next.body.task, null);
  assert.equal(next.body.progress.nothing_to_score, true);
});

test('more than 15 cards: a length warning, never a block', async () => {
  const items = Array.from({ length: 16 }, (_, i) => `Card ${i + 1}`);
  const c = await srv.post('/api/v1/sessions', { body: { title: 'Long', exercise_type: 'rice', items } });
  assert.ok(c.body.warnings.some((w) => w.code === 'LONG_SESSION' && /16 cards/.test(w.message)));
  const pub = await srv.post('/api/v1/admin/publish', { token: c.body.admin_token });
  assert.equal(pub.body.session.status, 'open');
});

async function scoredSession() {
  const c = await riceSession();
  const admin = c.admin_token;
  await srv.post('/api/v1/admin/publish', { token: admin });
  const t = await people(admin, [['E1', 'Eng'], ['E2', 'Eng'], ['E3', 'Eng'], ['E4', 'Eng'], ['S1', 'Sales'], ['S2', 'Sales'], ['S3', 'Sales']]);
  const eff = (a, b, d, note) => ({ Alpha: { estimates: { effort: a } }, Bravo: { estimates: { effort: b }, note }, Charlie: { estimates: { effort: 2 } }, Delta: { estimates: { effort: d } } });
  await answerAll(t.E1, eff(1, 1, null, 'Reuse the existing flow'));
  await answerAll(t.E2, eff(1, 1, null, ''));
  await answerAll(t.E3, eff(1, 4, null, 'Needs a migration'));
  await answerAll(t.E4, eff(2, 6, null, 'Touches billing'));
  const sales = (charlie) => ({
    Alpha: { estimates: { impact: 2, confidence: 100 } },
    Bravo: { estimates: { reach: 1, impact: 1, confidence: 80 } },
    ...(charlie ? { Charlie: { estimates: charlie } } : {}),
    Delta: { estimates: { reach: 0.5, impact: 1, confidence: 50 } },
  });
  await answerAll(t.S1, sales({ reach: 2, impact: 1, confidence: 80 }));
  await answerAll(t.S2, sales({ reach: 2, impact: 1, confidence: 100 }));
  await answerAll(t.S3, { ...sales(null), Alpha: { estimates: { impact: 2, confidence: 80 } } }); // skips Charlie
  return { admin, t };
}

test('results: medians, hand-checked scores, ranking, flags, groups, warnings', async () => {
  const { admin } = await scoredSession();
  const r = await srv.get('/api/v1/admin/results', { token: admin });
  assert.equal(r.status, 200);
  const ex = r.body.exercise;
  const row = (title) => ex.ranking.find((x) => x.title === title);
  assert.deepEqual(ex.ranking.map((x) => [x.title, x.rank]), [['Alpha', 1], ['Charlie', 2], ['Bravo', 3], ['Delta', null]]);
  assert.equal(row('Alpha').score, 6); // 3 (locked) x 2 x 100% / 1
  assert.equal(row('Alpha').factors.reach.source, 'locked');
  assert.equal(row('Charlie').score, 0.9); // 2 x 1 x 90% / 2
  assert.equal(row('Charlie').factors.confidence.source, 'suggested');
  assert.equal(row('Charlie').flags.thin, true);
  assert.equal(row('Bravo').score, 0.32); // 1 x 1 x 80% / 2.5
  assert.deepEqual(row('Bravo').flags.contested, ['effort']);
  assert.equal(row('Bravo').factors.effort.q1, 1);
  assert.equal(row('Bravo').factors.effort.q3, 4.5);
  assert.equal(row('Delta').score, null);
  assert.equal(row('Delta').flags.needs_estimates, true);
  assert.equal(row('Delta').factors.effort.source, 'none');

  // Per group: Sales uses its own Reach/Impact/Confidence and the overall Effort.
  const sales = new Map(ex.by_group.Sales.map((x) => [x.title, x]));
  assert.equal(sales.get('Alpha').score, 6);
  assert.equal(sales.get('Alpha').factors.effort.source, 'overall');
  assert.equal(ex.by_group.Eng.find((x) => x.title === 'Bravo').factors.reach.source, 'overall');

  // Contested report data: high and low sides with notes.
  const c = ex.contested.find((x) => x.title === 'Bravo' && x.factor === 'effort');
  assert.deepEqual(c.high.map((e) => [e.participant, e.value, e.note]), [['E4', 6, 'Touches billing']]);
  assert.deepEqual(c.low.map((e) => e.participant).sort(), ['E1', 'E2']);
  assert.equal(c.by_group.Eng.count, 4);

  const codes = r.body.warnings.map((w) => w.code);
  assert.ok(codes.includes('RICE_NEEDS_ESTIMATES') && codes.includes('RICE_CONTESTED') && codes.includes('RICE_THIN'));
  assert.ok(r.body.suggested_questions.some((q) => q.includes('Delta') && q.includes('Effort')));
  assert.ok(r.body.suggested_questions.some((q) => q.includes('Bravo') && q.includes('contested report')));
  assert.equal(r.body.participation.find((p) => p.name === 'S3').target, 4);
  assert.ok(ex.notes.some((n) => n.note === 'Needs a migration' && n.group === 'Eng'));
});

test('exports: every format, the contested report, and download links', async () => {
  const { admin } = await scoredSession();
  await srv.post('/api/v1/admin/close', { token: admin });
  const csv = await srv.get('/api/v1/admin/export?format=csv', { token: admin });
  assert.match(csv.text.split('\n')[0], /^rank,title,score,needs_estimates,thin,contested,reach,/);
  assert.ok(csv.text.includes('Bravo'));
  const md = await srv.get('/api/v1/admin/export?format=markdown', { token: admin });
  assert.ok(md.text.includes('## Ranking') && md.text.includes('Delta') && md.text.includes('needs estimates'));
  const json = await srv.get('/api/v1/admin/export?format=json', { token: admin });
  assert.deepEqual(json.body.items[0].known, { reach: { value: 3, mode: 'locked' } });
  assert.equal(json.body.results.exercise.ranking.length, 4);
  const pdf = await fetch(`${srv.base}/api/v1/admin/export?format=pdf`, { headers: { authorization: `Bearer ${admin}` } });
  assert.equal((await pdf.arrayBuffer()).byteLength > 1000 && pdf.headers.get('content-type'), 'application/pdf');

  const cmd = await srv.get('/api/v1/admin/export?format=contested_markdown', { token: admin });
  assert.equal(cmd.status, 200);
  assert.match(cmd.headers.get('content-disposition'), /\.contested\.md"/);
  const high = cmd.text.indexOf('**Estimated high**');
  const low = cmd.text.indexOf('**Estimated low**');
  assert.ok(high > 0 && low > high);
  assert.ok(cmd.text.slice(high, low).includes('Touches billing'));
  assert.ok(cmd.text.slice(low).includes('Reuse the existing flow'));
  assert.ok(!cmd.text.slice(high, low).includes('Reuse the existing flow'));

  const link = await srv.post('/api/v1/admin/export/link', { token: admin, body: { format: 'contested_pdf' } });
  assert.equal(link.status, 201);
  const got = await fetch(link.body.download_url.replace(/^https?:\/\/[^/]+/, srv.base));
  assert.equal(Buffer.from(await got.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');

  // Pairwise sessions do not offer the contested report.
  const p = await srv.post('/api/v1/sessions', { body: { title: 'P', items: ['A', 'B', 'C'] } });
  const no = await srv.get('/api/v1/admin/export?format=contested_pdf', { token: p.body.admin_token });
  assert.equal(no.status, 400);
});

test('answers cannot change after close', async () => {
  const { admin, t } = await scoredSession();
  await srv.post('/api/v1/admin/close', { token: admin });
  const next = await srv.get('/api/v1/me/next', { token: t.E1 });
  assert.equal(next.status, 409);
});

test('copy_cards_from starts a new session from another session\'s current cards', async () => {
  const src = await srv.post('/api/v1/sessions', { body: { title: 'Source', items: ['One', { title: 'Two', description: 'd', link: 'https://example.com/2' }, 'Three', 'Four'] } });
  const gone = src.body.session.items[3].id;
  await srv.del(`/api/v1/admin/items/${gone}`, { token: src.body.admin_token });
  const copy = await srv.post('/api/v1/sessions', { body: { title: 'Copy', exercise_type: 'rice', items: ['Zero'], copy_cards_from: src.body.admin_token } });
  assert.equal(copy.status, 201, copy.text);
  assert.deepEqual(copy.body.session.items.map((i) => i.title), ['Zero', 'One', 'Two', 'Three']);
  assert.equal(copy.body.session.items[2].link, 'https://example.com/2');
  const bad = await srv.post('/api/v1/sessions', { body: { title: 'Copy', copy_cards_from: 'not-a-token' } });
  assert.equal(bad.status, 400);
});

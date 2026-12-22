// User Story 3: results, exports, confirm-and-delete.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openSession, tokenFromLink, voteByTrueOrder } from '../helpers.js';

let srv;
test.before(async () => {
  srv = await startServer();
});
test.after(async () => {
  await srv.close();
});

async function votedSession({ visibility = 'admin' } = {}) {
  const s = await openSession(srv, { n: 6, settings: { results_visibility: visibility } });
  const people = await srv.post('/api/v1/admin/participants', {
    token: s.admin,
    body: { participants: [{ name: 'Ana', group: 'Eng' }, { name: 'Raj', group: 'Sales' }] },
  });
  const tokens = people.body.participants.map((p) => tokenFromLink(p.link));
  const kim = (await srv.post('/api/v1/join', { token: s.open, body: { name: 'Kim', group: 'Eng' } })).body.participant_token;
  tokens.push(kim);
  for (const t of tokens) await voteByTrueOrder(srv, t, { max: 15 }); // all 15 pairs each
  const next = await srv.get('/api/v1/me/next', { token: kim });
  assert.equal(next.body.task, null);
  // A comment and a reason to export.
  return { ...s, tokens };
}

test('no votes yet: zero participation, no ranking, not an error', async () => {
  const s = await openSession(srv);
  const r = await srv.get('/api/v1/admin/results', { token: s.admin });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.exercise.ranking, []);
  assert.equal(r.body.totals.responses, 0);
});

test('ranking recovers the true order, overall and per group, with bands', async () => {
  const s = await votedSession();
  const r = await srv.get('/api/v1/admin/results', { token: s.admin });
  assert.equal(r.status, 200);
  const titles = r.body.exercise.ranking.map((x) => x.title);
  assert.deepEqual(titles, ['F1', 'F2', 'F3', 'F4', 'F5', 'F6']);
  for (const row of r.body.exercise.ranking) assert.ok(row.ci_low <= row.rating && row.rating <= row.ci_high);
  assert.ok(r.body.exercise.ranking[0].rating > 1500);
  assert.deepEqual(r.body.exercise.by_group.Eng.map((x) => x.title), titles);
  assert.deepEqual(r.body.exercise.by_group.Sales.map((x) => x.title), titles);
  assert.equal(r.body.totals.participants, 3);
  assert.equal(r.body.participation.find((p) => p.name === 'Kim').answered, 15);
});

test('exports: JSON bundle is complete, Markdown and CSV render', async () => {
  const s = await votedSession();
  // Add a comment and a reason-bearing vote on a fresh session member to exercise exports.
  const lee = (await srv.post('/api/v1/join', { token: s.open, body: { name: 'Lee', group: 'Sales' } })).body.participant_token;
  const next = await srv.get('/api/v1/me/next', { token: lee });
  await srv.post('/api/v1/me/responses', { token: lee, body: { key: next.body.task.key, choice: 'b', reason: 'Customers ask for it weekly' } });
  await srv.post('/api/v1/me/comments', { token: lee, body: { item_id: next.body.task.a.id, text: 'Unclear scope' } });
  await srv.post('/api/v1/admin/close', { token: s.admin });

  const j = await srv.get('/api/v1/admin/export?format=json', { token: s.admin });
  assert.equal(j.status, 200);
  const b = j.body;
  assert.equal(b.format, 'productprioritization.export');
  assert.equal(b.items.length, 6);
  assert.equal(b.participants.length, 4);
  assert.equal(b.responses.length, 46);
  assert.equal(b.comments.length, 1);
  assert.equal(b.results.exercise.reasons[0].reason, 'Customers ask for it weekly');
  assert.ok(b.results.exercise.ranking.length === 6);
  assert.ok(!JSON.stringify(b).includes(s.admin), 'admin token must not appear in the export');

  const md = await srv.get('/api/v1/admin/export?format=markdown', { token: s.admin });
  assert.match(md.headers.get('content-type'), /text\/markdown/);
  assert.match(md.text, /## Overall ranking/);
  assert.match(md.text, /Customers ask for it weekly/);
  assert.match(md.text, /Unclear scope/);

  const csv = await srv.get('/api/v1/admin/export?format=csv', { token: s.admin });
  assert.match(csv.text.split('\r\n')[0], /^rank,title,rating,ci_low,ci_high,wins,losses,comparisons,skips,rank_Eng,rank_Sales,tied$/);
  assert.equal(csv.text.trim().split('\r\n').length, 7);
});

test('SC-005: the bundle alone reproduces the results', async () => {
  const s = await votedSession();
  const live = (await srv.get('/api/v1/admin/results', { token: s.admin })).body;
  const bundle = (await srv.get('/api/v1/admin/export', { token: s.admin })).body;
  const { fitBradleyTerry } = await import('../../src/exercises/pairwise/bradleyTerry.js');
  const active = bundle.items.filter((i) => !i.removed_at).map((i) => i.id);
  const comps = bundle.responses
    .filter((r) => r.data.winner)
    .map((r) => ({ winner: r.data.winner, loser: r.data.winner === r.data.a ? r.data.b : r.data.a }));
  const fit = fitBradleyTerry(active, comps);
  for (const row of live.exercise.ranking) assert.equal(Math.round(fit.rating.get(row.item_id).rating), row.rating);
});

test('participants see anonymized results only after close, and only if allowed', async () => {
  const hidden = await votedSession();
  await srv.post('/api/v1/admin/close', { token: hidden.admin });
  const r1 = await srv.get('/api/v1/me/results', { token: hidden.tokens[0] });
  assert.equal(r1.status, 409);

  const shared = await votedSession({ visibility: 'participants_after_close' });
  const before = await srv.get('/api/v1/me/results', { token: shared.tokens[0] });
  assert.equal(before.status, 409);
  await srv.post('/api/v1/admin/close', { token: shared.admin });
  const after = await srv.get('/api/v1/me/results', { token: shared.tokens[0] });
  assert.equal(after.status, 200);
  assert.equal(after.body.ranking[0].title, 'F1');
  assert.ok(!('participation' in after.body));
  assert.ok(!JSON.stringify(after.body).includes('Ana'));
});

test('close freezes, sets purge date; confirm export deletes and kills every link', async () => {
  const s = await votedSession();
  const c = await srv.post('/api/v1/admin/close', { token: s.admin });
  assert.equal(c.body.status, 'closed');
  const days = (Date.parse(c.body.purge_at) - Date.now()) / 86_400_000;
  assert.ok(days > 29.9 && days <= 30);
  const add = await srv.post('/api/v1/admin/items', { token: s.admin, body: { items: ['Late idea'] } });
  assert.equal(add.body.error.code, 'SESSION_CLOSED');

  const del = await srv.post('/api/v1/admin/export/confirm', { token: s.admin });
  assert.deepEqual(del.body, { deleted: true });
  for (const r of [
    await srv.get('/api/v1/admin/session', { token: s.admin }),
    await srv.get('/api/v1/join', { token: s.open }),
    await srv.get('/api/v1/me', { token: s.tokens[0] }),
  ]) {
    assert.equal(r.status, 401);
  }
  assert.equal(srv.db.prepare('SELECT COUNT(*) n FROM responses WHERE session_id = ?').get(s.session.id).n, 0);
});

test('pdf export and 15-minute download links', async () => {
  const s = await votedSession();
  const pdf = await fetch(`${srv.base}/api/v1/admin/export?format=pdf`, { headers: { authorization: `Bearer ${s.admin}` } });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition'), /filename="test-session-\w+\.pdf"/);
  const bytes = Buffer.from(await pdf.arrayBuffer());
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  assert.ok(bytes.length > 2000);

  const link = await srv.post('/api/v1/admin/export/link', { token: s.admin, body: { format: 'markdown' } });
  assert.equal(link.status, 201);
  assert.match(link.body.download_url, /\/api\/v1\/downloads\/[A-Za-z0-9_-]{40,}$/);
  assert.ok(Date.parse(link.body.expires_at) > Date.now() + 14 * 60 * 1000);
  const md = await fetch(link.body.download_url.replace(/^https?:\/\/[^/]+/, srv.base)); // no admin token
  assert.equal(md.status, 200);
  const text = await md.text();
  for (const part of ['## Participation', '## Cards', 'Feature number 1', '## Session']) assert.ok(text.includes(part), `markdown missing ${part}`);
  assert.ok(!text.includes(s.admin));

  assert.equal((await srv.post('/api/v1/admin/export/link', { token: s.admin, body: { format: 'docx' } })).status, 400);
  assert.equal((await srv.get('/api/v1/downloads/not-a-real-token-at-all-xxxxxxxxxxxxxx')).status, 404);

  // Deleting the session kills its download links.
  const pdfLink = (await srv.post('/api/v1/admin/export/link', { token: s.admin, body: { format: 'pdf' } })).body.download_url;
  await srv.del('/api/v1/admin/session', { token: s.admin });
  assert.equal((await fetch(pdfLink.replace(/^https?:\/\/[^/]+/, srv.base))).status, 404);
});

test('exact ties share a rank and are flagged', async () => {
  const items = ['Apple', 'Banana', 'Cherry', 'Date'].map((title) => ({ title, description: 'x' }));
  const created = (await srv.post('/api/v1/sessions', { body: { title: 'Ties', items, settings: { groups: [] } } })).body;
  const pub = await srv.post('/api/v1/admin/publish', { token: created.admin_token });
  const voter = (await srv.post('/api/v1/admin/participants', { token: created.admin_token, body: { participants: [{ name: 'V' }] } })).body;
  const token = voter.participants[0].link.split('#')[1];
  // Apple beats everyone; Banana and Cherry each beat Date only; Banana vs Cherry is skipped.
  const order = { Apple: 0, Banana: 1, Cherry: 1, Date: 3 };
  for (;;) {
    const next = (await srv.get('/api/v1/me/next', { token })).body.task;
    if (!next) break;
    const [x, y] = [order[next.a.title], order[next.b.title]];
    await srv.post('/api/v1/me/responses', { token, body: { key: next.key, choice: x === y ? 'skip' : x < y ? 'a' : 'b' } });
  }
  assert.ok(pub.status === 200);
  const ranking = (await srv.get('/api/v1/admin/results', { token: created.admin_token })).body.exercise.ranking;
  assert.deepEqual(ranking.map((r) => [r.rank, r.title, r.tied]), [[1, 'Apple', false], [2, 'Banana', true], [2, 'Cherry', true], [4, 'Date', false]]);
});

// User Story 6: item changes mid-session, deadlines, idle auto-close, purge, delete.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, openSession, voteByTrueOrder } from '../helpers.js';
import { runMaintenance } from '../../src/services/maintenance.js';

let srv;
test.before(async () => {
  srv = await startServer();
});
test.after(async () => {
  await srv.close();
});

const join = async (s, name) => (await srv.post('/api/v1/join', { token: s.open, body: { name } })).body.participant_token;

test('removing a card drops its comparisons from results', async () => {
  const s = await openSession(srv, { n: 5, groups: [] });
  const t = await join(s, 'A');
  await voteByTrueOrder(srv, t);
  const items = (await srv.get('/api/v1/admin/session', { token: s.admin })).body.session.items;
  const f1 = items.find((i) => i.title === 'F1');
  const rm = await srv.del(`/api/v1/admin/items/${f1.id}`, { token: s.admin });
  assert.equal(rm.status, 200);
  const r = await srv.get('/api/v1/admin/results', { token: s.admin });
  const titles = r.body.exercise.ranking.map((x) => x.title);
  assert.deepEqual(titles, ['F2', 'F3', 'F4', 'F5']);
  for (const row of r.body.exercise.ranking) assert.equal(row.comparisons, 3);
  // Removing below 3 cards while open is refused.
  const left = (await srv.get('/api/v1/admin/session', { token: s.admin })).body.session.items;
  await srv.del(`/api/v1/admin/items/${left[0].id}`, { token: s.admin });
  const tooFew = await srv.del(`/api/v1/admin/items/${left[1].id}`, { token: s.admin });
  assert.equal(tooFew.body.error.code, 'LIMIT_ITEMS');
});

test('a card added mid-session is served next and ranked once compared', async () => {
  const s = await openSession(srv, { n: 6, groups: [] });
  const t = await join(s, 'A');
  await voteByTrueOrder(srv, t, { max: 8 });
  const add = await srv.post('/api/v1/admin/items', { token: s.admin, body: { items: [{ title: 'F0', description: 'The best one' }] } });
  assert.equal(add.status, 201);
  const t2 = await join(s, 'B');
  const next = await srv.get('/api/v1/me/next', { token: t2 });
  assert.ok([next.body.task.a.title, next.body.task.b.title].includes('F0'), 'new card should be prioritized');
  const cfg = (await srv.get('/api/v1/admin/session', { token: s.admin })).body.session.settings;
  assert.equal(cfg.target, 11); // default target follows the card count (1.5 × 7)
});

test('a past deadline closes the session and refuses votes', async () => {
  const s = await openSession(srv, { groups: [] });
  const t = await join(s, 'A');
  await srv.patch('/api/v1/admin/session', { token: s.admin, body: { settings: { deadline: new Date(Date.now() - 1000).toISOString() } } });
  const next = await srv.get('/api/v1/me/next', { token: t });
  assert.equal(next.body.error.code, 'SESSION_CLOSED');
  const sess = (await srv.get('/api/v1/admin/session', { token: s.admin })).body.session;
  assert.equal(sess.status, 'closed');
  assert.equal(sess.close_reason, 'deadline');
});

test('maintenance: idle sessions auto-close; closed sessions purge after 30 days', async () => {
  const s = await openSession(srv, { groups: [] });
  const id = s.session.id;
  const old = new Date(Date.now() - 31 * 86_400_000).toISOString();
  srv.db.prepare('UPDATE sessions SET last_activity_at = ? WHERE id = ?').run(old, id);
  const r1 = runMaintenance(srv.db);
  assert.ok(r1.closed_idle >= 1);
  const row = srv.db.prepare('SELECT status, close_reason, purge_at FROM sessions WHERE id = ?').get(id);
  assert.equal(row.status, 'closed');
  assert.equal(row.close_reason, 'idle');
  // 31 days later it is purged.
  runMaintenance(srv.db, new Date(Date.parse(row.purge_at) + 1000));
  assert.equal(srv.db.prepare('SELECT COUNT(*) n FROM sessions WHERE id = ?').get(id).n, 0);
});

test('admin can delete at any time', async () => {
  const s = await openSession(srv, { groups: [] });
  const d = await srv.del('/api/v1/admin/session', { token: s.admin });
  assert.deepEqual(d.body, { deleted: true });
  assert.equal((await srv.get('/api/v1/admin/session', { token: s.admin })).status, 401);
});

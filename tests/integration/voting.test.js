// User Story 2: stakeholders vote on pairs.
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

test('open link: name and group required, votes attributed', async () => {
  const s = await openSession(srv);
  const info = await srv.get('/api/v1/join', { token: s.open });
  assert.deepEqual(info.body.groups, ['Eng', 'Sales']);
  const noGroup = await srv.post('/api/v1/join', { token: s.open, body: { name: 'Kim' } });
  assert.equal(noGroup.status, 400);
  const j = await srv.post('/api/v1/join', { token: s.open, body: { name: 'Kim', group: 'sales' } });
  assert.equal(j.status, 201);
  assert.equal(j.body.participant.group, 'Sales');
  const token = j.body.participant_token;
  assert.equal(tokenFromLink(j.body.links.vote), token);
  const me = await srv.get('/api/v1/me', { token });
  assert.equal(me.body.group, 'Sales');
  assert.equal(me.body.progress.answered, 0);
  assert.equal(me.body.progress.target, 9); // 1.5 × 6
});

test('two people with the same name stay separate', async () => {
  const s = await openSession(srv, { groups: [] });
  const a = await srv.post('/api/v1/join', { token: s.open, body: { name: 'Sam' } });
  const b = await srv.post('/api/v1/join', { token: s.open, body: { name: 'Sam' } });
  assert.notEqual(a.body.participant.id, b.body.participant.id);
});

test('next/respond: no repeats, skip and reason recorded, exhausts all pairs', async () => {
  const s = await openSession(srv, { n: 5, groups: [] });
  const { body } = await srv.post('/api/v1/join', { token: s.open, body: { name: 'Lee' } });
  const token = body.participant_token;
  const seen = new Set();
  let first = true;
  for (;;) {
    const next = await srv.get('/api/v1/me/next', { token });
    if (!next.body.task) {
      assert.equal(next.body.finished_all, true);
      break;
    }
    const { key, a, b } = next.body.task;
    assert.ok(a.title && b.title && a.description !== undefined);
    const norm = [a.id, b.id].sort().join('|');
    assert.ok(!seen.has(norm), 'pair repeated');
    seen.add(norm);
    const choice = first ? 'skip' : 'a';
    const r = await srv.post('/api/v1/me/responses', { token, body: { key, choice, reason: first ? '' : `prefer ${a.title}` } });
    assert.equal(r.status, 201);
    if (first) {
      const again = await srv.post('/api/v1/me/responses', { token, body: { key, choice: 'a' } });
      assert.equal(again.status, 409);
      assert.equal(again.body.error.code, 'ALREADY_ANSWERED');
      // Reversed key is the same pair.
      const reversed = await srv.post('/api/v1/me/responses', { token, body: { key: key.split('|').reverse().join('|'), choice: 'a' } });
      assert.equal(reversed.status, 409);
    }
    first = false;
  }
  assert.equal(seen.size, 10); // C(5,2)
  const me = await srv.get('/api/v1/me', { token });
  assert.equal(me.body.progress.answered, 10);
  assert.equal(me.body.progress.reached_target, true);
  assert.equal(me.body.progress.remaining_possible, 0);
});

test('comments on cards are stored; bad input rejected', async () => {
  const s = await openSession(srv, { groups: [] });
  const { body } = await srv.post('/api/v1/join', { token: s.open, body: { name: 'Pat' } });
  const token = body.participant_token;
  const next = await srv.get('/api/v1/me/next', { token });
  const c = await srv.post('/api/v1/me/comments', { token, body: { item_id: next.body.task.a.id, text: 'This is really two features.' } });
  assert.equal(c.status, 201);
  assert.equal((await srv.post('/api/v1/me/comments', { token, body: { item_id: 'nope', text: 'x' } })).status, 400);
  assert.equal((await srv.post('/api/v1/me/comments', { token, body: { item_id: next.body.task.a.id, text: '' } })).status, 400);
  const bad = await srv.post('/api/v1/me/responses', { token, body: { key: next.body.task.key, choice: 'both' } });
  assert.equal(bad.status, 400);
});

test('coverage first: every card is compared before any repeats of the same card heavy use', async () => {
  const s = await openSession(srv, { n: 8, groups: [] });
  const tokens = [];
  for (const name of ['A', 'B']) tokens.push((await srv.post('/api/v1/join', { token: s.open, body: { name } })).body.participant_token);
  // 8 answers across two voters should touch every card at least once.
  const touched = new Set();
  for (let k = 0; k < 4; k++) {
    for (const token of tokens) {
      const next = await srv.get('/api/v1/me/next', { token });
      touched.add(next.body.task.a.id);
      touched.add(next.body.task.b.id);
      await srv.post('/api/v1/me/responses', { token, body: { key: next.body.task.key, choice: 'a' } });
    }
  }
  assert.equal(touched.size, 8);
});

test('closed session refuses votes and says so', async () => {
  const s = await openSession(srv, { groups: [] });
  const { body } = await srv.post('/api/v1/join', { token: s.open, body: { name: 'Late' } });
  await voteByTrueOrder(srv, body.participant_token, { max: 2 });
  await srv.post('/api/v1/admin/close', { token: s.admin });
  const next = await srv.get('/api/v1/me/next', { token: body.participant_token });
  assert.equal(next.status, 409);
  assert.equal(next.body.error.code, 'SESSION_CLOSED');
  const me = await srv.get('/api/v1/me', { token: body.participant_token });
  assert.equal(me.body.session.status, 'closed');
  const join = await srv.post('/api/v1/join', { token: s.open, body: { name: 'Later' } });
  assert.equal(join.body.error.code, 'SESSION_CLOSED');
});

test('open link can be turned off', async () => {
  const s = await openSession(srv, { groups: [] });
  await srv.patch('/api/v1/admin/session', { token: s.admin, body: { open_link_enabled: false } });
  const r = await srv.get('/api/v1/join', { token: s.open });
  assert.equal(r.status, 401);
});

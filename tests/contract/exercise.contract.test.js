// Shared contract for every registered exercise type (contracts/exercise-interface.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { listExercises } from '../../src/exercises/index.js';
import { createRng } from '../../src/lib/random.js';
import { ApiError } from '../../src/lib/errors.js';

function fixture(ex) {
  const items = Array.from({ length: 5 }, (_, i) => ({ id: `it${i}`, title: `Item ${i}`, description: 'd', link: null }));
  const participants = [{ id: 'p1', name: 'Ann', group_name: 'Eng' }];
  const groups = ['Eng'];
  const own = ex.normalizeSettings ? { [ex.type]: ex.normalizeSettings(undefined, null, { groups, itemCount: items.length }) } : {};
  const session = { title: 'Contract', settings: { ...ex.defaultSettings(items.length), groups, ...own } };
  const responses = [];
  return { session, items, allItems: items, participants, responses, comments: [], rng: createRng(5) };
}

for (const ex of listExercises()) {
  test(`${ex.type}: implements every interface method`, () => {
    for (const m of ['defaultSettings', 'settingsWarnings', 'nextTask', 'parseResponse', 'progress', 'results', 'exportCsv', 'exportMarkdown', 'exportPdf']) {
      assert.equal(typeof ex[m], 'function', m);
    }
    assert.equal(typeof ex.type, 'string');
    assert.equal(typeof ex.label, 'string');
  });

  test(`${ex.type}: defaultSettings gives a positive integer target`, () => {
    const t = ex.defaultSettings(10).target;
    assert.ok(Number.isInteger(t) && t > 0);
  });

  test(`${ex.type}: tasks never repeat and run out; responses round-trip into results`, () => {
    const ctx = fixture(ex);
    const p = ctx.participants[0];
    const keys = new Set();
    for (let k = 0; k < 1000; k++) {
      const task = ex.nextTask(ctx, p);
      if (!task) break;
      const { task_key, data } = ex.parseResponse(ctx, p, { key: task.key, choice: 'a' });
      assert.ok(!keys.has(task_key), 'repeated task');
      keys.add(task_key);
      ctx.responses.push({ participant_id: p.id, task_key, data, created_at: '' });
    }
    assert.equal(ex.nextTask(ctx, p), null);
    assert.ok(keys.size > 0);
    const r = ex.results(ctx);
    assert.ok(Array.isArray(r.ranking));
    assert.equal(r.ranking.length, ctx.items.length);
  });

  test(`${ex.type}: malformed responses are rejected with INVALID_INPUT`, () => {
    const ctx = fixture(ex);
    const p = ctx.participants[0];
    for (const body of [{}, { key: 'nope', choice: 'a' }, { key: 'it0|it1', choice: 'maybe' }, { key: 'it0|it0', choice: 'a' }]) {
      assert.throws(
        () => ex.parseResponse(ctx, p, body),
        (e) => e instanceof ApiError && e.code === 'INVALID_INPUT',
      );
    }
  });

  test(`${ex.type}: results are deterministic and exports include every item`, async () => {
    const ctx = fixture(ex);
    const p = ctx.participants[0];
    for (let k = 0; k < 6; k++) {
      const task = ex.nextTask(ctx, p);
      if (!task) break; // exercises with one task per card run out sooner
      const { task_key, data } = ex.parseResponse(ctx, p, { key: task.key, choice: k % 2 ? 'a' : 'b' });
      ctx.responses.push({ participant_id: p.id, task_key, data, created_at: '' });
    }
    assert.deepEqual(ex.results(ctx), ex.results(ctx));
    // Same shape as services/results.js produces.
    const results = {
      session: { status: 'open', settings: ctx.session.settings, created_at: '2026-01-01T00:00:00.000Z', published_at: null, closed_at: null },
      totals: { items: ctx.items.length, participants: 1, active_participants: 1, responses: ctx.responses.length },
      participation: [{ participant_id: p.id, name: p.name, group: null, source: 'personal', answered: ctx.responses.length, target: ctx.session.settings.target }],
      exercise: ex.results(ctx),
      comments: [],
    };
    const csv = ex.exportCsv(ctx, results);
    const md = ex.exportMarkdown(ctx, results);
    for (const it of ctx.items) {
      assert.ok(csv.includes(it.title), `csv missing ${it.title}`);
      assert.ok(md.includes(it.title), `markdown missing ${it.title}`);
    }
    const pdf = await ex.exportPdf(ctx, results);
    assert.ok(Buffer.isBuffer(pdf) && pdf.subarray(0, 5).toString() === '%PDF-', 'exportPdf must resolve to a PDF buffer');
  });
}

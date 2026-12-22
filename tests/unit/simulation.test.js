// SC-003: with 10 items, 3 voters at the default target (15 each), and voters who agree with the
// true order 90% of the time: the true #1 ranks first in >= 90% of runs, and the true top 3 are the
// ranked top 3 (in any order) in >= 85% of runs. Exact top-3 order is reported for information.
import test from 'node:test';
import assert from 'node:assert/strict';
import pairwise from '../../src/exercises/pairwise/index.js';
import { pairKey } from '../../src/exercises/pairwise/pairing.js';
import { defaultTarget } from '../../src/domain/limits.js';
import { createRng } from '../../src/lib/random.js';

function simulate(seed, { n = 10, voters = 3, agreement = 0.9 } = {}) {
  const rng = createRng(seed);
  const items = Array.from({ length: n }, (_, i) => ({ id: `i${i}`, title: `F${i + 1}`, description: '', link: null }));
  const trueRank = new Map(items.map((it, i) => [it.id, i])); // i0 is best
  const participants = Array.from({ length: voters }, (_, v) => ({ id: `p${v}`, name: `P${v}`, group_name: null }));
  const session = { title: 'sim', settings: { target: defaultTarget(n), groups: [] } };
  const responses = [];
  const ctx = () => ({ session, items, allItems: items, participants, responses, comments: [], rng });
  // Voters interleave, one answer at a time, like a live session.
  for (let round = 0; round < session.settings.target; round++) {
    for (const p of participants) {
      const task = pairwise.nextTask(ctx(), p);
      if (!task) continue;
      const better = trueRank.get(task.a.id) < trueRank.get(task.b.id) ? 'a' : 'b';
      const choice = rng() < agreement ? better : better === 'a' ? 'b' : 'a';
      const { data } = pairwise.parseResponse(ctx(), p, { key: task.key, choice });
      responses.push({ participant_id: p.id, task_key: pairKey(data.a, data.b), data, created_at: '' });
    }
  }
  const top3 = pairwise.results(ctx()).ranking.slice(0, 3).map((r) => r.item_id);
  return {
    top1: top3[0] === 'i0',
    top3Set: ['i0', 'i1', 'i2'].every((id) => top3.includes(id)),
    top3Exact: top3.join() === 'i0,i1,i2',
  };
}

test('SC-003: ranking recovery over 200 simulated sessions', () => {
  const runs = 200;
  const tally = { top1: 0, top3Set: 0, top3Exact: 0 };
  for (let s = 1; s <= runs; s++) {
    const r = simulate(s);
    for (const k of Object.keys(tally)) tally[k] += r[k] ? 1 : 0;
  }
  const pct = (k) => (100 * tally[k]) / runs;
  console.log(`#1 correct ${pct('top1')}% · top-3 set ${pct('top3Set')}% · top-3 exact order ${pct('top3Exact')}%`);
  assert.ok(pct('top1') >= 90, `#1 correct only ${pct('top1')}%`);
  assert.ok(pct('top3Set') >= 85, `top-3 set only ${pct('top3Set')}%`);
});

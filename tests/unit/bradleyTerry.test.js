import test from 'node:test';
import assert from 'node:assert/strict';
import { fitBradleyTerry } from '../../src/exercises/pairwise/bradleyTerry.js';
import { createRng, shuffle } from '../../src/lib/random.js';

const ids = ['A', 'B', 'C', 'D', 'E'];
const order = (fit) => [...fit.rating.entries()].sort((x, y) => y[1].rating - x[1].rating).map(([id]) => id);

function allPairsByOrder(list, reps = 1) {
  const out = [];
  for (let r = 0; r < reps; r++)
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) out.push({ winner: list[i], loser: list[j] });
  return out;
}

test('recovers a consistent order', () => {
  assert.deepEqual(order(fitBradleyTerry(ids, allPairsByOrder(ids))), ids);
});

test('scores stay finite when one item wins everything', () => {
  const fit = fitBradleyTerry(ids, allPairsByOrder(ids, 3));
  for (const { rating, ciLow, ciHigh } of fit.rating.values()) {
    assert.ok(Number.isFinite(rating) && Number.isFinite(ciLow) && Number.isFinite(ciHigh));
    assert.ok(ciLow < rating && rating < ciHigh);
  }
});

test('ratings are centered on 1500', () => {
  const fit = fitBradleyTerry(ids, allPairsByOrder(ids));
  const mean = [...fit.rating.values()].reduce((s, r) => s + r.rating, 0) / ids.length;
  assert.ok(Math.abs(mean - 1500) < 1e-6);
});

test('circular votes give near-equal ratings', () => {
  const fit = fitBradleyTerry(['A', 'B', 'C'], [
    { winner: 'A', loser: 'B' },
    { winner: 'B', loser: 'C' },
    { winner: 'C', loser: 'A' },
  ]);
  const rs = [...fit.rating.values()].map((r) => r.rating);
  assert.ok(Math.max(...rs) - Math.min(...rs) < 1e-6);
});

test('result does not depend on vote order (FR-025)', () => {
  const comps = allPairsByOrder(ids, 2).concat([{ winner: 'E', loser: 'A' }]);
  const a = fitBradleyTerry(ids, comps);
  const b = fitBradleyTerry(ids, shuffle(comps, createRng(3)));
  for (const id of ids) assert.ok(Math.abs(a.rating.get(id).rating - b.rating.get(id).rating) < 1e-6);
});

test('more evidence narrows the confidence band', () => {
  const few = fitBradleyTerry(ids, allPairsByOrder(ids, 1)).rating.get('C');
  const many = fitBradleyTerry(ids, allPairsByOrder(ids, 10)).rating.get('C');
  assert.ok(many.ciHigh - many.ciLow < few.ciHigh - few.ciLow);
});

test('an item with no comparisons sits at the middle with a wide band', () => {
  const fit = fitBradleyTerry([...ids, 'NEW'], allPairsByOrder(ids, 3));
  const n = fit.rating.get('NEW');
  const c = fit.rating.get('C');
  assert.ok(n.ciHigh - n.ciLow > c.ciHigh - c.ciLow);
});

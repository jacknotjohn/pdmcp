import test from 'node:test';
import assert from 'node:assert/strict';
import { selectPair, pairKey } from '../../src/exercises/pairwise/pairing.js';
import { createRng } from '../../src/lib/random.js';

const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
const flat = (v = 1) => new Map(ids.map((id) => [id, v]));

test('never repeats a pair for a voter and returns null when exhausted', () => {
  const answered = new Set();
  const rng = createRng(1);
  for (let k = 0; k < 15; k++) {
    const p = selectPair({ itemIds: ids, counts: flat(0), strength: flat(), answered, rng });
    assert.ok(p);
    const key = pairKey(p[0], p[1]);
    assert.ok(!answered.has(key));
    answered.add(key);
  }
  assert.equal(selectPair({ itemIds: ids, counts: flat(0), strength: flat(), answered, rng }), null);
});

test('coverage first: an uncompared item is pulled in', () => {
  const counts = new Map(ids.map((id) => [id, 10]));
  counts.set('f', 0);
  for (let s = 0; s < 20; s++) {
    const p = selectPair({ itemIds: ids, counts, strength: flat(), answered: new Set(), rng: createRng(s) });
    assert.ok(p.includes('f'));
  }
});

test('after coverage, prefers uncertain pairs near the top', () => {
  const counts = flat(10);
  // a and b are close and at the top; e and f are close at the bottom; others far apart.
  const strength = new Map([
    ['a', 20],
    ['b', 19],
    ['c', 5],
    ['d', 2],
    ['e', 0.5],
    ['f', 0.49],
  ]);
  const p = selectPair({ itemIds: ids, counts, strength, answered: new Set(), rng: createRng(9) });
  assert.deepEqual(p.slice().sort(), ['a', 'b']);
});

test('presentation order is randomized', () => {
  const seen = new Set();
  for (let s = 0; s < 30; s++) {
    const p = selectPair({ itemIds: ['x', 'y'], counts: new Map(), strength: new Map(), answered: new Set(), rng: createRng(s) });
    seen.add(p.join(''));
  }
  assert.equal(seen.size, 2);
});

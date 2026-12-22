// Adaptive pair selection (research R2).
// 1. Coverage first: while any item has fewer than MIN_COVERAGE comparisons, only pairs that
//    include such an item are eligible (falls back to all pairs if this voter has none left).
// 2. Score = 2·coverage + uncertainty·top, with tiny seeded jitter to break ties.
//    coverage    = 1/(1+n_a) + 1/(1+n_b)
//    uncertainty = 4·P(a beats b)·(1-P)            (1 when the order is a coin flip)
//    top         = 1 + max(0, 1 - min(rank_a, rank_b)/N)  (pairs near the top weigh up to 2×)
// Never returns a pair this voter has already answered.
import { winProbability } from './bradleyTerry.js';

export const MIN_COVERAGE = 2;

export const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * @param {object} args
 * @param {string[]} args.itemIds active item ids
 * @param {Map<string, number>} args.counts non-skip comparisons per item (session-wide)
 * @param {Map<string, number>} args.strength fitted BT strengths
 * @param {Set<string>} args.answered pair keys this voter already answered
 * @param {() => number} args.rng
 * @returns {[string, string] | null} [left, right] in presentation order
 */
export function selectPair({ itemIds, counts, strength, answered, rng }) {
  const n = itemIds.length;
  if (n < 2) return null;
  const ranked = [...itemIds].sort((x, y) => (strength.get(y) ?? 1) - (strength.get(x) ?? 1));
  const rank = new Map(ranked.map((id, i) => [id, i]));
  const under = new Set(itemIds.filter((id) => (counts.get(id) ?? 0) < MIN_COVERAGE));

  let best = null;
  let bestScore = -Infinity;
  let bestUnder = null;
  let bestUnderScore = -Infinity;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = itemIds[i];
      const b = itemIds[j];
      if (answered.has(pairKey(a, b))) continue;
      const coverage = 1 / (1 + (counts.get(a) ?? 0)) + 1 / (1 + (counts.get(b) ?? 0));
      const p = winProbability(strength, a, b);
      const uncertainty = 4 * p * (1 - p);
      const top = 1 + Math.max(0, 1 - Math.min(rank.get(a), rank.get(b)) / n);
      const score = 2 * coverage + uncertainty * top + rng() * 1e-6;
      if (score > bestScore) {
        bestScore = score;
        best = [a, b];
      }
      if ((under.has(a) || under.has(b)) && score > bestUnderScore) {
        bestUnderScore = score;
        bestUnder = [a, b];
      }
    }
  }
  const chosen = bestUnder || best;
  if (!chosen) return null;
  return rng() < 0.5 ? chosen : [chosen[1], chosen[0]];
}

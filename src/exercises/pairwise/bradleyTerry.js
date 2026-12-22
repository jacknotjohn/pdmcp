// Bradley-Terry fit (Hunter's MM algorithm) with a weak prior, reported on an Elo-like scale.
// See specs/001-pairwise-prioritization/research.md R1.
//
// Prior: each item gets PRIOR_WINS virtual wins and PRIOR_WINS virtual losses against a fixed
// anchor of strength 1. This keeps scores finite for unbeaten/winless items and shrinks items
// with little evidence toward the middle. The result is independent of vote order.

export const PRIOR_WINS = 1;
export const ELO_PER_NAT = 400 / Math.LN10; // rating points per unit of natural-log strength
export const BASE_RATING = 1500;

/**
 * @param {string[]} itemIds
 * @param {{winner: string, loser: string}[]} comparisons
 * @returns {{ strength: Map<string, number>, se: Map<string, number>, rating: Map<string, {rating:number, ciLow:number, ciHigh:number}> }}
 */
export function fitBradleyTerry(itemIds, comparisons, { maxIter = 1000, tol = 1e-10 } = {}) {
  const n = itemIds.length;
  const index = new Map(itemIds.map((id, i) => [id, i]));
  const wins = new Float64Array(n).fill(PRIOR_WINS);
  // games[i][j] = number of comparisons between i and j (symmetric)
  const games = Array.from({ length: n }, () => new Float64Array(n));
  for (const c of comparisons) {
    const w = index.get(c.winner);
    const l = index.get(c.loser);
    if (w === undefined || l === undefined || w === l) continue;
    wins[w] += 1;
    games[w][l] += 1;
    games[l][w] += 1;
  }
  const anchorGames = 2 * PRIOR_WINS;
  let p = new Float64Array(n).fill(1);
  for (let iter = 0; iter < maxIter; iter++) {
    const next = new Float64Array(n);
    let maxChange = 0;
    for (let i = 0; i < n; i++) {
      let denom = anchorGames / (p[i] + 1);
      const gi = games[i];
      for (let j = 0; j < n; j++) if (gi[j]) denom += gi[j] / (p[i] + p[j]);
      next[i] = wins[i] / denom;
      maxChange = Math.max(maxChange, Math.abs(Math.log(next[i] / p[i])));
    }
    p = next;
    if (maxChange < tol) break;
  }
  // Center on the geometric mean of real items so the average item sits at BASE_RATING.
  const meanLog = n ? itemIds.reduce((s, _, i) => s + Math.log(p[i]), 0) / n : 0;
  const strength = new Map();
  const se = new Map();
  const rating = new Map();
  for (let i = 0; i < n; i++) {
    // Fisher information on the log-strength scale (diagonal approximation), prior included.
    let info = (anchorGames * p[i] * 1) / (p[i] + 1) ** 2;
    for (let j = 0; j < n; j++) if (games[i][j]) info += (games[i][j] * p[i] * p[j]) / (p[i] + p[j]) ** 2;
    const s = 1 / Math.sqrt(info);
    const r = BASE_RATING + ELO_PER_NAT * (Math.log(p[i]) - meanLog);
    const half = 1.96 * s * ELO_PER_NAT;
    strength.set(itemIds[i], p[i]);
    se.set(itemIds[i], s);
    rating.set(itemIds[i], { rating: r, ciLow: r - half, ciHigh: r + half });
  }
  return { strength, se, rating };
}

/** Probability that a beats b under the fitted model. */
export function winProbability(strength, a, b) {
  const pa = strength.get(a) ?? 1;
  const pb = strength.get(b) ?? 1;
  return pa / (pa + pb);
}

// RICE statistics: medians, quartiles, scores, flags and contested factors (research R1–R3).
// Pure functions over plain data, so the rules are unit-tested without a database.

export const FACTORS = ['reach', 'impact', 'confidence', 'effort'];
export const STEPS = [0.25, 0.5, 1, 2, 3]; // Reach and Impact
export const CONFIDENCE = [50, 80, 100];
export const MIN_ESTIMATES = 3; // fewer on any estimated factor = "thin"; contested needs at least this many

export const THRESHOLDS = {
  effort_ratio: 2.5, // Q3 / Q1 > 2.5
  step_span: 2, // Q3 - Q1 >= 2 positions on the five-step scale
  confidence: [50, 100], // both present
};

export const METHOD =
  'Per factor, the median of all estimates (each person once; "don\'t know" is not an estimate), or the locked value when pre-filled. ' +
  'Score = Reach x Impact x Confidence / Effort, with Confidence as a fraction (80% = 0.8). Quartiles: linear interpolation (spreadsheet QUARTILE.INC). ' +
  'Needs estimates: a factor with no estimate and no locked value (no score). Thin: an estimated factor with fewer than 3 estimates. ' +
  'Contested (factor with 3+ estimates): Effort upper quartile / lower quartile > 2.5; Reach or Impact quartiles 2+ scale steps apart ' +
  '(steps 0.25, 0.5, 1, 2, 3); Confidence includes both 50% and 100%. High side: estimates at or above the upper quartile; low side: at or below the lower quartile. ' +
  'Group scores use the group\'s medians for factors it estimated and the overall value for the rest. People weigh equally.';

/** Quantile with linear interpolation between order statistics ("type 7"). `sorted` ascending. */
export function quantile(sorted, p) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function summarize(values) {
  const s = [...values].sort((a, b) => a - b);
  if (!s.length) return { count: 0, median: null, q1: null, q3: null, min: null, max: null };
  return { count: s.length, median: quantile(s, 0.5), q1: quantile(s, 0.25), q3: quantile(s, 0.75), min: s[0], max: s[s.length - 1] };
}

/** Position on the five-step scale, interpolated for values between steps (e.g. a quartile of 1.5). */
export function stepPosition(v) {
  if (v <= STEPS[0]) return 0;
  for (let i = 1; i < STEPS.length; i++) {
    if (v <= STEPS[i]) return i - 1 + (v - STEPS[i - 1]) / (STEPS[i] - STEPS[i - 1]);
  }
  return STEPS.length - 1;
}

/** Whether a factor's estimates are contested (FR-214). */
export function isContested(factor, values) {
  if (values.length < MIN_ESTIMATES) return false;
  const st = summarize(values);
  if (factor === 'effort') return st.q1 > 0 && st.q3 / st.q1 > THRESHOLDS.effort_ratio;
  if (factor === 'confidence') return values.includes(50) && values.includes(100);
  return stepPosition(st.q3) - stepPosition(st.q1) >= THRESHOLDS.step_span;
}

export function riceScore({ reach, impact, confidence, effort }) {
  if ([reach, impact, confidence, effort].some((v) => v === null || v === undefined) || !(effort > 0)) return null;
  return (reach * impact * (confidence / 100)) / effort;
}

const round = (x, d = 4) => (x === null || x === undefined ? null : Math.round(x * 10 ** d) / 10 ** d);

/**
 * Score one card from its known values and a list of estimates.
 * estimates: [{ participant_id, group, values: { factor: number|null }, note }]
 * fallback: optional { factor: { value, source } } used for factors this set did not estimate
 * (per-group scores borrow the overall value, research R3).
 */
export function scoreCard(known = {}, estimates = [], fallback = null) {
  const factors = {};
  const flags = { needs_estimates: false, thin: false, contested: [] };
  for (const f of FACTORS) {
    const k = known[f];
    const values = estimates.map((e) => e.values?.[f]).filter((v) => typeof v === 'number');
    const st = summarize(values);
    if (k && k.mode === 'locked') {
      factors[f] = { value: k.value, source: 'locked', ...st, contested: false };
      continue;
    }
    if (!st.count && fallback && fallback[f] && fallback[f].value !== null) {
      factors[f] = { value: fallback[f].value, source: 'overall', ...st, contested: false };
      continue;
    }
    const contested = isContested(f, values);
    factors[f] = { value: st.median, source: st.count ? (k ? 'suggested' : 'estimates') : 'none', ...st, contested };
    if (!st.count) flags.needs_estimates = true;
    else if (st.count < MIN_ESTIMATES) flags.thin = true;
    if (contested) flags.contested.push(f);
  }
  const score = flags.needs_estimates ? null : riceScore(Object.fromEntries(FACTORS.map((f) => [f, factors[f].value])));
  for (const f of FACTORS) for (const key of ['value', 'median', 'q1', 'q3']) factors[f][key] = round(factors[f][key]);
  return { score: round(score), flags, factors };
}

/** Sort scored rows (score desc, then title) and give competition ranks; unscored rows go last with rank null. */
export function rankRows(rows) {
  const scored = rows.filter((r) => r.score !== null).sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  const unscored = rows.filter((r) => r.score === null).sort((a, b) => a.title.localeCompare(b.title));
  let rank = 0;
  const ranked = scored.map((r, i, all) => {
    if (i === 0 || all[i - 1].score !== r.score) rank = i + 1;
    const tied = (i > 0 && all[i - 1].score === r.score) || (i + 1 < all.length && all[i + 1].score === r.score);
    return { rank, tied, ...r };
  });
  return [...ranked, ...unscored.map((r) => ({ rank: null, tied: false, ...r }))];
}

/** High and low estimators of a contested factor (research R2). */
export function sides(factor, estimates, st) {
  const high = [];
  const low = [];
  for (const e of estimates) {
    const v = e.values?.[factor];
    if (typeof v !== 'number') continue;
    const entry = { participant: e.name ?? null, group: e.group ?? null, value: v, note: e.note || '' };
    if (v >= st.q3) high.push(entry);
    else if (v <= st.q1) low.push(entry);
  }
  const byValue = (dir) => (a, b) => dir * (a.value - b.value) || String(a.participant).localeCompare(String(b.participant));
  return { high: high.sort(byValue(-1)), low: low.sort(byValue(1)) };
}

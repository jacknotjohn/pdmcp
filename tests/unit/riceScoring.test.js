import test from 'node:test';
import assert from 'node:assert/strict';
import { quantile, summarize, stepPosition, isContested, riceScore, scoreCard, rankRows, sides } from '../../src/exercises/rice/scoring.js';

const est = (rows) => rows.map(([name, group, values, note = '']) => ({ participant_id: name, name, group, values, note }));

test('quartiles use linear interpolation (QUARTILE.INC)', () => {
  assert.equal(quantile([1, 1, 4, 6], 0.25), 1);
  assert.equal(quantile([1, 1, 4, 6], 0.75), 4.5);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([7], 0.75), 7);
  assert.equal(quantile([], 0.5), null);
  assert.deepEqual(summarize([3, 1, 2]), { count: 3, median: 2, q1: 1.5, q3: 2.5, min: 1, max: 3 });
});

test('the median of an even count is the average of the two middle values, even between steps', () => {
  assert.equal(summarize([1, 2]).median, 1.5);
  assert.equal(summarize([0.25, 0.5, 2, 3]).median, 1.25);
});

test('step positions interpolate between scale steps', () => {
  assert.equal(stepPosition(0.25), 0);
  assert.equal(stepPosition(0.5), 1);
  assert.equal(stepPosition(1), 2);
  assert.equal(stepPosition(1.5), 2.5);
  assert.equal(stepPosition(3), 4);
});

test('contested rules: Effort, Reach/Impact steps, Confidence, and the 3-estimate minimum', () => {
  assert.equal(isContested('effort', [1, 1, 4, 6]), true); // Q3/Q1 = 4.5
  assert.equal(isContested('effort', [2, 2, 3, 4]), false); // 3.25 / 2 = 1.625
  assert.equal(isContested('effort', [1, 10]), false); // too few
  assert.equal(isContested('reach', [0.5, 0.5, 2, 2]), true); // steps 1 -> 3
  assert.equal(isContested('reach', [1, 1, 2, 2]), false); // steps 2 -> 3
  assert.equal(isContested('impact', [0.25, 1, 1, 3]), false); // Q1 0.8125 (pos 1.75), Q3 1.5 (pos 2.5)
  assert.equal(isContested('impact', [0.25, 0.25, 3, 3]), true);
  assert.equal(isContested('confidence', [50, 80, 100]), true);
  assert.equal(isContested('confidence', [80, 80, 100]), false);
  assert.equal(isContested('confidence', [50, 100]), false); // too few
});

test('score = R x I x C / E, Confidence as a fraction', () => {
  assert.equal(riceScore({ reach: 2, impact: 1, confidence: 80, effort: 2 }), 0.8);
  assert.equal(riceScore({ reach: 2, impact: 1, confidence: null, effort: 2 }), null);
});

test('scoreCard uses medians, locked values, and flags needs-estimates and thin', () => {
  const e = est([
    ['A', 'Sales', { reach: 3, impact: 2, confidence: 80, effort: 2 }],
    ['B', 'Sales', { reach: 2, impact: 2, confidence: 100, effort: 4 }],
    ['C', 'Eng', { reach: 3, impact: 1, confidence: 80, effort: 3 }],
  ]);
  const r = scoreCard({}, e);
  assert.equal(r.factors.reach.value, 3);
  assert.equal(r.factors.impact.value, 2);
  assert.equal(r.factors.confidence.value, 80);
  assert.equal(r.factors.effort.value, 3);
  assert.equal(r.score, 1.6); // 3 * 2 * 0.8 / 3
  assert.deepEqual(r.flags, { needs_estimates: false, thin: false, contested: [] });

  const locked = scoreCard({ reach: { value: 1, mode: 'locked' } }, e);
  assert.equal(locked.factors.reach.source, 'locked');
  assert.equal(locked.score, round(1 * 2 * 0.8 / 3));

  const thin = scoreCard({}, e.slice(0, 2));
  assert.equal(thin.flags.thin, true);
  assert.equal(thin.score, round(2.5 * 2 * 0.9 / 3));

  const dontKnow = est([['A', null, { reach: 3, impact: 2, confidence: null, effort: 2 }]]);
  const needs = scoreCard({}, dontKnow);
  assert.equal(needs.flags.needs_estimates, true);
  assert.equal(needs.score, null);
  assert.equal(needs.factors.confidence.source, 'none');

  // A suggested value is only a starting point: without estimates the factor still needs them.
  const sugg = scoreCard({ confidence: { value: 80, mode: 'suggested' } }, dontKnow);
  assert.equal(sugg.flags.needs_estimates, true);
  const sugg2 = scoreCard({ confidence: { value: 80, mode: 'suggested' } }, e);
  assert.equal(sugg2.factors.confidence.source, 'suggested');
});

test('contested factors are flagged, and high/low sides split at the quartiles', () => {
  const e = est([
    ['Ana', 'Eng', { effort: 1 }, 'Reuse the existing flow'],
    ['Bo', 'Eng', { effort: 1 }, ''],
    ['Cy', 'Eng', { effort: 4 }, 'Needs a migration'],
    ['Di', 'Eng', { effort: 6 }, 'Touches billing'],
  ]);
  const r = scoreCard({ reach: { value: 1, mode: 'locked' }, impact: { value: 1, mode: 'locked' }, confidence: { value: 100, mode: 'locked' } }, e);
  assert.deepEqual(r.flags.contested, ['effort']);
  assert.equal(r.factors.effort.contested, true);
  const s = sides('effort', e, summarize([1, 1, 4, 6]));
  assert.deepEqual(s.high.map((x) => x.participant), ['Di']); // >= Q3 4.5
  assert.deepEqual(s.low.map((x) => x.participant), ['Ana', 'Bo']); // <= Q1 1
  assert.equal(s.high[0].note, 'Touches billing');
});

test('per-group scores borrow the overall value for factors the group did not estimate', () => {
  const overall = { effort: { value: 2 } };
  const sales = est([['A', 'Sales', { reach: 3, impact: 1, confidence: 100 }]]);
  const r = scoreCard({}, sales, overall);
  assert.equal(r.factors.effort.source, 'overall');
  assert.equal(r.score, 1.5);
  assert.equal(r.flags.thin, true);
});

test('rankRows: score descending, ties share a rank, unscored last', () => {
  const rows = rankRows([
    { title: 'B', score: 2 },
    { title: 'A', score: 2 },
    { title: 'C', score: 5 },
    { title: 'D', score: null },
  ]);
  assert.deepEqual(rows.map((r) => [r.title, r.rank, r.tied]), [['C', 1, false], ['A', 2, true], ['B', 2, true], ['D', null, false]]);
});

function round(x) {
  return Math.round(x * 1e4) / 1e4;
}

// RICE scoring exercise: stakeholders estimate Reach, Impact, Confidence and Effort per card; the
// service combines medians into scores and shows where people disagree. Spec: specs/002-rice-scoring.
import { invalid } from '../../lib/errors.js';
import { toCsv } from '../../lib/csv.js';
import { LIMITS } from '../../domain/limits.js';
import { FACTORS, STEPS, CONFIDENCE, METHOD, THRESHOLDS, MIN_ESTIMATES, scoreCard, rankRows, sides, summarize } from './scoring.js';
import { buildRicePdf, buildContestedPdf } from './pdf.js';

export const LONG_SESSION_CARDS = 15;
const ENG_NAMES = ['eng', 'engineering', 'engineers'];
const UNITS = ['person-weeks', 'person-months'];
const MODES = ['locked', 'suggested'];
const KNOWN_VALUES = ['none', 'provided'];
const EFFORT_MAX = 10_000;

export const FACTOR_LABEL = { reach: 'Reach', impact: 'Impact', confidence: 'Confidence', effort: 'Effort' };
export const DEFAULT_LABELS = {
  reach: { high: 'nearly all users', middle: 'some users', low: 'very few users' },
  impact: { high: 'massive', middle: 'medium', low: 'minimal' },
};
const FACTOR_HELP = {
  reach: 'How many people this reaches in the period you care about.',
  impact: 'How much it moves the goal for each person it reaches.',
  confidence: 'How sure you are about the other estimates.',
  effort: 'How much work it takes, in total.',
};

const itemView = (it) => ({ id: it.id, title: it.title, description: it.description, link: it.link });
const lc = (s) => String(s ?? '').toLowerCase();
const knownOf = (item) => item.data?.known || {};
const fmt = (v) => (v === null || v === undefined ? '' : String(Math.round(v * 100) / 100));
const pct = (v) => (v === null || v === undefined ? '' : `${fmt(v)}%`);
export const fmtFactor = (f, v) => (v === null || v === undefined ? '-' : f === 'confidence' ? pct(v) : fmt(v));

export function engGroup(groups = []) {
  return groups.find((g) => ENG_NAMES.includes(lc(g))) || null;
}

/** Factors a member of `group` is asked about (before removing locked values). */
export function assignedFactors(rice, groups, group) {
  const a = rice.assignment;
  if (a === 'everyone') return [...FACTORS];
  if (a === 'split') {
    const eng = engGroup(groups);
    if (!eng) return [...FACTORS]; // until the PM names the Effort group (research R7)
    return lc(group) === lc(eng) ? ['effort'] : ['reach', 'impact', 'confidence'];
  }
  return FACTORS.filter((f) => {
    const list = a[f] || [];
    return !list.length || (group && list.some((g) => lc(g) === lc(group)));
  });
}

/** Who estimates each factor, in words. */
export function assignmentSummary(rice, groups) {
  const a = rice.assignment;
  if (a === 'everyone') return Object.fromEntries(FACTORS.map((f) => [f, 'everyone']));
  if (a === 'split') {
    const eng = engGroup(groups);
    if (!eng) return Object.fromEntries(FACTORS.map((f) => [f, 'everyone (no Eng group yet)']));
    const others = groups.filter((g) => g !== eng);
    return { reach: others.join(', ') || 'everyone else', impact: others.join(', ') || 'everyone else', confidence: others.join(', ') || 'everyone else', effort: eng };
  }
  return Object.fromEntries(FACTORS.map((f) => [f, (a[f] || []).length ? a[f].join(', ') : 'everyone']));
}

function asked(ctx, participant, item) {
  const known = knownOf(item);
  return assignedFactors(ctx.session.settings.rice, ctx.session.settings.groups, participant.group_name).filter(
    (f) => !(known[f] && known[f].mode === 'locked'),
  );
}

function labelsFor(rice, f) {
  if (!rice.labels || !rice.labels[f]) return null;
  const l = rice.labels[f];
  return { 3: l.high, 2: `between ${l.middle} and ${l.high}`, 1: l.middle, 0.5: `between ${l.low} and ${l.middle}`, 0.25: l.low };
}

function factorQuestion(rice, f, known) {
  const base = { factor: f, name: FACTOR_LABEL[f], help: FACTOR_HELP[f], suggested: known[f]?.mode === 'suggested' ? known[f].value : null };
  if (f === 'effort') return { ...base, kind: 'number', unit: rice.effort_unit, min_exclusive: 0 };
  if (f === 'confidence') {
    const names = { 100: 'high', 80: 'medium', 50: 'low' };
    return { ...base, kind: 'choice', options: [...CONFIDENCE].reverse().map((v) => ({ value: v, label: `${v}% (${names[v]})` })) };
  }
  const labels = labelsFor(rice, f);
  const plain = { 3: 'highest', 2: '', 1: 'middle', 0.5: '', 0.25: 'lowest' };
  return {
    ...base,
    kind: 'choice',
    options: [...STEPS].reverse().map((v) => ({ value: v, label: labels ? `${v}: ${labels[v]}` : plain[v] ? `${v} (${plain[v]})` : String(v) })),
  };
}

function answerOf(ctx, participant, itemId) {
  const r = ctx.responses.find((x) => x.participant_id === participant.id && x.task_key === itemId);
  return r ? r.data : null;
}

function buildTask(ctx, participant, item, factors) {
  const rice = ctx.session.settings.rice;
  const known = knownOf(item);
  const list = askableItems(ctx, participant);
  return {
    type: 'card',
    key: item.id,
    item: itemView(item),
    factors: factors.map((f) => factorQuestion(rice, f, known)),
    known: FACTORS.filter((f) => known[f]?.mode === 'locked').map((f) => ({ factor: f, name: FACTOR_LABEL[f], value: known[f].value, display: fmtFactor(f, known[f].value) })),
    effort_unit: rice.effort_unit,
    answer: answerOf(ctx, participant, item.id),
    index: list.findIndex((i) => i.id === item.id) + 1,
    total: list.length,
  };
}

function askableItems(ctx, participant) {
  return ctx.items.filter((it) => asked(ctx, participant, it).length);
}

function cleanLabelSet(input, f) {
  if (input === undefined || input === null || input === true) return { ...DEFAULT_LABELS[f] };
  if (typeof input !== 'object' || Array.isArray(input)) throw invalid(`"rice.labels.${f}" must be an object { high?, middle?, low? }.`);
  const out = {};
  for (const k of ['high', 'middle', 'low']) {
    const t = input[k] === undefined || input[k] === null ? '' : String(input[k]).replace(/\s+/g, ' ').trim();
    if (t.length > 80) throw invalid(`"rice.labels.${f}.${k}" must be at most 80 characters.`);
    out[k] = t || DEFAULT_LABELS[f][k];
  }
  return out;
}

function cleanValue(f, v, where) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (f === 'effort') {
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > EFFORT_MAX) throw invalid(`${where} (Effort) must be a positive number up to ${EFFORT_MAX}.`);
    return Math.round(n * 100) / 100;
  }
  if (f === 'confidence') {
    if (!CONFIDENCE.includes(n)) throw invalid(`${where} (Confidence) must be one of ${CONFIDENCE.join(', ')} (percent).`);
    return n;
  }
  if (!STEPS.includes(n)) throw invalid(`${where} (${FACTOR_LABEL[f]}) must be one of ${[...STEPS].reverse().join(', ')}.`);
  return n;
}

/** Notes and estimates per card, joined with participant names and groups. */
function estimatesByItem(ctx, participantFilter = null) {
  const pById = new Map(ctx.participants.map((p) => [p.id, p]));
  const out = new Map(ctx.items.map((i) => [i.id, []]));
  for (const r of ctx.responses) {
    if (!out.has(r.task_key) || r.data.skipped) continue;
    const p = pById.get(r.participant_id);
    if (participantFilter && !participantFilter(p)) continue;
    out.get(r.task_key).push({ participant_id: r.participant_id, name: p?.name ?? null, group: p?.group_name ?? null, values: r.data.estimates || {}, note: r.data.note || '' });
  }
  return out;
}

const groupLabel = (g) => g ?? '(no group)';

export default {
  type: 'rice',
  label: 'RICE scoring',
  revisable: true,
  progressLabel: 'cards',
  longSessionTarget: null, // the generic "comparisons" length warning does not apply; see settingsWarnings

  defaultSettings(itemCount) {
    return { target: Math.max(0, itemCount) };
  },

  describeTarget(settings) {
    return `Cards per person: every card (${settings.target}), each person estimating only the factors assigned to their group. People can revise until voting closes.`;
  },

  /** settings.rice (data-model.md Session.settings rice.*). */
  normalizeSettings(input, existing, { groups = [] } = {}) {
    const s = existing
      ? { ...existing }
      : { assignment: 'everyone', effort_unit: 'person-months', labels: null, assignment_chosen: false, effort_unit_chosen: false, known_chosen: false };
    if (input === undefined || input === null) return s;
    if (typeof input !== 'object' || Array.isArray(input)) throw invalid('"settings.rice" must be an object.');
    if (input.assignment !== undefined) {
      const a = input.assignment;
      if (a === 'everyone' || a === 'split') s.assignment = a;
      else if (a && typeof a === 'object' && !Array.isArray(a)) {
        const out = {};
        for (const [f, list] of Object.entries(a)) {
          if (!FACTORS.includes(f)) throw invalid(`"rice.assignment" keys must be factors (${FACTORS.join(', ')}); got "${f}".`);
          if (list === null || list === undefined) continue;
          if (!Array.isArray(list)) throw invalid(`"rice.assignment.${f}" must be a list of group names (empty = everyone).`);
          out[f] = list.map((g) => {
            const match = groups.find((x) => lc(x) === lc(String(g).trim()));
            if (!match) throw invalid(`"rice.assignment.${f}" names "${g}", which is not one of this session's groups (${groups.join(', ') || 'none set'}). Set the groups first.`);
            return match;
          });
        }
        s.assignment = out;
      } else throw invalid('"rice.assignment" must be "everyone", "split", or { reach, impact, confidence, effort } lists of groups.');
      s.assignment_chosen = true;
    }
    if (input.effort_unit !== undefined) {
      if (!UNITS.includes(input.effort_unit)) throw invalid(`"rice.effort_unit" must be one of ${UNITS.join(', ')}.`);
      s.effort_unit = input.effort_unit;
      s.effort_unit_chosen = true;
    }
    if (input.labels !== undefined) {
      if (input.labels === null || input.labels === false) s.labels = null;
      else if (input.labels === true) s.labels = { reach: { ...DEFAULT_LABELS.reach }, impact: { ...DEFAULT_LABELS.impact } };
      else if (typeof input.labels === 'object' && !Array.isArray(input.labels)) {
        s.labels = { reach: cleanLabelSet(input.labels.reach, 'reach'), impact: cleanLabelSet(input.labels.impact, 'impact') };
      } else throw invalid('"rice.labels" must be null (off), true (default labels) or { reach?, impact? } with { high?, middle?, low? }.');
    }
    if (input.known_values !== undefined) {
      if (!KNOWN_VALUES.includes(input.known_values)) throw invalid(`"rice.known_values" must be one of ${KNOWN_VALUES.join(', ')}.`);
      s.known_chosen = true;
    }
    return s;
  },

  /** Card `known` values (data-model.md Item.data known). undefined keeps, null clears. */
  normalizeItemData(input, existing = {}) {
    if (input === undefined) return existing;
    const data = { ...existing };
    if (input === null) {
      delete data.known;
      return data;
    }
    if (typeof input !== 'object' || Array.isArray(input)) throw invalid('"known" must be an object like { "reach": 2, "effort": { "value": 3, "mode": "suggested" } }.');
    const known = {};
    for (const [f, raw] of Object.entries(input)) {
      if (!FACTORS.includes(f)) throw invalid(`"known" keys must be factors (${FACTORS.join(', ')}); got "${f}".`);
      if (raw === null || raw === undefined) continue;
      const obj = typeof raw === 'object' ? raw : { value: raw };
      const mode = obj.mode === undefined ? 'locked' : obj.mode;
      if (!MODES.includes(mode)) throw invalid(`"known.${f}.mode" must be "locked" or "suggested".`);
      known[f] = { value: cleanValue(f, obj.value, `"known.${f}.value"`), mode };
    }
    if (Object.keys(known).length) data.known = known;
    else delete data.known;
    return data;
  },

  /** Up to three structured setup questions (research R5); `answered` ones are in current_setup. */
  setupQuestions(session, items) {
    const rice = session.settings.rice;
    const anyKnown = items.some((i) => Object.keys(knownOf(i)).length);
    return [
      {
        id: 'assignment',
        setting: 'settings.rice.assignment',
        question: 'Who should estimate what?',
        why: 'People estimate better what they know: engineers know Effort; product, sales and support know Reach and Impact.',
        options: [
          { value: 'everyone', label: 'Everyone scores everything', description: 'Each person estimates Reach, Impact, Confidence and Effort for every card.', default: true },
          { value: 'split', label: 'Split by expertise', description: 'The Eng group estimates Effort; everyone else estimates Reach, Impact and Confidence. Needs a group named Eng or Engineering.', default: false },
          { value: 'custom', label: 'Custom', description: 'Choose which groups estimate each factor: { "reach": ["Sales"], "effort": ["Eng"], ... } (an empty list means everyone).', default: false },
        ],
        answered: !!rice.assignment_chosen,
      },
      {
        id: 'effort_unit',
        setting: 'settings.rice.effort_unit',
        question: 'Should Effort be estimated in person-weeks or person-months?',
        why: 'Everyone needs the same unit for Effort estimates to be comparable.',
        options: [
          { value: 'person-months', label: 'Person-months', description: 'Good for features that take weeks to quarters.', default: true },
          { value: 'person-weeks', label: 'Person-weeks', description: 'Better when most cards are small.', default: false },
        ],
        answered: !!rice.effort_unit_chosen,
      },
      {
        id: 'known_values',
        setting: 'settings.rice.known_values, or "known" on each card',
        question: 'Do you already know any of these numbers, for example Reach from analytics or Effort from an engineering estimate?',
        why: 'Known numbers are filled in so nobody is asked to guess them. Only use real numbers from the PM; never invent them.',
        options: [
          { value: 'none', label: 'No, everyone estimates', description: 'Participants estimate every factor assigned to them.', default: true },
          { value: 'provided', label: 'Yes, I have some', description: 'Give them per card. Locked (default) means nobody is asked; suggested shows the value as a starting point people can change.', default: false },
        ],
        answered: !!rice.known_chosen || anyKnown,
      },
    ];
  },

  describeSetup(session, items) {
    const rice = session.settings.rice;
    const groups = session.settings.groups;
    const lines = [];
    const who = assignmentSummary(rice, groups);
    const preset = rice.assignment === 'everyone' ? 'Everyone scores everything' : rice.assignment === 'split' ? 'Split by expertise' : 'Custom';
    lines.push(
      `Who scores what: ${preset}${rice.assignment_chosen ? '' : ' (default)'}. ${FACTORS.map((f) => `${FACTOR_LABEL[f]}: ${who[f]}`).join('; ')}`,
    );
    lines.push(`Effort unit: ${rice.effort_unit}${rice.effort_unit_chosen ? '' : ' (default)'}`);
    const withKnown = items.filter((i) => Object.keys(knownOf(i)).length);
    if (withKnown.length) {
      const parts = withKnown.slice(0, 8).map((i) => {
        const k = knownOf(i);
        return `"${i.title}" ${FACTORS.filter((f) => k[f]).map((f) => `${FACTOR_LABEL[f]} ${fmtFactor(f, k[f].value)} ${k[f].mode}`).join(', ')}`;
      });
      lines.push(`Known values: ${parts.join('; ')}${withKnown.length > 8 ? `; and ${withKnown.length - 8} more cards` : ''}`);
    } else lines.push(rice.known_chosen ? 'Known values: none (everyone estimates)' : 'Known values: none given yet');
    lines.push(
      rice.labels
        ? `Scale labels: on. Reach ${rice.labels.reach.high} / ${rice.labels.reach.middle} / ${rice.labels.reach.low}; Impact ${rice.labels.impact.high} / ${rice.labels.impact.middle} / ${rice.labels.impact.low}`
        : 'Scale labels: off (default; Reach and Impact show 3, 2, 1, 0.5, 0.25)',
    );
    return lines;
  },

  settingsWarnings({ settings, items }) {
    const out = [];
    const rice = settings.rice;
    if (items.length > LONG_SESSION_CARDS) {
      out.push({
        code: 'LONG_SESSION',
        severity: 'warning',
        message: `Each person is asked to score ${items.length} cards, which takes roughly ${Math.ceil(items.length * 0.75)} minutes and risks drop-off.`,
        items: [],
        suggestion: `Consider ${LONG_SESSION_CARDS} cards or fewer, or split estimates by expertise so each person answers less.`,
      });
    }
    if (rice.assignment === 'split' && !engGroup(settings.groups)) {
      out.push({
        code: 'RICE_NO_ENG_GROUP',
        severity: 'warning',
        message: '"Split by expertise" needs a group named Eng or Engineering to estimate Effort; until there is one, everyone estimates everything.',
        items: [],
        suggestion: 'Add an Eng group, or set a custom assignment naming the group that estimates Effort.',
      });
    }
    if (typeof rice.assignment === 'object') {
      for (const f of FACTORS) {
        const missing = (rice.assignment[f] || []).filter((g) => !settings.groups.includes(g));
        if (missing.length) {
          out.push({ code: 'RICE_UNKNOWN_GROUP', severity: 'warning', message: `${FACTOR_LABEL[f]} is assigned to ${missing.join(', ')}, which is no longer a group.`, items: [], suggestion: 'Update the assignment.' });
        }
      }
    }
    const idle = settings.groups.filter((g) => !assignedFactors(rice, settings.groups, g).length);
    if (idle.length) {
      out.push({
        code: 'RICE_GROUP_NOTHING_TO_SCORE',
        severity: 'warning',
        message: `${idle.join(', ')} ${idle.length === 1 ? 'has' : 'have'} no factors to estimate, so members will be told there is nothing for them to score.`,
        items: [],
        suggestion: 'Assign them a factor, or remove the group.',
      });
    }
    const nobody = FACTORS.filter((f) => typeof rice.assignment === 'object' && (rice.assignment[f] || []).length && !(rice.assignment[f] || []).some((g) => settings.groups.includes(g)));
    if (nobody.length) {
      out.push({ code: 'RICE_FACTOR_UNASSIGNED', severity: 'warning', message: `Nobody can estimate ${nobody.map((f) => FACTOR_LABEL[f]).join(', ')}.`, items: [], suggestion: 'Assign it to an existing group or to everyone.' });
    }
    return out;
  },

  /** Question text for setup warnings this exercise adds (merged into suggested_questions). */
  warningQuestions(warnings) {
    const qs = [];
    if (warnings.some((w) => w.code === 'RICE_NO_ENG_GROUP')) qs.push('Which group should estimate Effort? (Split by expertise looks for a group named Eng or Engineering.)');
    return qs;
  },

  nextTask(ctx, participant) {
    const answered = new Set(ctx.responses.filter((r) => r.participant_id === participant.id).map((r) => r.task_key));
    for (const it of ctx.items) {
      if (answered.has(it.id)) continue;
      const f = asked(ctx, participant, it);
      if (f.length) return buildTask(ctx, participant, it, f);
    }
    return null;
  },

  getTask(ctx, participant, key) {
    const it = ctx.items.find((i) => i.id === key);
    if (!it) return null;
    const f = asked(ctx, participant, it);
    return f.length ? buildTask(ctx, participant, it, f) : null;
  },

  parseResponse(ctx, participant, body) {
    const key = typeof body?.key === 'string' ? body.key : '';
    const item = ctx.items.find((i) => i.id === key);
    if (!item) throw invalid('"key" must be the id of a current card (the task key from /me/next).');
    const factors = asked(ctx, participant, item);
    if (!factors.length) throw invalid('There is nothing on this card for you to estimate.');
    let note = body.note === undefined || body.note === null ? '' : String(body.note).trim();
    if (note.length > LIMITS.reasonMax) throw invalid(`"note" must be at most ${LIMITS.reasonMax} characters.`);
    const skipped = body.skipped === true;
    const estimates = {};
    if (!skipped) {
      const input = body.estimates ?? {};
      if (typeof input !== 'object' || Array.isArray(input)) throw invalid('"estimates" must be an object { reach?, impact?, confidence?, effort? }.');
      for (const f of Object.keys(input)) {
        if (!FACTORS.includes(f)) throw invalid(`Unknown factor "${f}".`);
      }
      for (const f of factors) {
        const v = input[f];
        estimates[f] = v === undefined || v === null || v === '' || v === 'unknown' ? null : cleanValue(f, v, `"estimates.${f}"`);
      }
    }
    return { task_key: item.id, data: { item_id: item.id, skipped, estimates, note, updated_at: new Date().toISOString() } };
  },

  progress(ctx, participant) {
    const list = askableItems(ctx, participant);
    const mine = new Map(ctx.responses.filter((r) => r.participant_id === participant.id).map((r) => [r.task_key, r.data]));
    const answered = list.filter((i) => mine.has(i.id)).length;
    return {
      answered,
      target: list.length,
      remaining_possible: list.length - answered,
      reached_target: answered >= list.length,
      nothing_to_score: list.length === 0,
      cards: list.map((i) => ({ key: i.id, title: i.title, answered: mine.has(i.id), skipped: !!mine.get(i.id)?.skipped })),
    };
  },

  results(ctx) {
    const st = ctx.session.settings;
    const rice = st.rice;
    const est = estimatesByItem(ctx);
    const overall = new Map();
    const rows = ctx.items.map((it) => {
      const r = scoreCard(knownOf(it), est.get(it.id));
      overall.set(it.id, r);
      const value = r.flags.needs_estimates ? null : Math.round(r.factors.reach.value * r.factors.impact.value * (r.factors.confidence.value / 100) * 1e4) / 1e4;
      return { item_id: it.id, title: it.title, score: r.score, value, effort: r.factors.effort.value, flags: r.flags, factors: r.factors };
    });
    const groups = st.groups || [];
    const byGroup = {};
    for (const g of groups) {
      const gEst = estimatesByItem(ctx, (p) => p?.group_name === g);
      const any = [...gEst.values()].some((l) => l.length);
      byGroup[g] = any
        ? rankRows(
            ctx.items.map((it) => {
              const r = scoreCard(knownOf(it), gEst.get(it.id), overall.get(it.id).factors);
              return { item_id: it.id, title: it.title, score: r.score, flags: r.flags, factors: r.factors };
            }),
          )
        : [];
    }
    const contested = [];
    for (const it of ctx.items) {
      const r = overall.get(it.id);
      for (const f of r.flags.contested) {
        const list = est.get(it.id).filter((e) => typeof e.values[f] === 'number');
        const st2 = summarize(list.map((e) => e.values[f]));
        const gs = [...new Set(list.map((e) => e.group))];
        const by_group = Object.fromEntries(gs.map((g) => [groupLabel(g), summarize(list.filter((e) => e.group === g).map((e) => e.values[f]))]));
        contested.push({ item_id: it.id, title: it.title, factor: f, overall: st2, by_group, ...sides(f, list, st2) });
      }
    }
    const pById = new Map(ctx.participants.map((p) => [p.id, p]));
    const iById = new Map(ctx.allItems.map((i) => [i.id, i]));
    const notes = ctx.responses
      .filter((r) => r.data.note)
      .map((r) => ({
        item_id: r.task_key,
        title: iById.get(r.task_key)?.title ?? r.task_key,
        participant: pById.get(r.participant_id)?.name ?? null,
        group: pById.get(r.participant_id)?.group_name ?? null,
        skipped: !!r.data.skipped,
        estimates: r.data.estimates,
        note: r.data.note,
        updated_at: r.data.updated_at || r.created_at,
      }));
    const active = new Set(ctx.items.map((i) => i.id));
    const live = ctx.responses.filter((r) => active.has(r.task_key));
    return {
      method: METHOD,
      thresholds: { min_estimates: MIN_ESTIMATES, ...THRESHOLDS },
      effort_unit: rice.effort_unit,
      assignment: assignmentSummary(rice, groups),
      answers: live.filter((r) => !r.data.skipped).length,
      skips: live.filter((r) => r.data.skipped).length,
      ranking: rankRows(rows),
      by_group: byGroup,
      contested,
      notes,
    };
  },

  /** Warnings and questions about the results (FR-212, FR-216). */
  resultWarnings(results) {
    const ex = results.exercise;
    const warnings = [];
    const questions = [];
    const needs = ex.ranking.filter((r) => r.flags.needs_estimates);
    if (needs.length) {
      const detail = needs.map((r) => `"${r.title}" (${FACTORS.filter((f) => r.factors[f].source === 'none').map((f) => FACTOR_LABEL[f]).join(', ')})`);
      warnings.push({ code: 'RICE_NEEDS_ESTIMATES', severity: 'warning', message: `${needs.length} card(s) have a factor nobody estimated, so they have no score: ${detail.join('; ')}.`, items: needs.map((r) => r.item_id), suggestion: 'Fill in the missing values as known values, or ask someone who knows to score them.' });
      questions.push(`Nobody estimated some factors for ${detail.join('; ')}. Do you know these values, or who could estimate them?`);
    }
    const thin = ex.ranking.filter((r) => r.flags.thin);
    if (thin.length) {
      warnings.push({ code: 'RICE_THIN', severity: 'info', message: `${thin.length} card(s) rest on fewer than ${MIN_ESTIMATES} estimates for a factor: ${thin.map((r) => `"${r.title}"`).join(', ')}.`, items: thin.map((r) => r.item_id), suggestion: 'Treat these scores as rough.' });
    }
    for (const c of ex.contested) {
      const groups = Object.entries(c.by_group).filter(([, s]) => s.count).map(([g, s]) => `${g} ${fmtFactor(c.factor, s.median)}`);
      const where = groups.length > 1 ? ` Group medians: ${groups.join(', ')}.` : '';
      warnings.push({ code: 'RICE_CONTESTED', severity: 'warning', message: `"${c.title}" is contested on ${FACTOR_LABEL[c.factor]}: estimates range ${fmtFactor(c.factor, c.overall.min)} to ${fmtFactor(c.factor, c.overall.max)}.${where}`, items: [c.item_id], suggestion: 'Read the contested report: it puts the notes of high and low estimators side by side.' });
      questions.push(`People disagree on ${FACTOR_LABEL[c.factor]} for "${c.title}" (${fmtFactor(c.factor, c.overall.min)} to ${fmtFactor(c.factor, c.overall.max)}${groups.length > 1 ? `; ${groups.join(' vs ')}` : ''}). Do you want the contested report, or to discuss it with the team?`);
    }
    return { warnings, suggested_questions: questions };
  },

  exportCsv(ctx, results) {
    const ex = results.exercise;
    const groups = Object.keys(ex.by_group);
    const header = ['rank', 'title', 'score', 'needs_estimates', 'thin', 'contested'];
    for (const f of FACTORS) header.push(`${f}`, `${f}_source`, `${f}_count`, `${f}_min`, `${f}_q1`, `${f}_median`, `${f}_q3`, `${f}_max`);
    header.push(...groups.map((g) => `score_${g}`), ...groups.map((g) => `rank_${g}`), 'tied');
    const gRow = Object.fromEntries(groups.map((g) => [g, new Map(ex.by_group[g].map((r) => [r.item_id, r]))]));
    const rows = ex.ranking.map((r) => {
      const row = [r.rank ?? '', r.title, r.score ?? '', r.flags.needs_estimates ? 'yes' : '', r.flags.thin ? 'yes' : '', r.flags.contested.join(' ')];
      for (const f of FACTORS) {
        const x = r.factors[f];
        row.push(x.value ?? '', x.source, x.count, x.min ?? '', x.q1 ?? '', x.median ?? '', x.q3 ?? '', x.max ?? '');
      }
      row.push(...groups.map((g) => gRow[g].get(r.item_id)?.score ?? ''), ...groups.map((g) => gRow[g].get(r.item_id)?.rank ?? ''), r.tied ? 'yes' : '');
      return row;
    });
    return toCsv([header, ...rows]);
  },

  exportPdf(ctx, results) {
    return buildRicePdf(ctx, results);
  },

  exportMarkdown(ctx, results) {
    const ex = results.exercise;
    const sess = results.session;
    const st = sess.settings;
    const esc = (t) => String(t ?? '').replace(/\|/g, '\\|').replace(/\n+/g, ' ');
    const rk = (r) => (r.rank === null ? '-' : `${r.rank}${r.tied ? '=' : ''}`);
    const flagText = (r) => [r.flags.needs_estimates ? 'needs estimates' : '', r.flags.thin ? 'thin' : '', r.flags.contested.length ? `contested: ${r.flags.contested.map((f) => FACTOR_LABEL[f]).join(', ')}` : ''].filter(Boolean).join('; ');
    const cell = (f, x) => (x.source === 'locked' ? `${fmtFactor(f, x.value)} (locked)` : x.count ? `${fmtFactor(f, x.value)} (${fmtFactor(f, x.min)}-${fmtFactor(f, x.max)}, n=${x.count})` : x.source === 'overall' ? `${fmtFactor(f, x.value)} (overall)` : '-');
    const L = [];
    L.push(`# ${ctx.session.title}`, '');
    L.push(`RICE scoring · status **${sess.status}** · ${results.totals.participants} participant(s), ${results.totals.active_participants} answered · ${ex.answers} card answer(s) · ${ex.skips} skip(s)`, '');
    L.push('## Session', '', '| | |', '|---|---|');
    L.push(`| Created | ${sess.created_at} |`);
    if (sess.published_at) L.push(`| Opened | ${sess.published_at} |`);
    if (sess.closed_at) L.push(`| Closed | ${sess.closed_at} (${sess.close_reason}) |`);
    L.push(`| Cards | ${results.totals.items} |`);
    L.push(`| Groups | ${st.groups.length ? esc(st.groups.join(', ')) : 'none'} |`);
    L.push(`| Effort unit | ${ex.effort_unit} |`);
    for (const f of FACTORS) L.push(`| ${FACTOR_LABEL[f]} estimated by | ${esc(ex.assignment[f])} |`);
    L.push('');
    L.push('## Ranking', '', `Score = Reach x Impact x Confidence / Effort (Effort in ${ex.effort_unit}). Each factor shows the median, then the range and number of estimates.`, '');
    L.push('| # | Card | Score | Reach | Impact | Confidence | Effort | Flags |', '|---|---|---|---|---|---|---|---|');
    for (const r of ex.ranking) {
      L.push(`| ${rk(r)} | ${esc(r.title)} | ${r.score ?? '-'} | ${FACTORS.map((f) => cell(f, r.factors[f])).join(' | ')} | ${flagText(r)} |`);
    }
    L.push('');
    if (ex.contested.length) {
      L.push('## Contested', '');
      for (const c of ex.contested) L.push(`- **${esc(c.title)}**, ${FACTOR_LABEL[c.factor]}: ${fmtFactor(c.factor, c.overall.min)} to ${fmtFactor(c.factor, c.overall.max)} (quartiles ${fmtFactor(c.factor, c.overall.q1)}-${fmtFactor(c.factor, c.overall.q3)}); ${c.high.length} high, ${c.low.length} low. See the contested report for their notes.`);
      L.push('');
    }
    const groups = Object.keys(ex.by_group).filter((g) => ex.by_group[g].length);
    if (groups.length) {
      L.push('## By group', '', 'Each group\'s medians for the factors it estimated; other factors use the overall value.', '');
      for (const g of groups) {
        L.push(`### ${esc(g)}`, '', '| # | Card | Score | Flags |', '|---|---|---|---|');
        for (const r of ex.by_group[g]) L.push(`| ${rk(r)} | ${esc(r.title)} | ${r.score ?? '-'} | ${flagText(r)} |`);
        L.push('');
      }
    }
    L.push('## Participation', '', '| Name | Group | Cards answered | Of |', '|---|---|---|---|');
    for (const p of results.participation) L.push(`| ${esc(p.name)} | ${esc(p.group ?? '')} | ${p.answered} | ${p.target} |`);
    L.push('');
    if (ex.notes.length) {
      L.push(`## Notes (${ex.notes.length})`, '');
      for (const n of ex.notes) {
        const vals = Object.entries(n.estimates || {}).map(([f, v]) => `${FACTOR_LABEL[f]} ${v === null ? "don't know" : fmtFactor(f, v)}`).join(', ');
        L.push(`- **${esc(n.title)}**, ${esc(n.participant ?? 'someone')}${n.group ? ` (${esc(n.group)})` : ''}${n.skipped ? ', skipped' : vals ? `, ${vals}` : ''}: "${esc(n.note)}"`);
      }
      L.push('');
    }
    if (results.comments.length) {
      L.push(`## Comments (${results.comments.length})`, '');
      for (const c of results.comments) L.push(`- **${esc(c.item_title)}**, ${esc(c.participant ?? 'someone')}${c.group ? ` (${esc(c.group)})` : ''}: "${esc(c.text)}"`);
      L.push('');
    }
    L.push('## Cards', '');
    for (const it of ctx.items) {
      const k = knownOf(it);
      const kn = FACTORS.filter((f) => k[f]).map((f) => `${FACTOR_LABEL[f]} ${fmtFactor(f, k[f].value)} (${k[f].mode})`);
      L.push(`- **${esc(it.title)}**${it.description ? `: ${esc(it.description)}` : ''}${it.link ? ` (${it.link})` : ''}${kn.length ? `. Known: ${kn.join(', ')}` : ''}`);
    }
    L.push('', '## Method', '', ex.method, '');
    return L.join('\n');
  },

  extraExports: {
    contested_markdown: {
      ext: 'contested.md',
      contentType: 'text/markdown; charset=utf-8',
      render: (ctx, results) => contestedMarkdown(ctx, results),
    },
    contested_pdf: {
      ext: 'contested.pdf',
      contentType: 'application/pdf',
      render: (ctx, results) => buildContestedPdf(ctx, results),
    },
  },
};

/** The contested report: per contested card and factor, spread by group and high vs low notes. */
export function contestedMarkdown(ctx, results) {
  const ex = results.exercise;
  const esc = (t) => String(t ?? '').replace(/\|/g, '\\|').replace(/\n+/g, ' ');
  const L = [`# Contested estimates: ${ctx.session.title}`, ''];
  L.push(
    'Cards where estimates disagree (thresholds: Effort quartiles more than 2.5x apart; Reach or Impact quartiles 2+ steps apart; Confidence both 50% and 100%; at least 3 estimates).',
    'High: at or above the upper quartile. Low: at or below the lower quartile. Notes are quoted as written; the service does not interpret them.',
    '',
  );
  if (!ex.contested.length) {
    L.push('No card is contested.', '');
    return L.join('\n');
  }
  for (const c of ex.contested) {
    const f = c.factor;
    L.push(`## ${esc(c.title)}: ${FACTOR_LABEL[f]}${f === 'effort' ? ` (${ex.effort_unit})` : ''}`, '');
    L.push(`Overall: median ${fmtFactor(f, c.overall.median)}, quartiles ${fmtFactor(f, c.overall.q1)}-${fmtFactor(f, c.overall.q3)}, range ${fmtFactor(f, c.overall.min)}-${fmtFactor(f, c.overall.max)}, ${c.overall.count} estimates.`, '');
    L.push('| Group | Estimates | Median | Range |', '|---|---|---|---|');
    for (const [g, s] of Object.entries(c.by_group)) L.push(`| ${esc(g)} | ${s.count} | ${fmtFactor(f, s.median)} | ${fmtFactor(f, s.min)}-${fmtFactor(f, s.max)} |`);
    L.push('');
    const side = (title, list) => {
      L.push(`**${title}**`, '');
      if (!list.length) L.push('- (nobody)');
      for (const e of list) L.push(`- ${fmtFactor(f, e.value)}, ${esc(e.participant ?? 'someone')}${e.group ? ` (${esc(e.group)})` : ''}: ${e.note ? `"${esc(e.note)}"` : '(no note)'}`);
      L.push('');
    };
    side('Estimated high', c.high);
    side('Estimated low', c.low);
  }
  return L.join('\n');
}

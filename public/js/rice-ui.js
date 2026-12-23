// Shared RICE pieces for the creator and admin pages: the three setup questions, "More options"
// labels, and the per-card known-value editor. They build plain API payloads (settings.rice, known).
import { h } from './api.js';

export const FACTORS = ['reach', 'impact', 'confidence', 'effort'];
export const NAME = { reach: 'Reach', impact: 'Impact', confidence: 'Confidence', effort: 'Effort' };
const STEPS = [3, 2, 1, 0.5, 0.25];
const CONF = [100, 80, 50];
export const DEFAULT_LABELS = {
  reach: { high: 'nearly all users', middle: 'some users', low: 'very few users' },
  impact: { high: 'massive', middle: 'medium', low: 'minimal' },
};

let uid = 0;
const radios = (name, options, value, onchange) =>
  h(
    'div',
    { class: 'rice-options', role: 'radiogroup' },
    options.map((o) =>
      h('label', { class: 'rice-option' }, h('input', { type: 'radio', name, value: o.value, checked: o.value === value, onchange }), h('span', {}, h('strong', {}, o.label), o.description ? h('span', { class: 'hint', style: 'display:block' }, o.description) : null)),
    ),
  );

/**
 * The three setup questions (who scores what, Effort unit, known values) plus scale labels.
 * Returns { el, moreEl, read(groups) -> settings.rice, knownWanted() }.
 */
export function riceSetup(rice = null, { onKnownChange, knownGiven = false } = {}) {
  const id = ++uid;
  const a = rice?.assignment ?? 'everyone';
  const preset = typeof a === 'object' ? 'custom' : a;
  const custom = h(
    'div',
    { class: `grid-2${preset === 'custom' ? '' : ' hidden'}`, style: 'margin-top:8px' },
    FACTORS.map((f) =>
      h('div', {}, h('label', { for: `as-${id}-${f}` }, `${NAME[f]} `, h('span', { class: 'hint' }, '(groups, comma-separated; blank = everyone)')), h('input', { type: 'text', id: `as-${id}-${f}`, value: typeof a === 'object' ? (a[f] || []).join(', ') : '' })),
    ),
  );
  const who = radios(
    `who-${id}`,
    [
      { value: 'everyone', label: 'Everyone scores everything', description: 'Each person estimates all four factors.' },
      { value: 'split', label: 'Split by expertise', description: 'The Eng group estimates Effort; everyone else Reach, Impact and Confidence. Needs a group named Eng or Engineering.' },
      { value: 'custom', label: 'Custom', description: 'Choose which groups estimate each factor.' },
    ],
    preset,
    (e) => custom.classList.toggle('hidden', e.target.value !== 'custom'),
  );
  const unit = radios(
    `unit-${id}`,
    [
      { value: 'person-months', label: 'Person-months', description: 'Default. For work that takes weeks to quarters.' },
      { value: 'person-weeks', label: 'Person-weeks', description: 'When most cards are small.' },
    ],
    rice?.effort_unit ?? 'person-months',
  );
  const known = radios(
    `known-${id}`,
    [
      { value: 'none', label: 'No, everyone estimates', description: 'Participants estimate every factor assigned to them.' },
      { value: 'provided', label: 'Yes, I know some', description: 'Enter them on the cards. Locked values are not asked; suggested ones are a starting point.' },
    ],
    knownGiven ? 'provided' : 'none',
    () => onKnownChange?.(),
  );
  const labelsOn = h('input', { type: 'checkbox', id: `lbl-${id}`, checked: !!rice?.labels });
  const labelInputs = {};
  const labelGrid = h(
    'div',
    { class: `grid-2${rice?.labels ? '' : ' hidden'}`, style: 'margin-top:8px' },
    ['reach', 'impact'].flatMap((f) =>
      ['high', 'middle', 'low'].map((k) => {
        const inp = h('input', { type: 'text', maxlength: '80', id: `lbl-${id}-${f}-${k}`, value: rice?.labels?.[f]?.[k] ?? '', placeholder: DEFAULT_LABELS[f][k] });
        labelInputs[`${f}.${k}`] = inp;
        return h('div', {}, h('label', { for: inp.id }, `${NAME[f]} ${k} (${k === 'high' ? 3 : k === 'middle' ? 1 : 0.25})`), inp);
      }),
    ),
  );
  labelsOn.addEventListener('change', () => labelGrid.classList.toggle('hidden', !labelsOn.checked));

  const el = h(
    'div',
    { class: 'stack rice-setup' },
    h('div', {}, h('label', {}, '1. Who should estimate what?'), who, custom),
    h('div', {}, h('label', {}, '2. Effort unit'), unit),
    h('div', {}, h('label', {}, '3. Do you already know any of these numbers? ', h('span', { class: 'hint' }, 'e.g. Reach from analytics')), known),
  );
  const moreEl = h('div', {}, h('label', {}, labelsOn, ' Words on the Reach and Impact scale'), h('p', { class: 'hint' }, 'Blank fields use the defaults shown. Steps 2 and 0.5 read as "between".'), labelGrid);
  const val = (name) => el.querySelector(`input[name="${name}-${id}"]:checked`)?.value;

  return {
    el,
    moreEl,
    knownWanted: () => val('known') === 'provided',
    read() {
      const p = val('who');
      const out = { effort_unit: val('unit'), known_values: val('known') };
      if (p === 'custom') {
        out.assignment = Object.fromEntries(FACTORS.map((f) => [f, el.querySelector(`#as-${id}-${f}`).value.split(',').map((g) => g.trim()).filter(Boolean)]));
      } else out.assignment = p;
      if (!labelsOn.checked) out.labels = null;
      else {
        out.labels = {};
        for (const f of ['reach', 'impact']) {
          out.labels[f] = {};
          for (const k of ['high', 'middle', 'low']) if (labelInputs[`${f}.${k}`].value.trim()) out.labels[f][k] = labelInputs[`${f}.${k}`].value.trim();
        }
      }
      return out;
    },
  };
}

/** Per-card known values: a value (or blank) per factor and locked/suggested. */
export function knownEditor(known = {}, unit = 'person-months') {
  const id = ++uid;
  const fields = {};
  const row = FACTORS.map((f) => {
    const k = known?.[f];
    let input;
    if (f === 'effort') input = h('input', { type: 'number', min: '0', step: 'any', id: `kn-${id}-${f}`, value: k ? String(k.value) : '', placeholder: unit, style: 'max-width:120px' });
    else {
      const vals = f === 'confidence' ? CONF : STEPS;
      input = h('select', { id: `kn-${id}-${f}` }, h('option', { value: '' }, 'not known'), vals.map((v) => h('option', { value: String(v), selected: k && k.value === v }, f === 'confidence' ? `${v}%` : String(v))));
    }
    const mode = h('select', { id: `kn-${id}-${f}-mode`, 'aria-label': `${NAME[f]}: locked or suggested` }, h('option', { value: 'locked', selected: !k || k.mode === 'locked' }, 'locked'), h('option', { value: 'suggested', selected: k?.mode === 'suggested' }, 'suggested'));
    fields[f] = { input, mode };
    return h('div', { class: 'known-field' }, h('label', { for: input.id, class: 'hint' }, NAME[f]), input, mode);
  });
  return {
    el: h('div', { class: 'known-editor' }, row),
    read() {
      const out = {};
      for (const f of FACTORS) {
        const v = fields[f].input.value;
        if (v === '') continue;
        out[f] = { value: Number(v), mode: fields[f].mode.value };
      }
      return Object.keys(out).length ? out : null;
    },
  };
}

export function knownText(known) {
  if (!known) return '';
  return FACTORS.filter((f) => known[f])
    .map((f) => `${NAME[f]} ${f === 'confidence' ? `${known[f].value}%` : known[f].value}${known[f].mode === 'suggested' ? ' (suggested)' : ''}`)
    .join(' · ');
}

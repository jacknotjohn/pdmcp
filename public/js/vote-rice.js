// RICE voting screen: one card at a time, only the factors assigned to this person, "don't know"
// on every factor, one optional note, skip, progress, and revising any card until voting closes.
import { api, h, toast, linkified } from './api.js';

let app;
let token;
let me;
let state = null; // { task, progress }
let busy = false;

const DONT_KNOW = 'unknown';

function header() {
  return h(
    'header',
    { class: 'topbar' },
    h('span', { class: 'brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, '⇅'), 'PdMCP'),
    h('span', { class: 'small muted' }, [me.name, me.group].filter(Boolean).join(' · ')),
  );
}

function progressBar(p) {
  const pct = Math.min(100, Math.round((100 * p.answered) / Math.max(1, p.target)));
  return [
    h(
      'div',
      { class: 'vote-head' },
      h('h1', { style: 'font-size:1.3rem;margin:0' }, me.session.title),
      h('span', { class: 'small muted', 'aria-live': 'polite' }, `${p.answered} of ${p.target} cards`),
    ),
    h(
      'div',
      { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(p.target), 'aria-valuenow': String(p.answered) },
      h('span', { style: `width:${pct}%` }),
    ),
  ];
}

function cardList(p, currentKey) {
  return h(
    'nav',
    { class: 'rice-cards', 'aria-label': 'All cards' },
    p.cards.map((c, i) =>
      h(
        'button',
        {
          type: 'button',
          class: `rice-chip${c.key === currentKey ? ' current' : ''}${c.answered ? ' done' : ''}`,
          title: c.title,
          'aria-label': `Card ${i + 1}: ${c.title}${c.answered ? (c.skipped ? ' (skipped)' : ' (scored)') : ''}`,
          'aria-current': c.key === currentKey ? 'true' : undefined,
          onclick: () => open(c.key),
        },
        String(i + 1),
      ),
    ),
  );
}

function message(title, body, ...extra) {
  app.replaceChildren(header(), h('div', { class: 'panel big-msg' }, h('h1', {}, title), h('p', { class: 'muted' }, body), ...extra.filter(Boolean)));
}

function factorField(f, previous) {
  const name = `f-${f.factor}`;
  const start = previous === undefined ? f.suggested : previous;
  const legend = [h('legend', {}, f.name), h('p', { class: 'hint rice-help' }, f.help)];
  const err = h('p', { class: 'small error-box rice-err', role: 'alert' });
  if (f.kind === 'number') {
    const unknown = previous === null;
    const input = h('input', {
      type: 'number',
      id: name,
      name,
      min: '0',
      step: 'any',
      inputmode: 'decimal',
      value: start === null || start === undefined ? '' : String(start),
      'aria-label': `${f.name} in ${f.unit}`,
      disabled: unknown,
    });
    const dk = h('input', { type: 'checkbox', id: `${name}-dk`, checked: unknown, onchange: (e) => (input.disabled = e.target.checked) });
    return h(
      'fieldset',
      { class: 'rice-factor', 'data-factor': f.factor, 'data-kind': 'number' },
      legend,
      f.suggested !== null && previous === undefined ? h('p', { class: 'small muted' }, `Suggested starting value: ${f.suggested}. Change it if you disagree.`) : null,
      h('div', { class: 'row' }, h('div', { class: 'rice-number' }, input, h('span', { class: 'muted' }, f.unit)), h('label', { class: 'rice-dk', for: `${name}-dk` }, dk, " Don't know")),
      err,
    );
  }
  const opts = [...f.options, { value: DONT_KNOW, label: "Don't know" }];
  const chosen = previous === null ? DONT_KNOW : start;
  return h(
    'fieldset',
    { class: 'rice-factor', 'data-factor': f.factor, 'data-kind': 'choice' },
    legend,
    f.suggested !== null && previous === undefined ? h('p', { class: 'small muted' }, `Suggested: ${f.factor === 'confidence' ? `${f.suggested}%` : f.suggested}. Change it if you disagree.`) : null,
    h(
      'div',
      { class: 'rice-options' },
      opts.map((o, i) =>
        h(
          'label',
          { class: `rice-option${o.value === DONT_KNOW ? ' dk' : ''}` },
          h('input', { type: 'radio', name, value: String(o.value), checked: chosen !== undefined && chosen !== null ? String(chosen) === String(o.value) : false, id: `${name}-${i}` }),
          h('span', {}, o.label),
        ),
      ),
    ),
    err,
  );
}

function readForm(form, task) {
  const estimates = {};
  let ok = true;
  for (const f of task.factors) {
    const fs = form.querySelector(`[data-factor=${f.factor}]`);
    const err = fs.querySelector('.rice-err');
    err.textContent = '';
    if (f.kind === 'number') {
      if (fs.querySelector(`#f-${f.factor}-dk`).checked) estimates[f.factor] = null;
      else {
        const v = Number(fs.querySelector('input[type=number]').value);
        if (!fs.querySelector('input[type=number]').value || !(v > 0)) {
          err.textContent = `Enter a number above 0, or tick "Don't know".`;
          ok = false;
        } else estimates[f.factor] = v;
      }
    } else {
      const sel = fs.querySelector('input[type=radio]:checked');
      if (!sel) {
        err.textContent = 'Pick a value, or "Don\'t know".';
        ok = false;
      } else estimates[f.factor] = sel.value === DONT_KNOW ? null : Number(sel.value);
    }
  }
  return ok ? estimates : null;
}

function render() {
  const { task, progress } = state;
  if (progress.nothing_to_score) {
    return message('Nothing for you to score', 'The organizer has not assigned any estimates to your group. Thank you for joining!');
  }
  if (!task) return done();
  const prev = task.answer;
  const known = task.known.length
    ? h('p', { class: 'small muted rice-known' }, 'Already known: ', task.known.map((k) => `${k.name} ${k.display}`).join(', '))
    : null;
  const note = h('textarea', { id: 'note', maxlength: '1000', rows: '2', placeholder: 'Why? One line on what drives your estimates (optional, helps when people disagree)' }, prev?.note || '');
  const form = h(
    'form',
    { class: 'rice-form', onsubmit: (e) => {
      e.preventDefault();
      save(form, false);
    } },
    task.factors.map((f) => factorField(f, prev && !prev.skipped ? prev.estimates?.[f.factor] : undefined)),
    h('div', { class: 'why' }, h('label', { for: 'note', class: 'hint' }, 'Note'), note),
    h(
      'div',
      { class: 'vote-actions' },
      h('button', { class: 'btn primary', type: 'submit' }, prev ? 'Save changes' : 'Save and next'),
      h('button', { class: 'btn', type: 'button', onclick: () => save(form, true) }, 'Skip this card'),
    ),
  );
  app.replaceChildren(
    header(),
    ...progressBar(progress),
    cardList(progress, task.key),
    h(
      'article',
      { class: 'card-wrap rice-card' },
      h('div', { class: 'rice-card-head' }, h('span', { class: 'small muted' }, `Card ${task.index} of ${task.total}`), prev ? h('span', { class: 'badge' }, prev.skipped ? 'Skipped' : 'Scored') : null),
      h('span', { class: 'card-title' }, task.item.title),
      task.item.description ? h('span', { class: 'card-desc' }, linkified(task.item.description)) : null,
      task.item.link ? h('a', { class: 'small', href: task.item.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open link ↗') : null,
      known,
    ),
    form,
    h('p', { class: 'small muted center' }, 'Your estimates are private until results are shared. You can change any card until voting closes.'),
  );
  form.querySelector('input')?.focus({ preventScroll: true });
}

function done() {
  const p = state.progress;
  message(
    'Thanks, you have scored every card!',
    'You can revise any card until voting closes.',
    h(
      'ul',
      { class: 'items-list', style: 'text-align:left;margin-top:12px' },
      p.cards.map((c) =>
        h('li', {}, h('span', { class: 'grow' }, c.title, c.skipped ? h('span', { class: 'small muted' }, ' (skipped)') : null), h('button', { class: 'btn small', type: 'button', onclick: () => open(c.key) }, 'Edit')),
      ),
    ),
  );
}

async function save(form, skipped) {
  if (busy) return;
  const task = state.task;
  const estimates = skipped ? {} : readForm(form, task);
  if (!estimates) return;
  busy = true;
  const wasAnswered = !!task.answer;
  try {
    await api('POST', '/me/responses', { token, body: { key: task.key, skipped, estimates, note: form.querySelector('#note').value } });
    if (wasAnswered) toast('Saved');
    await next();
  } catch (e) {
    if (e.code === 'SESSION_CLOSED') return location.reload();
    toast(e.message);
  } finally {
    busy = false;
  }
}

async function next() {
  try {
    state = await api('GET', '/me/next', { token });
    render();
    window.scrollTo({ top: 0 });
  } catch (e) {
    if (e.code === 'SESSION_CLOSED' || e.code === 'SESSION_NOT_OPEN') return location.reload();
    toast(e.message);
  }
}

async function open(key) {
  try {
    state = await api('GET', `/me/task?key=${encodeURIComponent(key)}`, { token });
    render();
    window.scrollTo({ top: 0 });
  } catch (e) {
    toast(e.message);
  }
}

export function start(container, participantToken, info) {
  app = container;
  token = participantToken;
  me = info;
  document.title = `Score · ${me.session.title}`;
  return next();
}

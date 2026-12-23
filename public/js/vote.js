import { api, h, tokenFromHash, fatal, toast, linkified } from './api.js';

const app = document.getElementById('app');
const token = tokenFromHash();
const keepKey = `pp-keep-${token.slice(0, 16)}`;
let me = null;
let current = null; // { task, progress, finished_all }
let busy = false;
let pairShown = false; // keyboard shortcuts act only while a pair is on screen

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
      h('span', { class: 'small muted', 'aria-live': 'polite' }, `${p.answered} of ${p.target}`),
    ),
    h(
      'div',
      { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(p.target), 'aria-valuenow': String(p.answered) },
      h('span', { style: `width:${pct}%` }),
    ),
  ];
}

function message(title, body, ...actions) {
  pairShown = false;
  app.replaceChildren(header(), h('div', { class: 'panel big-msg' }, h('h1', {}, title), h('p', { class: 'muted' }, body), h('div', { class: 'row', style: 'justify-content:center' }, actions.filter(Boolean))));
}

async function showResults() {
  try {
    const r = await api('GET', '/me/results', { token });
    const rice = me.session.exercise_type === 'rice';
    const rows = r.ranking.map((x) => h('tr', {}, h('td', { class: 'num' }, x.rank === null ? '-' : `${x.rank}${x.tied ? '=' : ''}`), h('td', {}, x.title), h('td', { class: 'num' }, rice ? (x.score ?? 'needs estimates') : x.rating)));
    app.replaceChildren(
      header(),
      h('h1', {}, `Results: ${r.session.title}`),
      h('p', { class: 'muted' }, `${r.totals.participants} people, ${r.totals.responses} answers.`),
      h('div', { class: 'panel table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, 'Feature'), h('th', { class: 'num' }, rice ? 'RICE score' : 'Rating'))), h('tbody', {}, rows))),
    );
  } catch (e) {
    toast(e.message);
  }
}

function cardView(item, side, keyHint) {
  const desc = h('span', { class: 'card-desc clamped' }, linkified(item.description || ''));
  const commentBox = h('div', { class: 'card-comment hidden' });
  const wrap = h('div', { class: 'card-wrap', 'data-side': side });
  const choose = h(
    'button',
    { class: 'card-choice', type: 'button', 'aria-label': `Choose ${item.title}`, onclick: () => answer(side, wrap) },
    h('span', { class: 'card-key', 'aria-hidden': 'true' }, keyHint),
    h('span', { class: 'card-title' }, item.title),
    item.description ? desc : null,
  );
  const tools = h('div', { class: 'card-tools' });
  if (item.description && item.description.length > 140) {
    tools.append(
      h('button', { class: 'linklike', type: 'button', onclick: (e) => {
        desc.classList.toggle('clamped');
        e.target.textContent = desc.classList.contains('clamped') ? 'More' : 'Less';
      } }, 'More'),
    );
  }
  if (item.link) tools.append(h('a', { href: item.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open link ↗'));
  tools.append(
    h('button', { class: 'linklike', type: 'button', onclick: () => {
      if (!commentBox.childElementCount) {
        const ta = h('textarea', { maxlength: '1000', 'aria-label': `Comment on ${item.title}`, placeholder: 'e.g. "This is really two features" or "Not sure what this means"' });
        const err = h('span', { class: 'small error-box' });
        commentBox.append(
          ta,
          h('div', { class: 'row', style: 'margin-top:6px' },
            h('button', { class: 'btn small', type: 'button', onclick: async () => {
              if (!ta.value.trim()) return;
              try {
                await api('POST', '/me/comments', { token, body: { item_id: item.id, text: ta.value } });
                commentBox.replaceChildren(h('span', { class: 'small muted' }, 'Comment saved. Thanks!'));
              } catch (e) {
                err.textContent = e.message;
              }
            } }, 'Save comment'),
            err),
        );
      }
      commentBox.classList.toggle('hidden');
      commentBox.querySelector('textarea')?.focus();
    } }, 'Comment'),
  );
  wrap.append(choose, tools, commentBox);
  return wrap;
}

function render() {
  const { task, progress, finished_all } = current;
  if (finished_all) {
    return message("You've compared every pair", 'There is nothing left to compare. Thank you!');
  }
  if (progress.reached_target && !sessionStorage.getItem(keepKey)) {
    return message(
      'Thanks, you are done!',
      `You made ${progress.answered} picks. You can stop here, or keep going to sharpen the ranking.`,
      h('button', { class: 'btn primary', type: 'button', onclick: () => {
        sessionStorage.setItem(keepKey, '1');
        render();
      } }, 'Keep going'),
    );
  }
  pairShown = true;
  const why = h('input', { type: 'text', id: 'why', maxlength: '1000', placeholder: 'Why? (optional, sent with your pick)' });
  app.replaceChildren(
    header(),
    ...progressBar(progress),
    h('p', { class: 'prompt' }, 'Which matters more?'),
    h('div', { class: 'pair' }, cardView(task.a, 'a', '←'), cardView(task.b, 'b', '→')),
    h('div', { class: 'why' }, h('label', { for: 'why', class: 'hint' }, 'Reason for your pick'), why),
    h('div', { class: 'vote-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => answer('skip') }, "Skip: can't decide / don't know")),
    h('p', { class: 'kbd-help small muted' }, h('kbd', {}, '←'), ' / ', h('kbd', {}, '→'), ' to pick, ', h('kbd', {}, 'S'), ' to skip'),
  );
}

async function answer(choice, wrap) {
  if (busy || !pairShown || !current?.task) return;
  busy = true;
  wrap?.classList.add('chosen');
  const reason = document.getElementById('why')?.value || '';
  try {
    await api('POST', '/me/responses', { token, body: { key: current.task.key, choice, reason } });
  } catch (e) {
    if (e.code !== 'ALREADY_ANSWERED') {
      busy = false;
      wrap?.classList.remove('chosen');
      if (e.code === 'SESSION_CLOSED') return load();
      return toast(e.message);
    }
  }
  await loadNext();
  busy = false;
}

async function loadNext() {
  try {
    current = await api('GET', '/me/next', { token });
    render();
  } catch (e) {
    if (e.code === 'SESSION_CLOSED' || e.code === 'SESSION_NOT_OPEN') return load();
    fatal(app, e.message);
  }
}

async function load() {
  if (!token) return fatal(app, 'This link is incomplete. Ask the organizer to send it again.');
  try {
    me = await api('GET', '/me', { token });
  } catch (e) {
    return fatal(app, e.message);
  }
  if (me.session.status === 'draft') return message(me.session.title, 'Voting has not started yet. Check back once the organizer opens it.');
  if (me.session.status === 'closed') {
    return message(
      'Voting has ended',
      me.session.exercise_type === 'rice' ? `Thanks, ${me.name}! You scored ${me.progress.answered} card(s).` : `Thanks, ${me.name}! You made ${me.progress.answered} picks.`,
      me.session.results_available ? h('button', { class: 'btn primary', type: 'button', onclick: showResults }, 'See results') : null,
    );
  }
  if (me.session.exercise_type === 'rice') {
    const { start } = await import('./vote-rice.js');
    return start(app, token, me);
  }
  await loadNext();
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (!pairShown || !current?.task) return;
  if (e.key === 'ArrowLeft') answer('a', document.querySelector('[data-side=a]'));
  else if (e.key === 'ArrowRight') answer('b', document.querySelector('[data-side=b]'));
  else if (e.key === 's' || e.key === 'S') answer('skip');
});

load();

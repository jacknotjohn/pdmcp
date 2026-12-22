// Creator dashboard, reached through the admin link (/admin#<admin_token>).
// Uses only the public API, so it can never do more than an agent can (Principle I).
import { api, h, tokenFromHash, fatal, toast, copy, snippet, warningList, fmtDate } from './api.js';

const app = document.getElementById('app');
const token = tokenFromHash();
let state = null; // GET /admin/session
let groupTab = null;

const call = (method, path, body) => api(method, path, { token, body });

async function act(fn, ok) {
  try {
    await fn();
    if (ok) toast(ok);
    await load();
  } catch (e) {
    toast(e.message);
  }
}

function section(title, ...children) {
  return h('section', { class: 'panel stack' }, h('h2', {}, title), ...children);
}

function headerView(s) {
  return h(
    'div',
    { class: 'stack' },
    h(
      'header',
      { class: 'topbar' },
      h('a', { class: 'brand', href: '/' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, '⇅'), 'Product Prioritization'),
      h('span', { class: `badge ${s.status}` }, s.status),
    ),
    h('h1', {}, s.title),
    h(
      'div',
      { class: 'notice warning' },
      h('strong', {}, 'Bookmark this page: its link is the only key to this session.'),
      h('span', { class: 'small' }, 'Anyone with it can manage the session. ', h('button', { class: 'linklike', type: 'button', onclick: () => copy(location.href, 'Admin link copied') }, 'Copy admin link')),
    ),
    s.purge_at ? h('p', { class: 'small muted' }, `Closed ${fmtDate(s.closed_at)}. This hosted copy will be deleted on ${fmtDate(s.purge_at)}; export what you need.`) : null,
  );
}

function checksView() {
  const { warnings, suggested_questions } = state;
  if (!warnings.length) return null;
  return section(
    'Things to check',
    ...warningList(warnings),
    suggested_questions.length ? h('details', {}, h('summary', { class: 'small' }, 'Questions worth answering'), h('ul', { class: 'small' }, suggested_questions.map((q) => h('li', {}, q)))) : null,
  );
}

function itemsView(s) {
  const editable = s.status !== 'closed';
  const list = h(
    'ul',
    { class: 'items-list' },
    s.items.map((it) => {
      const view = h(
        'div',
        { class: 'grow' },
        h('strong', {}, it.title),
        it.description ? h('div', { class: 'desc' }, it.description) : h('div', { class: 'desc' }, h('em', {}, 'No description')),
      );
      const li = h('li', {}, view);
      if (editable) {
        li.append(
          h('button', { class: 'btn small', type: 'button', onclick: () => {
            const t = h('input', { type: 'text', value: it.title, maxlength: '80', 'aria-label': 'Title' });
            const d = h('input', { type: 'text', value: it.description, maxlength: '500', 'aria-label': 'Description', style: 'margin-top:6px' });
            view.replaceChildren(t, d, h('div', { class: 'row', style: 'margin-top:6px' },
              h('button', { class: 'btn small primary', type: 'button', onclick: () => act(() => call('PATCH', `/admin/items/${it.id}`, { title: t.value, description: d.value }), 'Saved') }, 'Save'),
              h('button', { class: 'btn small', type: 'button', onclick: load }, 'Cancel')));
            t.focus();
          } }, 'Edit'),
          h('button', { class: 'btn small danger', type: 'button', onclick: () => {
            if (s.status === 'open' && !confirm(`Remove "${it.title}"? Its comparisons will stop counting.`)) return;
            act(() => call('DELETE', `/admin/items/${it.id}`), 'Removed');
          } }, 'Remove'),
        );
      }
      return li;
    }),
  );
  const add = editable
    ? h(
        'form',
        { class: 'row', onsubmit: (e) => {
          e.preventDefault();
          const title = e.target.querySelector('#new-title').value;
          const description = e.target.querySelector('#new-desc').value;
          act(() => call('POST', '/admin/items', { items: [{ title, description }] }), 'Card added');
        } },
        h('input', { type: 'text', id: 'new-title', placeholder: 'New card title', maxlength: '80', required: true, style: 'flex:1;min-width:180px', 'aria-label': 'New card title' }),
        h('input', { type: 'text', id: 'new-desc', placeholder: 'Description', maxlength: '500', style: 'flex:2;min-width:180px', 'aria-label': 'New card description' }),
        h('button', { class: 'btn', type: 'submit' }, 'Add card'),
      )
    : null;
  return section(`Cards (${s.items.length})`, list, add);
}

function settingsView(s) {
  if (s.status === 'closed') return null;
  const st = s.settings;
  const groups = h('input', { type: 'text', id: 'groups', value: st.groups.join(', '), placeholder: 'Engineering, Sales, Design' });
  const target = h('input', { type: 'number', id: 'target', min: '1', max: '1000', value: st.target_is_default ? '' : String(st.target), placeholder: `${st.target} (default)` });
  const deadline = h('input', { type: 'datetime-local', id: 'deadline', value: st.deadline ? new Date(Date.parse(st.deadline) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '' });
  const share = h('input', { type: 'checkbox', id: 'share', checked: st.results_visibility === 'participants_after_close' });
  const openLink = h('input', { type: 'checkbox', id: 'openlink', checked: s.open_link_enabled });
  return section(
    'Settings',
    h(
      'form',
      { class: 'stack', onsubmit: (e) => {
        e.preventDefault();
        const settings = {
          groups: groups.value.split(',').map((g) => g.trim()).filter(Boolean),
          target: target.value ? Number(target.value) : null,
          deadline: deadline.value ? new Date(deadline.value).toISOString() : null,
          results_visibility: share.checked ? 'participants_after_close' : 'admin',
        };
        act(() => call('PATCH', '/admin/session', { settings, open_link_enabled: openLink.checked }), 'Settings saved');
      } },
      h('div', { class: 'grid-2' },
        h('div', {}, h('label', { for: 'groups' }, 'Groups ', h('span', { class: 'hint' }, '(comma-separated)')), groups),
        h('div', {}, h('label', { for: 'target' }, 'Comparisons per person'), target)),
      h('div', { class: 'grid-2' },
        h('div', {}, h('label', { for: 'deadline' }, 'Deadline'), deadline),
        h('div', {}, h('label', {}, share, ' Show results to participants after closing'), h('label', {}, openLink, ' Open link enabled'))),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit' }, 'Save settings')),
    ),
  );
}

function linksView(s, links, participants) {
  if (s.status === 'closed') return null;
  const groups = s.settings.groups;
  const name = h('input', { type: 'text', id: 'p-name', placeholder: 'Name', maxlength: '60', required: true, style: 'flex:1;min-width:140px', 'aria-label': 'Participant name' });
  const group = groups.length ? h('select', { id: 'p-group', style: 'flex:1;min-width:120px', 'aria-label': 'Group' }, h('option', { value: '' }, 'No group'), groups.map((g) => h('option', { value: g }, g))) : null;
  const personal = participants.filter((p) => p.link);
  return section(
    'Share',
    s.status === 'draft' ? h('div', { class: 'notice' }, 'Links start working once you publish.') : null,
    links.open ? h('div', {}, h('h3', {}, 'Open link'), h('p', { class: 'small muted' }, 'Anyone with it enters their name and picks a group.'), snippet(links.open)) : h('p', { class: 'muted small' }, 'The open link is off.'),
    h('h3', {}, 'Personal links'),
    h('form', { class: 'row', onsubmit: (e) => {
      e.preventDefault();
      act(() => call('POST', '/admin/participants', { participants: [{ name: name.value, group: group?.value || undefined }] }), 'Link created');
    } }, name, group, h('button', { class: 'btn', type: 'submit' }, 'Create link')),
    personal.length
      ? h('ul', { class: 'items-list' }, personal.map((p) => h('li', {}, h('div', { class: 'grow' }, h('strong', {}, p.name), p.group ? h('span', { class: 'muted small' }, ` · ${p.group}`) : null), h('button', { class: 'btn small', type: 'button', onclick: () => copy(p.link, `Link for ${p.name} copied`) }, 'Copy link'))))
      : null,
  );
}

function participationView(participants) {
  if (!participants.length) return null;
  return section(
    `Participation (${participants.length})`,
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Group'), h('th', { class: 'num' }, 'Answered'), h('th', {}, 'Last seen'))),
      h('tbody', {}, participants.map((p) => h('tr', {}, h('td', {}, p.name), h('td', {}, p.group || ''), h('td', { class: 'num' }, `${p.answered} / ${p.target}${p.reached_target ? ' ✓' : ''}`), h('td', { class: 'small muted' }, fmtDate(p.last_seen_at))))))),
  );
}

function rankingTable(rows) {
  if (!rows.length) return h('p', { class: 'muted' }, 'No comparisons yet.');
  const lo = Math.min(...rows.map((r) => r.ci_low));
  const hi = Math.max(...rows.map((r) => r.ci_high));
  const pos = (v) => `${(100 * (v - lo)) / Math.max(1, hi - lo)}%`;
  return h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, 'Feature'), h('th', { class: 'num' }, 'Rating'), h('th', {}, '95% band'), h('th', { class: 'num' }, 'W–L'), h('th', { class: 'num' }, 'Skips'))),
    h('tbody', {}, rows.map((r) => h('tr', {},
      h('td', { class: 'num', title: r.tied ? 'Exact tie' : null }, `${r.rank}${r.tied ? '=' : ''}`),
      h('td', {}, r.title),
      h('td', { class: 'num' }, r.rating),
      h('td', { title: `${r.ci_low}–${r.ci_high}` }, h('div', { class: 'band', 'aria-label': `${r.ci_low} to ${r.ci_high}` }, h('span', { style: `left:${pos(r.ci_low)};right:calc(100% - ${pos(r.ci_high)})` }), h('i', { style: `left:calc(${pos(r.rating)} - 1px)` }))),
      h('td', { class: 'num' }, `${r.wins}–${r.losses}`),
      h('td', { class: 'num' }, r.skips),
    )))));
}

async function download(format) {
  try {
    const res = await api('GET', `/admin/export?format=${format}`, { token, raw: true });
    const blob = await res.blob();
    const name = (res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || `export.${format}`;
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
  } catch (e) {
    toast(e.message);
  }
}

function resultsView(s, results) {
  const ex = results.exercise;
  const groups = Object.keys(ex.by_group);
  const tabs = groups.length
    ? h('div', { class: 'tabs', role: 'tablist' }, ['Everyone', ...groups].map((g) => h('button', { class: 'btn small', type: 'button', role: 'tab', 'aria-selected': String((groupTab || 'Everyone') === g), onclick: () => {
        groupTab = g;
        render();
      } }, g)))
    : null;
  const rows = !groupTab || groupTab === 'Everyone' ? ex.ranking : ex.by_group[groupTab] || [];
  const reasons = ex.reasons.length
    ? h('details', {}, h('summary', {}, `Reasons given (${ex.reasons.length})`), h('ul', { class: 'small' }, ex.reasons.map((r) => h('li', {}, h('strong', {}, r.winner || 'Skipped'), r.winner ? ` over ${r.winner === r.a ? r.b : r.a}` : ` (${r.a} vs ${r.b})`, `: "${r.reason}" (${[r.participant, r.group].filter(Boolean).join(', ')})`))))
    : null;
  const comments = results.comments.length
    ? h('details', {}, h('summary', {}, `Comments on cards (${results.comments.length})`), h('ul', { class: 'small' }, results.comments.map((c) => h('li', {}, h('strong', {}, c.item_title), `: "${c.text}" (${[c.participant, c.group].filter(Boolean).join(', ')})`))))
    : null;
  return section(
    s.status === 'closed' ? 'Final results' : 'Results so far',
    h('p', { class: 'small muted' }, `${results.totals.responses} answers from ${results.totals.active_participants} people · ${ex.skips} skips. Ratings: 1500 is average; +100 means about a 64% chance of being picked over an average card.`),
    tabs,
    rankingTable(rows),
    reasons,
    comments,
    h('div', { class: 'row' },
      h('button', { class: 'btn', type: 'button', onclick: () => download('pdf') }, 'PDF report (charts)'),
      h('button', { class: 'btn', type: 'button', onclick: () => download('json') }, 'Download JSON (everything)'),
      h('button', { class: 'btn', type: 'button', onclick: () => download('markdown') }, 'Markdown report'),
      h('button', { class: 'btn', type: 'button', onclick: () => download('csv') }, 'CSV')),
  );
}

function actionsView(s) {
  const buttons = [];
  if (s.status === 'draft') {
    buttons.push(h('button', { class: 'btn primary', type: 'button', onclick: () => act(() => call('POST', '/admin/publish'), 'Published: voting is open') }, 'Publish and open voting'));
  }
  if (s.status === 'open') {
    buttons.push(h('button', { class: 'btn primary', type: 'button', onclick: () => confirm('Close voting? Results freeze and links stop accepting votes.') && act(() => call('POST', '/admin/close'), 'Voting closed') }, 'Close voting'));
  }
  if (s.status === 'closed') {
    buttons.push(h('button', { class: 'btn danger', type: 'button', onclick: async () => {
      if (!confirm('I have downloaded what I need. Delete the hosted copy now? This cannot be undone.')) return;
      await call('POST', '/admin/export/confirm');
      app.replaceChildren(h('div', { class: 'panel big-msg' }, h('h1', {}, 'Deleted'), h('p', { class: 'muted' }, 'The session and all its data are gone from this server.'), h('a', { class: 'btn', href: '/' }, 'Home')));
    } }, 'Confirm export and delete'));
  }
  buttons.push(h('button', { class: 'btn danger', type: 'button', onclick: async () => {
    if (!confirm('Delete this session and all its data now? This cannot be undone.')) return;
    await call('DELETE', '/admin/session');
    location.assign('/');
  } }, 'Delete session'));
  return h('div', { class: 'panel row' }, buttons);
}

let cache = { participants: [], results: null };

function render() {
  const s = state.session;
  const parts = [
    headerView(s),
    actionsView(s),
    checksView(),
    s.status !== 'draft' && cache.results ? resultsView(s, cache.results) : null,
    participationView(cache.participants),
    linksView(s, state.links, cache.participants),
    itemsView(s),
    settingsView(s),
    h('p', { class: 'small muted' }, `Created ${fmtDate(s.created_at)}. `, h('a', { href: '/connect' }, 'Manage this with your AI agent'), ' using the same admin token.'),
  ];
  app.replaceChildren(...parts.filter(Boolean));
}

async function load() {
  if (!token) return fatal(app, 'This admin link is incomplete.');
  try {
    state = await call('GET', '/admin/session');
    const [p, r] = await Promise.all([call('GET', '/admin/participants'), state.session.status !== 'draft' ? call('GET', '/admin/results') : null]);
    cache = { participants: p.participants, results: r };
    render();
  } catch (e) {
    fatal(app, e.message);
  }
}

load();
setInterval(() => {
  if (document.visibilityState === 'visible' && state?.session.status === 'open' && !document.activeElement?.closest('input, textarea, select')) load();
}, 20000);

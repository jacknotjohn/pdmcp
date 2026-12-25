import { api, h, warningList } from './api.js';
import { riceSetup, knownEditor } from './rice-ui.js';

let cards = [];
const $ = (id) => document.getElementById(id);
const exercise = () => document.querySelector('input[name=exercise]:checked').value;
const rice = riceSetup(null, { onKnownChange: () => renderCards() });
$('rice-setup').append(rice.el);
$('rice-more').append(rice.moreEl);

function showExercise() {
  const isRice = exercise() === 'rice';
  $('rice-setup').classList.toggle('hidden', !isRice);
  $('rice-more').classList.toggle('hidden', !isRice);
  $('target-field').classList.toggle('hidden', isRice);
  renderCards();
}
document.querySelectorAll('input[name=exercise]').forEach((r) => r.addEventListener('change', showExercise));

let lastWarnings = [];
function renderCards(warnings = lastWarnings) {
  lastWarnings = warnings;
  for (const c of cards) if (c._editor) c._known = c._editor.read() || {}; // keep typed values across re-renders
  const withKnown = exercise() === 'rice' && rice.knownWanted();
  $('count').textContent = `(${cards.length})`;
  $('warnings').replaceChildren(...warningList(warnings));
  $('cards').replaceChildren(
    ...cards.map((c, i) => {
      const editor = withKnown ? knownEditor(c._known) : null;
      c._editor = editor;
      return h(
        'li',
        {},
        h(
          'div',
          { class: 'grow' },
          h('input', { type: 'text', value: c.title, maxlength: '80', 'aria-label': `Title of card ${i + 1}`, oninput: (e) => (c.title = e.target.value) }),
          h('input', {
            type: 'text',
            value: c.description || '',
            maxlength: '500',
            placeholder: 'Description (recommended)',
            style: 'margin-top:6px',
            'aria-label': `Description of card ${i + 1}`,
            oninput: (e) => (c.description = e.target.value),
          }),
          editor ? h('div', { style: 'margin-top:6px' }, h('span', { class: 'hint' }, 'Known values (leave blank if not known; never guess)'), editor.el) : null,
        ),
        h('button', { class: 'btn small danger', type: 'button', 'aria-label': `Remove ${c.title}`, onclick: () => {
          cards.splice(i, 1);
          renderCards([]);
        } }, 'Remove'),
      );
    }),
  );
}

$('paste').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('paste-error').textContent = '';
  try {
    const r = await api('POST', '/import', { body: { content: $('content').value } });
    cards = r.items;
    $('detected').textContent = `Read as ${r.format_detected}.`;
    renderCards(r.warnings);
    $('preview').classList.remove('hidden');
    $('title').focus();
  } catch (err) {
    $('paste-error').textContent = err.message;
  }
});

$('settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('create-error').textContent = '';
  const type = exercise();
  const settings = {
    groups: $('groups').value.split(',').map((g) => g.trim()).filter(Boolean),
    results_visibility: $('share').checked ? 'participants_after_close' : 'admin',
  };
  if (type === 'pairwise' && $('target').value) settings.target = Number($('target').value);
  if ($('deadline').value) settings.deadline = new Date($('deadline').value).toISOString();
  if (type === 'rice') settings.rice = rice.read();
  const items = cards
    .filter((c) => c.title.trim())
    .map((c) => {
      const known = type === 'rice' && c._editor ? c._editor.read() : null;
      return { title: c.title, description: c.description, link: c.link, ...(known ? { known } : {}) };
    });
  try {
    const r = await api('POST', '/sessions', { body: { title: $('title').value, exercise_type: type, items, settings } });
    location.assign(`/admin#${r.admin_token}`);
  } catch (err) {
    $('create-error').textContent = err.message;
  }
});

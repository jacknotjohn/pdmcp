import { api, h, warningList } from './api.js';

let cards = [];
const $ = (id) => document.getElementById(id);

function renderCards(warnings) {
  $('count').textContent = `(${cards.length})`;
  $('warnings').replaceChildren(...warningList(warnings));
  $('cards').replaceChildren(
    ...cards.map((c, i) =>
      h(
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
        ),
        h('button', { class: 'btn small danger', type: 'button', 'aria-label': `Remove ${c.title}`, onclick: () => {
          cards.splice(i, 1);
          renderCards([]);
        } }, 'Remove'),
      ),
    ),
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
  const settings = {
    groups: $('groups').value.split(',').map((g) => g.trim()).filter(Boolean),
    results_visibility: $('share').checked ? 'participants_after_close' : 'admin',
  };
  if ($('target').value) settings.target = Number($('target').value);
  if ($('deadline').value) settings.deadline = new Date($('deadline').value).toISOString();
  try {
    const r = await api('POST', '/sessions', {
      body: { title: $('title').value, items: cards.filter((c) => c.title.trim()), settings },
    });
    location.assign(`/admin#${r.admin_token}`);
  } catch (err) {
    $('create-error').textContent = err.message;
  }
});

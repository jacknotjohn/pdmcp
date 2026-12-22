import { api, h, tokenFromHash, fatal } from './api.js';

const app = document.getElementById('app');
const token = tokenFromHash();
const memoryKey = `pp-joined-${token.slice(0, 16)}`;

async function main() {
  if (!token) return fatal(app, 'This link is incomplete. Ask the organizer to send it again.');
  // Already joined from this browser? Go straight back to voting instead of creating a duplicate.
  const remembered = localStorage.getItem(memoryKey);
  if (remembered) {
    location.replace(`/vote#${remembered}`);
    return;
  }
  let info;
  try {
    info = await api('GET', '/join', { token });
  } catch (e) {
    return fatal(app, e.message);
  }
  if (info.status !== 'open') {
    return app.replaceChildren(
      h('div', { class: 'panel big-msg' }, h('h1', {}, info.title), h('p', { class: 'muted' }, info.status === 'draft' ? 'Voting has not started yet. Check back soon.' : 'Voting has ended. Thanks!')),
    );
  }
  const err = h('p', { class: 'error-box', role: 'alert' });
  const name = h('input', { type: 'text', id: 'name', autocomplete: 'name', maxlength: '60', required: true });
  const groupField = info.groups.length
    ? h(
        'fieldset',
        { class: 'field', style: 'border:none;padding:0;margin:14px 0 0' },
        h('legend', { style: 'font-weight:600;margin-bottom:6px' }, 'Which group are you in?'),
        h(
          'div',
          { class: 'row' },
          info.groups.map((g, i) => h('label', { class: 'btn', style: 'font-weight:500' }, h('input', { type: 'radio', name: 'group', value: g, required: i === 0 }), g)),
        ),
      )
    : null;
  const form = h(
    'form',
    {
      class: 'panel',
      onsubmit: async (ev) => {
        ev.preventDefault();
        err.textContent = '';
        const group = form.querySelector('input[name=group]:checked')?.value;
        try {
          const r = await api('POST', '/join', { token, body: { name: name.value, group } });
          localStorage.setItem(memoryKey, r.participant_token);
          location.assign(`/vote#${r.participant_token}`);
        } catch (e) {
          err.textContent = e.message;
        }
      },
    },
    h('div', { class: 'field' }, h('label', { for: 'name' }, 'Your name ', h('span', { class: 'hint' }, '(so the organizer knows who voted)')), name),
    groupField,
    err,
    h('div', { class: 'row', style: 'margin-top:16px' }, h('button', { class: 'btn primary', type: 'submit' }, 'Start comparing')),
  );
  app.replaceChildren(
    h('header', { class: 'topbar' }, h('span', { class: 'brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, '⇅'), 'Product Prioritization')),
    h('h1', {}, info.title),
    h(
      'p',
      { class: 'muted' },
      `You'll see two features at a time and pick the one that matters more. There are ${info.item_count} features; about ${info.target} picks takes a few minutes.`,
    ),
    form,
  );
  name.focus();
}
main();

// Shared browser helpers. Tokens live in the URL fragment (#token), which browsers never send to
// the server, and travel to the API only in the Authorization header.

export const tokenFromHash = () => decodeURIComponent(location.hash.replace(/^#/, '').trim());

export class ApiFailure extends Error {
  constructor(status, error) {
    super(error?.message || `Request failed (${status})`);
    this.status = status;
    this.code = error?.code;
  }
}

export async function api(method, path, { token, body, raw = false } = {}) {
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (raw && res.ok) return res;
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) throw new ApiFailure(res.status, data?.error);
  return data;
}

/** Tiny element builder: h('div', { class: 'x', onclick }, 'text', child) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === undefined || c === null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let toastTimer;
export function toast(message) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
}

export async function copy(text, label = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(label);
  } catch {
    window.prompt('Copy this:', text);
  }
}

export function snippet(text) {
  return h('div', { class: 'snippet' }, h('pre', {}, text), h('button', { class: 'btn small', type: 'button', onclick: () => copy(text) }, 'Copy'));
}

export function warningList(warnings = []) {
  return warnings.map((w) =>
    h(
      'div',
      { class: `notice ${w.severity === 'warning' ? 'warning' : ''}` },
      h('strong', {}, w.message),
      w.suggestion ? h('span', { class: 'small' }, w.suggestion) : null,
    ),
  );
}

export function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Linkify plain text safely (no HTML injection). */
export function linkified(text) {
  const frag = document.createDocumentFragment();
  const parts = String(text || '').split(/(https?:\/\/[^\s<>"]+)/g);
  for (const p of parts) {
    if (/^https?:\/\//.test(p)) frag.append(h('a', { href: p, target: '_blank', rel: 'noopener noreferrer' }, p));
    else if (p) frag.append(document.createTextNode(p));
  }
  return frag;
}

export function fatal(container, message) {
  container.replaceChildren(h('div', { class: 'panel big-msg' }, h('h2', {}, 'Something is not right'), h('p', { class: 'muted' }, message)));
}

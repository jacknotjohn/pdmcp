// Test helpers: an in-process server on an ephemeral port with a throwaway data directory.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';

export async function startServer(overrides = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-test-'));
  const config = loadConfig({
    dataDir,
    publicBaseUrl: null,
    pairingSeed: 42,
    rateLimits: { disabled: true, createPerHour: 30, votePerMinute: 120, generalPerMinute: 600 },
    ...overrides,
  });
  const db = openDatabase(dataDir);
  const { app } = createApp({ db, config });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, url, { token, body } = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, body: json, text, headers: res.headers };
  }

  return {
    base,
    db,
    config,
    call,
    get: (u, o) => call('GET', u, o),
    post: (u, o) => call('POST', u, o),
    patch: (u, o) => call('PATCH', u, o),
    del: (u, o) => call('DELETE', u, o),
    async close() {
      await new Promise((r) => server.close(r));
      db.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export const tokenFromLink = (link) => link.split('#')[1];

/** Create and publish a session with n cards "F1".."Fn"; returns tokens and links. */
export async function openSession(srv, { n = 6, groups = ['Eng', 'Sales'], settings = {} } = {}) {
  const items = Array.from({ length: n }, (_, i) => ({ title: `F${i + 1}`, description: `Feature number ${i + 1}` }));
  const created = await srv.post('/api/v1/sessions', { body: { title: 'Test session', items, settings: { groups, ...settings } } });
  const admin = created.body.admin_token;
  const pub = await srv.post('/api/v1/admin/publish', { token: admin });
  return { admin, open: tokenFromLink(pub.body.links.open), session: pub.body.session };
}

/** A participant votes for the lower-numbered feature (F1 best) until done or `max` answers. */
export async function voteByTrueOrder(srv, token, { max = Infinity, rank = (title) => Number(title.slice(1)) } = {}) {
  let answered = 0;
  while (answered < max) {
    const next = await srv.get('/api/v1/me/next', { token });
    if (!next.body.task) break;
    const { key, a, b } = next.body.task;
    const choice = rank(a.title) < rank(b.title) ? 'a' : 'b';
    const r = await srv.post('/api/v1/me/responses', { token, body: { key, choice } });
    if (r.status !== 201) throw new Error(`vote failed: ${r.text}`);
    answered++;
  }
  return answered;
}

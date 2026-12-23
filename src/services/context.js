// Shared helpers for the service layer: time, row mapping, token derivation, exercise context.
import crypto from 'node:crypto';
import { createRng } from '../lib/random.js';
import { getExercise } from '../exercises/index.js';
import { ApiError } from '../lib/errors.js';

export const nowIso = () => new Date().toISOString();
export const addDays = (iso, days) => new Date(Date.parse(iso) + days * 86_400_000).toISOString();

/**
 * Secondary tokens are derived from the admin token, so the admin can always re-display the open
 * link and personal links while the database stores only hashes. The reverse is impossible:
 * the admin token cannot be derived from any other token.
 */
export function deriveToken(adminToken, purpose) {
  return crypto.createHmac('sha256', adminToken).update(purpose).digest('base64url');
}

export function sessionFromRow(row) {
  if (!row) return null;
  return { ...row, settings: JSON.parse(row.settings), open_link_enabled: !!row.open_link_enabled };
}

export function itemFromRow(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    link: row.link,
    position: row.position,
    created_at: row.created_at,
    removed_at: row.removed_at,
    data: row.data ? JSON.parse(row.data) : {},
  };
}

export function exerciseFor(session) {
  const ex = getExercise(session.exercise_type);
  if (!ex) throw new ApiError('INTERNAL', `Unknown exercise type ${session.exercise_type}.`);
  return ex;
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Everything an exercise needs, loaded fresh from the database. */
export function loadContext(db, config, session, salt = '') {
  const allItems = db
    .prepare('SELECT * FROM items WHERE session_id = ? ORDER BY position, created_at')
    .all(session.id)
    .map(itemFromRow);
  const items = allItems.filter((i) => !i.removed_at);
  const participants = db.prepare('SELECT * FROM participants WHERE session_id = ? ORDER BY created_at').all(session.id);
  const responses = db
    .prepare('SELECT * FROM responses WHERE session_id = ? ORDER BY created_at, id')
    .all(session.id)
    .map((r) => ({ ...r, data: JSON.parse(r.data) }));
  const comments = db.prepare('SELECT * FROM item_comments WHERE session_id = ? ORDER BY created_at, id').all(session.id);
  const seed =
    config.pairingSeed === null || config.pairingSeed === undefined
      ? undefined
      : (config.pairingSeed + responses.length * 7919 + hashString(salt)) >>> 0;
  return { session, allItems, items, participants, responses, comments, rng: createRng(seed) };
}

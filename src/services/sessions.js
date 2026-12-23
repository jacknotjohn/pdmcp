// Sessions, items and participants: creation, editing, validation, publishing, closing, deletion.
import { ApiError, invalid } from '../lib/errors.js';
import { newId, newToken, hashToken } from '../lib/tokens.js';
import { DEFAULT_EXERCISE, getExercise, listExercises } from '../exercises/index.js';
import { LIMITS, RETENTION_DAYS, SOFT, defaultTarget } from '../domain/limits.js';
import { normalizeCards, isHttpUrl } from '../domain/import.js';
import { itemWarnings, sessionWarnings, suggestedQuestions } from '../domain/warnings.js';
import { addDays, deriveToken, exerciseFor, itemFromRow, loadContext, nowIso, sessionFromRow } from './context.js';

const VISIBILITY = ['admin', 'participants_after_close'];

function cleanTitle(title) {
  const t = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (!t) throw invalid('"title" is required.');
  if (t.length > LIMITS.sessionTitleMax) throw invalid(`"title" must be at most ${LIMITS.sessionTitleMax} characters.`);
  return t;
}

const targetFor = (ex, itemCount) => (ex ? ex.defaultSettings(itemCount).target : defaultTarget(itemCount));

/**
 * Validate and merge settings. `itemCount` drives the default target while it is automatic.
 * `ex` (the exercise) supplies the default target and validates its own block, settings[ex.type].
 */
export function normalizeSettings(input = {}, itemCount = 0, existing = null, ex = null) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw invalid('"settings" must be an object.');
  const s = existing
    ? { ...existing }
    : { groups: [], target: targetFor(ex, itemCount), target_auto: true, results_visibility: 'admin', deadline: null };
  // groups_chosen / deadline_chosen: the creator set these on purpose (even to "none"), so the
  // service stops warning and asking about them.
  if (input.groups !== undefined) s.groups_chosen = true;
  if (input.deadline !== undefined) s.deadline_chosen = true;
  if (input.groups !== undefined) {
    if (!Array.isArray(input.groups)) throw invalid('"groups" must be an array of names.');
    const seen = new Set();
    const groups = [];
    for (const g of input.groups) {
      const name = String(g ?? '').replace(/\s+/g, ' ').trim();
      if (!name) continue;
      if (name.length > LIMITS.groupMax) throw invalid(`Group names must be at most ${LIMITS.groupMax} characters ("${name}").`);
      if (seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      groups.push(name);
    }
    if (groups.length > LIMITS.maxGroups) throw invalid(`At most ${LIMITS.maxGroups} groups are allowed.`);
    s.groups = groups;
  }
  if (input.target !== undefined && input.target !== null) {
    const t = Number(input.target);
    if (!Number.isInteger(t) || t < 1 || t > LIMITS.targetMax) throw invalid(`"target" must be a whole number from 1 to ${LIMITS.targetMax}.`);
    s.target = t;
    s.target_auto = false;
  } else if (input.target === null) {
    s.target_auto = true;
  }
  if (s.target_auto) s.target = targetFor(ex, itemCount);
  if (input.results_visibility !== undefined) {
    if (!VISIBILITY.includes(input.results_visibility)) throw invalid(`"results_visibility" must be one of ${VISIBILITY.join(', ')}.`);
    s.results_visibility = input.results_visibility;
  }
  if (input.deadline !== undefined) {
    if (input.deadline === null || input.deadline === '') s.deadline = null;
    else {
      const t = Date.parse(input.deadline);
      if (Number.isNaN(t)) throw invalid('"deadline" must be an ISO 8601 date-time, or null.');
      s.deadline = new Date(t).toISOString();
    }
  }
  if (ex?.normalizeSettings) s[ex.type] = ex.normalizeSettings(input[ex.type], existing?.[ex.type], { groups: s.groups, itemCount });
  return s;
}

/**
 * Cards from API input. With an exercise that keeps per-card data (ex.normalizeItemData), each
 * card's `known` values are validated into `data`; other exercises ignore `known`.
 */
function cardsFromInput(items, ex = null) {
  if (items === undefined || items === null) return { cards: [], notes: [] };
  if (!Array.isArray(items)) throw invalid('"items" must be an array of cards ({ title, description?, link? }).');
  const raw = items.map((it) =>
    typeof it === 'string' ? { title: it } : it && typeof it === 'object' ? { title: it.title, description: it.description, link: it.link } : {},
  );
  const { items: cards, notesByIndex, skipped } = normalizeCards(raw);
  if (skipped) throw invalid(`${skipped} card(s) have no title. Every card needs a title.`);
  if (ex?.normalizeItemData) {
    items.forEach((it, i) => {
      const data = ex.normalizeItemData(it && typeof it === 'object' ? it.known : undefined, {});
      if (Object.keys(data).length) cards[i].data = data;
    });
  }
  return { cards, notes: notesByIndex };
}

export function createSessionService(db, config) {
  const q = {
    byAdmin: db.prepare('SELECT * FROM sessions WHERE admin_token_hash = ?'),
    byOpen: db.prepare('SELECT * FROM sessions WHERE open_token_hash = ?'),
    byId: db.prepare('SELECT * FROM sessions WHERE id = ?'),
    activeItems: db.prepare('SELECT * FROM items WHERE session_id = ? AND removed_at IS NULL ORDER BY position, created_at'),
    countActive: db.prepare('SELECT COUNT(*) n FROM items WHERE session_id = ? AND removed_at IS NULL'),
    maxPos: db.prepare('SELECT COALESCE(MAX(position), -1) p FROM items WHERE session_id = ?'),
    insertItem: db.prepare(
      'INSERT INTO items (id, session_id, title, description, link, position, created_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    countParticipants: db.prepare('SELECT COUNT(*) n FROM participants WHERE session_id = ?'),
    touch: db.prepare('UPDATE sessions SET last_activity_at = ? WHERE id = ?'),
    saveSettings: db.prepare('UPDATE sessions SET settings = ?, last_activity_at = ? WHERE id = ?'),
  };

  const links = (baseUrl, adminToken, session) => ({
    admin: `${baseUrl}/admin#${adminToken}`,
    open: session.open_link_enabled ? `${baseUrl}/join#${deriveToken(adminToken, 'open')}` : null,
  });

  function activeItems(sessionId) {
    return q.activeItems.all(sessionId).map(itemFromRow);
  }

  function refreshAutoTarget(session) {
    if (!session.settings.target_auto) return;
    const n = q.countActive.get(session.id).n;
    const target = targetFor(exerciseFor(session), n);
    if (target !== session.settings.target) {
      session.settings.target = target;
      q.saveSettings.run(JSON.stringify(session.settings), nowIso(), session.id);
    }
  }

  /** Close a session if its deadline passed or it has been idle too long. Returns the fresh session. */
  function applyLifecycle(session) {
    if (session.status !== 'open') return session;
    const now = Date.now();
    let reason = null;
    if (session.settings.deadline && Date.parse(session.settings.deadline) <= now) reason = 'deadline';
    else if (Date.parse(session.last_activity_at) <= now - 30 * 86_400_000) reason = 'idle';
    if (!reason) return session;
    closeRow(session, reason);
    return sessionFromRow(q.byId.get(session.id));
  }

  function closeRow(session, reason) {
    const now = nowIso();
    db.prepare("UPDATE sessions SET status = 'closed', closed_at = ?, close_reason = ?, purge_at = ? WHERE id = ? AND status = 'open'").run(
      now,
      reason,
      addDays(now, RETENTION_DAYS),
      session.id,
    );
  }

  function warningsFor(session) {
    const items = activeItems(session.id);
    const participantCount = q.countParticipants.get(session.id).n;
    const ex = exerciseFor(session);
    const setup = currentSetup(session, items.length);
    const warnings = [
      ...itemWarnings(items.map((i) => ({ ref: i.id, title: i.title, description: i.description }))),
      ...sessionWarnings({
        settings: session.settings,
        itemCount: items.length,
        participantCount,
        status: session.status,
        openLinkEnabled: session.open_link_enabled,
        longSessionTarget: ex.longSessionTarget === undefined ? SOFT.longSessionTarget : ex.longSessionTarget,
      }),
      ...ex.settingsWarnings({ settings: session.settings, items, participantCount }),
    ];
    return { warnings, items, participantCount, setup };
  }

  /** Unanswered setup questions (structured) and the plain-text questions for the agent to relay. */
  function questionsFor(session, warnings, items, participantCount) {
    const ex = exerciseFor(session);
    const setupQuestions = session.status === 'draft' && ex.setupQuestions ? ex.setupQuestions(session, items).filter((x) => !x.answered) : [];
    const suggested = [
      ...setupQuestions.map((x) => `${x.question} Options: ${x.options.map((o) => `${o.label}${o.default ? ' (default)' : ''}`).join('; ')}.`),
      ...(ex.warningQuestions ? ex.warningQuestions(warnings) : []),
      ...suggestedQuestions(warnings, {
        status: session.status,
        hasParticipants: participantCount > 0,
        settings: session.settings,
        // Exercises with their own setup questions keep the agent's list short (FR-203).
        standing: !ex.setupQuestions,
      }),
    ];
    return { setup_questions: setupQuestions, suggested_questions: suggested };
  }

  /** Plain-language statements of what is already decided, for the agent to read back to its PM. */
  function currentSetup(session, itemCount) {
    const st = session.settings;
    const people = db.prepare("SELECT name, group_name FROM participants WHERE session_id = ? AND source = 'personal' ORDER BY created_at").all(session.id);
    const lines = [`Title: "${session.title}"`, `Cards: ${itemCount}`];
    if (st.groups.length) lines.push(`Groups to compare: ${st.groups.join(', ')}`);
    else lines.push(st.groups_chosen ? 'Groups: none (one combined ranking, on purpose)' : 'Groups: not set yet (one combined ranking)');
    const names = people.slice(0, 10).map((p) => (p.group_name ? `${p.name} (${p.group_name})` : p.name));
    const more = people.length > 10 ? ` and ${people.length - 10} more` : '';
    lines.push(people.length ? `Personal links: ${people.length} (${names.join(', ')}${more})` : 'Personal links: none yet');
    lines.push(session.open_link_enabled ? 'Open link: on (anyone with it can join and pick a group)' : 'Open link: off');
    const ex = exerciseFor(session);
    if (ex.describeTarget) lines.push(ex.describeTarget(st));
    else {
      lines.push(
        `Comparisons per person: ${st.target}${st.target_auto ? ' (default, about 1.5x the cards)' : ''}. This is a suggested minimum, not a cap: people may keep going, and extra answers only add evidence.`,
      );
    }
    if (ex.describeSetup) lines.push(...ex.describeSetup(session, activeItems(session.id)));
    if (st.deadline) lines.push(`Deadline: ${st.deadline} (voting closes automatically)`);
    else lines.push(st.deadline_chosen ? 'Deadline: none (you close voting yourself)' : 'Deadline: not set yet (you close voting yourself)');
    lines.push(st.results_visibility === 'admin' ? 'Results: visible to you (the admin) only' : 'Results: shared with participants after voting closes');
    return lines;
  }

  function blockingFor(itemCount) {
    const blocking = [];
    if (itemCount < LIMITS.minItems || itemCount > LIMITS.maxItems) {
      blocking.push({
        code: 'LIMIT_ITEMS',
        message: `A session needs ${LIMITS.minItems}-${LIMITS.maxItems} cards to open; it has ${itemCount}.`,
      });
    }
    return blocking;
  }

  function view(session, baseUrl, adminToken) {
    const { warnings, items, participantCount, setup } = warningsFor(session);
    const removed = db.prepare('SELECT COUNT(*) n FROM items WHERE session_id = ? AND removed_at IS NOT NULL').get(session.id).n;
    const responses = db.prepare('SELECT COUNT(*) n FROM responses WHERE session_id = ?').get(session.id).n;
    const { target_auto, ...settings } = session.settings;
    return {
      session: {
        id: session.id,
        title: session.title,
        exercise_type: session.exercise_type,
        status: session.status,
        settings: { ...settings, groups_chosen: !!settings.groups_chosen, deadline_chosen: !!settings.deadline_chosen, target_is_default: !!target_auto },
        open_link_enabled: session.open_link_enabled,
        created_at: session.created_at,
        published_at: session.published_at,
        closed_at: session.closed_at,
        close_reason: session.close_reason,
        last_activity_at: session.last_activity_at,
        purge_at: session.purge_at,
        counts: { items: items.length, removed_items: removed, participants: participantCount, responses },
        items: items.map(({ id, title, description, link, data }) => ({ id, title, description, link, ...(data?.known ? { known: data.known } : {}) })),
      },
      links: links(baseUrl, adminToken, session),
      current_setup: setup,
      warnings,
      ...questionsFor(session, warnings, items, participantCount),
    };
  }

  function insertCards(sessionId, cards) {
    let pos = q.maxPos.get(sessionId).p;
    const now = nowIso();
    const ids = [];
    for (const c of cards) {
      const id = newId();
      q.insertItem.run(id, sessionId, c.title, c.description || '', c.link || null, ++pos, now, c.data ? JSON.stringify(c.data) : null);
      ids.push(id);
    }
    return ids;
  }

  function requireNotClosed(session) {
    if (session.status === 'closed') throw new ApiError('SESSION_CLOSED', 'This session is closed and can no longer be changed.');
  }

  return {
    applyLifecycle,
    view,
    links,

    findByAdminToken(token) {
      const s = sessionFromRow(q.byAdmin.get(hashToken(token)));
      return s ? applyLifecycle(s) : null;
    },

    findByOpenToken(token) {
      const s = sessionFromRow(q.byOpen.get(hashToken(token)));
      if (!s || !s.open_link_enabled) return null;
      return applyLifecycle(s);
    },

    getById(id) {
      const s = sessionFromRow(q.byId.get(id));
      return s ? applyLifecycle(s) : null;
    },

    create(body, baseUrl) {
      if (!body || typeof body !== 'object') throw invalid('Send a JSON object with at least a "title".');
      const title = cleanTitle(body.title);
      const type = body.exercise_type || DEFAULT_EXERCISE;
      const ex = getExercise(type);
      if (!ex) throw invalid(`Unknown "exercise_type" "${type}". Available: ${listExercises().map((e) => e.type).join(', ')}.`);
      const { cards, notes } = cardsFromInput(body.items, ex);
      if (body.copy_cards_from !== undefined && body.copy_cards_from !== null) {
        // Research R8: the source's admin token proves the caller may read its cards.
        const source = sessionFromRow(q.byAdmin.get(hashToken(String(body.copy_cards_from))));
        if (!source) throw invalid('"copy_cards_from" must be the admin token of an existing session.');
        for (const it of activeItems(source.id)) cards.push({ title: it.title, description: it.description, link: it.link });
      }
      if (cards.length > LIMITS.maxItems) {
        throw new ApiError('LIMIT_ITEMS', `A session can have at most ${LIMITS.maxItems} cards; you sent ${cards.length}. Trim the list.`);
      }
      const settings = normalizeSettings(body.settings || {}, cards.length, null, ex);
      const adminToken = newToken();
      const id = newId();
      const now = nowIso();
      db.transaction(() => {
        db.prepare(
          `INSERT INTO sessions (id, exercise_type, title, status, settings, admin_token_hash, open_token_hash, open_link_enabled,
             created_at, last_activity_at) VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          type,
          title,
          JSON.stringify(settings),
          hashToken(adminToken),
          hashToken(deriveToken(adminToken, 'open')),
          body.open_link_enabled === false ? 0 : 1,
          now,
          now,
        );
        insertCards(id, cards);
      })();
      const session = sessionFromRow(q.byId.get(id));
      const v = view(session, baseUrl, adminToken);
      // Surface normalization notes (truncation, dropped links) against the stored item ids.
      const ids = v.session.items.map((i) => i.id);
      const noteWarnings = itemWarnings(
        v.session.items.map((i, k) => ({ ref: ids[k], title: i.title, description: i.description })),
        notes,
      ).filter((w) => ['TITLE_TRUNCATED', 'DESCRIPTION_TRUNCATED', 'INVALID_LINK_DROPPED'].includes(w.code));
      return { ...v, admin_token: adminToken, warnings: [...noteWarnings, ...v.warnings] };
    },

    update(session, body, baseUrl, adminToken) {
      requireNotClosed(session);
      if (!body || typeof body !== 'object') throw invalid('Send a JSON object.');
      const n = q.countActive.get(session.id).n;
      const sets = [];
      const args = [];
      if (body.title !== undefined) {
        sets.push('title = ?');
        args.push(cleanTitle(body.title));
      }
      if (body.settings !== undefined) {
        sets.push('settings = ?');
        args.push(JSON.stringify(normalizeSettings(body.settings, n, session.settings, exerciseFor(session))));
      }
      if (body.open_link_enabled !== undefined) {
        sets.push('open_link_enabled = ?');
        args.push(body.open_link_enabled ? 1 : 0);
      }
      if (sets.length) {
        sets.push('last_activity_at = ?');
        args.push(nowIso(), session.id);
        db.prepare(`UPDATE sessions SET ${sets.join(', ')} WHERE id = ?`).run(...args);
      }
      return view(sessionFromRow(q.byId.get(session.id)), baseUrl, adminToken);
    },

    validate(session) {
      const { warnings, items, participantCount, setup } = warningsFor(session);
      const blocking = session.status === 'draft' ? blockingFor(items.length) : [];
      return {
        status: session.status,
        ready: session.status === 'draft' ? blocking.length === 0 : session.status === 'open',
        blocking,
        current_setup: setup,
        warnings,
        ...questionsFor(session, warnings, items, participantCount),
      };
    },

    addItems(session, body) {
      requireNotClosed(session);
      const { cards, notes } = cardsFromInput(body?.items, exerciseFor(session));
      if (!cards.length) throw invalid('"items" must contain at least one card.');
      const n = q.countActive.get(session.id).n;
      if (n + cards.length > LIMITS.maxItems) {
        throw new ApiError('LIMIT_ITEMS', `This would make ${n + cards.length} cards; the limit is ${LIMITS.maxItems}. Remove some first.`);
      }
      const ids = db.transaction(() => insertCards(session.id, cards))();
      q.touch.run(nowIso(), session.id);
      refreshAutoTarget(session);
      const added = ids.map((id, k) => {
        const { data, ...card } = cards[k];
        return { id, ...card, ...(data?.known ? { known: data.known } : {}) };
      });
      const all = activeItems(session.id);
      const warnings = itemWarnings(all.map((i) => ({ ref: i.id, title: i.title, description: i.description })));
      const noteWarnings = itemWarnings(added.map((a) => ({ ref: a.id, title: a.title, description: a.description })), notes).filter((w) =>
        ['TITLE_TRUNCATED', 'DESCRIPTION_TRUNCATED', 'INVALID_LINK_DROPPED'].includes(w.code),
      );
      return { added, warnings: [...noteWarnings, ...warnings] };
    },

    updateItem(session, itemId, body) {
      requireNotClosed(session);
      const row = db.prepare('SELECT * FROM items WHERE id = ? AND session_id = ? AND removed_at IS NULL').get(itemId, session.id);
      if (!row) throw new ApiError('NOT_FOUND', 'No current card with that id in this session.');
      const merged = {
        title: body?.title !== undefined ? body.title : row.title,
        description: body?.description !== undefined ? body.description : row.description,
        link: body?.link !== undefined ? body.link : row.link,
      };
      if (merged.link && !isHttpUrl(merged.link)) throw invalid('"link" must be an http(s) URL.');
      const { cards, notes } = cardsFromInput([merged]);
      const c = cards[0];
      const ex = exerciseFor(session);
      const existing = row.data ? JSON.parse(row.data) : {};
      const data = ex.normalizeItemData ? ex.normalizeItemData(body?.known, existing) : existing;
      db.prepare('UPDATE items SET title = ?, description = ?, link = ?, data = ? WHERE id = ?').run(
        c.title,
        c.description,
        c.link,
        Object.keys(data).length ? JSON.stringify(data) : null,
        itemId,
      );
      q.touch.run(nowIso(), session.id);
      const warnings = itemWarnings([{ ref: itemId, title: c.title, description: c.description }], notes).filter(
        (w) => w.code !== 'FEW_ITEMS',
      );
      return { item: { id: itemId, ...c, ...(data.known ? { known: data.known } : {}) }, warnings };
    },

    removeItem(session, itemId) {
      requireNotClosed(session);
      const row = db.prepare('SELECT * FROM items WHERE id = ? AND session_id = ? AND removed_at IS NULL').get(itemId, session.id);
      if (!row) throw new ApiError('NOT_FOUND', 'No current card with that id in this session.');
      const n = q.countActive.get(session.id).n;
      if (session.status === 'open' && n - 1 < LIMITS.minItems) {
        throw new ApiError('LIMIT_ITEMS', `An open session needs at least ${LIMITS.minItems} cards; add another before removing this one.`);
      }
      if (session.status === 'draft') db.prepare('DELETE FROM items WHERE id = ?').run(itemId);
      else db.prepare('UPDATE items SET removed_at = ? WHERE id = ?').run(nowIso(), itemId);
      q.touch.run(nowIso(), session.id);
      refreshAutoTarget(session);
      return { removed: itemId, note: session.status === 'open' ? 'Comparisons involving this card no longer count toward results.' : undefined };
    },

    publish(session, baseUrl, adminToken) {
      if (session.status === 'open') return { ...view(session, baseUrl, adminToken), note: 'Session was already open.' };
      requireNotClosed(session);
      const n = q.countActive.get(session.id).n;
      const blocking = blockingFor(n);
      if (blocking.length) throw new ApiError('LIMIT_ITEMS', blocking[0].message);
      const now = nowIso();
      db.prepare("UPDATE sessions SET status = 'open', published_at = ?, last_activity_at = ? WHERE id = ?").run(now, now, session.id);
      return view(sessionFromRow(q.byId.get(session.id)), baseUrl, adminToken);
    },

    addParticipants(session, body, baseUrl, adminToken) {
      requireNotClosed(session);
      const list = body?.participants;
      if (!Array.isArray(list) || !list.length) throw invalid('"participants" must be a non-empty array of { name, group? }.');
      const existing = q.countParticipants.get(session.id).n;
      if (existing + list.length > LIMITS.maxParticipants) {
        throw new ApiError(
          'LIMIT_PARTICIPANTS',
          `A session can have at most ${LIMITS.maxParticipants} participants; this would make ${existing + list.length}.`,
        );
      }
      const groups = session.settings.groups;
      const rows = list.map((p, i) => {
        const name = String((typeof p === 'string' ? p : p?.name) ?? '').replace(/\s+/g, ' ').trim();
        if (!name || name.length > LIMITS.nameMax) throw invalid(`participants[${i}].name must be 1-${LIMITS.nameMax} characters.`);
        let group = typeof p === 'object' && p?.group ? String(p.group).trim() : null;
        if (group) {
          const match = groups.find((g) => g.toLowerCase() === group.toLowerCase());
          if (!match) throw invalid(`participants[${i}].group "${group}" is not one of this session's groups (${groups.join(', ') || 'none set'}).`);
          group = match;
        }
        return { id: newId(), name, group };
      });
      const now = nowIso();
      const ins = db.prepare(
        "INSERT INTO participants (id, session_id, name, group_name, token_hash, source, created_at) VALUES (?, ?, ?, ?, ?, 'personal', ?)",
      );
      db.transaction(() => {
        for (const r of rows) ins.run(r.id, session.id, r.name, r.group, hashToken(deriveToken(adminToken, `participant:${r.id}`)), now);
      })();
      q.touch.run(now, session.id);
      return {
        participants: rows.map((r) => ({
          id: r.id,
          name: r.name,
          group: r.group,
          link: `${baseUrl}/vote#${deriveToken(adminToken, `participant:${r.id}`)}`,
        })),
        note: session.status === 'draft' ? 'Links will work once the session is published.' : undefined,
      };
    },

    participation(session, baseUrl, adminToken) {
      const ctx = loadContext(db, config, session);
      const ex = exerciseFor(session);
      return ctx.participants.map((p) => {
        const prog = ex.progress(ctx, p);
        return {
          id: p.id,
          name: p.name,
          group: p.group_name,
          source: p.source,
          answered: prog.answered,
          target: prog.target,
          reached_target: prog.reached_target,
          last_seen_at: p.last_seen_at,
          link: p.source === 'personal' ? `${baseUrl}/vote#${deriveToken(adminToken, `participant:${p.id}`)}` : null,
        };
      });
    },

    close(session, reason = 'manual') {
      if (session.status === 'draft') throw new ApiError('SESSION_NOT_OPEN', 'This session was never published. Delete it instead, or publish it first.');
      if (session.status === 'open') closeRow(session, reason);
      return sessionFromRow(q.byId.get(session.id));
    },

    delete(session) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
      return { deleted: true };
    },

    touch(session) {
      q.touch.run(nowIso(), session.id);
    },
  };
}

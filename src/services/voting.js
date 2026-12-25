// Stakeholder side: join via the open link, get the next task, answer it, comment on cards.
import { ApiError, invalid } from '../lib/errors.js';
import { newId, newToken, hashToken } from '../lib/tokens.js';
import { LIMITS } from '../domain/limits.js';
import { exerciseFor, loadContext, nowIso } from './context.js';

export function createVotingService(db, config, sessions) {
  function requireOpen(session) {
    if (session.status === 'draft') throw new ApiError('SESSION_NOT_OPEN', 'Voting has not started yet. Check back once the organizer opens it.');
    if (session.status === 'closed') throw new ApiError('SESSION_CLOSED', 'Voting has ended for this session.');
  }

  function seen(participant) {
    db.prepare('UPDATE participants SET last_seen_at = ? WHERE id = ?').run(nowIso(), participant.id);
  }

  function sessionOf(participant) {
    const s = sessions.getById(participant.session_id);
    if (!s) throw new ApiError('UNAUTHORIZED', 'This link is not valid.');
    return s;
  }

  return {
    findParticipant(token) {
      return db.prepare('SELECT * FROM participants WHERE token_hash = ?').get(hashToken(token)) || null;
    },

    joinInfo(session) {
      const n = db.prepare('SELECT COUNT(*) n FROM items WHERE session_id = ? AND removed_at IS NULL').get(session.id).n;
      return { title: session.title, status: session.status, groups: session.settings.groups, item_count: n, target: session.settings.target };
    },

    join(session, body, baseUrl) {
      requireOpen(session);
      const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim();
      if (!name || name.length > LIMITS.nameMax) throw invalid(`"name" must be 1-${LIMITS.nameMax} characters.`);
      const groups = session.settings.groups;
      let group = body?.group ? String(body.group).trim() : null;
      if (groups.length) {
        const match = groups.find((g) => g.toLowerCase() === (group || '').toLowerCase());
        if (!match) throw invalid(`Pick one of the groups: ${groups.join(', ')}.`);
        group = match;
      } else group = null;
      const count = db.prepare('SELECT COUNT(*) n FROM participants WHERE session_id = ?').get(session.id).n;
      if (count >= LIMITS.maxParticipants) throw new ApiError('LIMIT_PARTICIPANTS', 'This session is full.');
      const token = newToken();
      const id = newId();
      const now = nowIso();
      db.prepare(
        "INSERT INTO participants (id, session_id, name, group_name, token_hash, source, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?)",
      ).run(id, session.id, name, group, hashToken(token), now, now);
      sessions.touch(session);
      return { participant_token: token, participant: { id, name, group }, links: { vote: `${baseUrl}/vote#${token}` } };
    },

    me(participant) {
      const session = sessionOf(participant);
      seen(participant);
      const ctx = loadContext(db, config, session, participant.id);
      const ex = exerciseFor(session);
      return {
        name: participant.name,
        group: participant.group_name,
        session: {
          title: session.title,
          status: session.status,
          exercise_type: session.exercise_type,
          revisable: !!ex.revisable,
          progress_label: ex.progressLabel || 'comparisons',
          results_available: session.status === 'closed' && session.settings.results_visibility === 'participants_after_close',
        },
        progress: ex.progress(ctx, participant),
      };
    },

    next(participant) {
      const session = sessionOf(participant);
      requireOpen(session);
      seen(participant);
      const ctx = loadContext(db, config, session, participant.id);
      const ex = exerciseFor(session);
      const task = ex.nextTask(ctx, participant);
      return { task, progress: ex.progress(ctx, participant), finished_all: task === null };
    },

    /** A specific task with the participant's current answer, for revising (revisable exercises). */
    task(participant, key) {
      const session = sessionOf(participant);
      requireOpen(session);
      seen(participant);
      const ctx = loadContext(db, config, session, participant.id);
      const ex = exerciseFor(session);
      const task = ex.getTask ? ex.getTask(ctx, participant, String(key ?? '')) : null;
      if (!task) throw new ApiError('NOT_FOUND', 'No such task for you in this session.');
      return { task, progress: ex.progress(ctx, participant) };
    },

    respond(participant, body) {
      const session = sessionOf(participant);
      requireOpen(session);
      const ctx = loadContext(db, config, session, participant.id);
      const ex = exerciseFor(session);
      const { task_key, data } = ex.parseResponse(ctx, participant, body);
      const now = nowIso();
      // Revisable exercises (research R4) replace an earlier answer to the same task.
      const sql = ex.revisable
        ? `INSERT INTO responses (id, session_id, participant_id, task_key, data, created_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (participant_id, task_key) DO UPDATE SET data = excluded.data`
        : 'INSERT INTO responses (id, session_id, participant_id, task_key, data, created_at) VALUES (?, ?, ?, ?, ?, ?)';
      try {
        db.prepare(sql).run(
          newId(),
          session.id,
          participant.id,
          task_key,
          JSON.stringify(data),
          now,
        );
      } catch (e) {
        if (String(e.code).startsWith('SQLITE_CONSTRAINT')) throw new ApiError('ALREADY_ANSWERED', 'You already answered this one. Ask for the next task.');
        throw e;
      }
      seen(participant);
      sessions.touch(session);
      const fresh = loadContext(db, config, session, participant.id);
      return { recorded: true, progress: ex.progress(fresh, participant) };
    },

    comment(participant, body) {
      const session = sessionOf(participant);
      requireOpen(session);
      const itemId = String(body?.item_id ?? '');
      const item = db.prepare('SELECT id FROM items WHERE id = ? AND session_id = ? AND removed_at IS NULL').get(itemId, session.id);
      if (!item) throw invalid('"item_id" must be a current card in this session.');
      const text = String(body?.text ?? '').trim();
      if (!text || text.length > LIMITS.commentMax) throw invalid(`"text" must be 1-${LIMITS.commentMax} characters.`);
      const id = newId();
      db.prepare('INSERT INTO item_comments (id, session_id, participant_id, item_id, text, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id,
        session.id,
        participant.id,
        itemId,
        text,
        nowIso(),
      );
      sessions.touch(session);
      return { id, item_id: itemId, text };
    },

    sessionOf,
  };
}


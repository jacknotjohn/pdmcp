// Periodic lifecycle pass: close past-deadline and idle sessions, purge expired closed sessions.
import { IDLE_CLOSE_DAYS, RETENTION_DAYS } from '../domain/limits.js';
import { addDays, nowIso } from './context.js';

export function runMaintenance(db, now = new Date()) {
  const nowStr = now.toISOString();
  const idleCutoff = new Date(now.getTime() - IDLE_CLOSE_DAYS * 86_400_000).toISOString();
  const purgeAt = addDays(nowStr, RETENTION_DAYS);
  const result = { closed_deadline: 0, closed_idle: 0, purged: 0 };
  db.transaction(() => {
    const open = db.prepare("SELECT id, settings, last_activity_at FROM sessions WHERE status = 'open'").all();
    const close = db.prepare(
      "UPDATE sessions SET status = 'closed', closed_at = ?, close_reason = ?, purge_at = ? WHERE id = ? AND status = 'open'",
    );
    for (const s of open) {
      const deadline = JSON.parse(s.settings).deadline;
      if (deadline && deadline <= nowStr) {
        close.run(nowStr, 'deadline', purgeAt, s.id);
        result.closed_deadline++;
      } else if (s.last_activity_at <= idleCutoff) {
        close.run(nowStr, 'idle', purgeAt, s.id);
        result.closed_idle++;
      }
    }
    // Abandoned drafts are purged after the same idle window.
    result.purged += db.prepare("DELETE FROM sessions WHERE status = 'draft' AND last_activity_at <= ?").run(idleCutoff).changes;
    result.purged += db.prepare("DELETE FROM sessions WHERE status = 'closed' AND purge_at IS NOT NULL AND purge_at <= ?").run(nowStr).changes;
  })();
  return result;
}

export { nowIso };

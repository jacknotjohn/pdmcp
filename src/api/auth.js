// Bearer-token resolution. Every failure returns the same UNAUTHORIZED message so a caller cannot
// learn whether a session ever existed.
import { unauthorized } from '../lib/errors.js';

export function bearer(req) {
  const h = req.get('authorization') || '';
  const m = h.match(/^Bearer\s+([A-Za-z0-9_-]{20,})\s*$/);
  return m ? m[1] : null;
}

export function makeAuth(services) {
  return {
    admin(req, _res, next) {
      const token = bearer(req);
      const session = token && services.sessions.findByAdminToken(token);
      if (!session) return next(unauthorized());
      req.adminToken = token;
      req.session = session;
      next();
    },
    open(req, _res, next) {
      const token = bearer(req);
      const session = token && services.sessions.findByOpenToken(token);
      if (!session) return next(unauthorized());
      req.session = session;
      next();
    },
    participant(req, _res, next) {
      const token = bearer(req);
      const participant = token && services.voting.findParticipant(token);
      if (!participant) return next(unauthorized());
      req.participant = participant;
      next();
    },
  };
}

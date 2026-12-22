// REST API /api/v1. Contract: specs/001-pairwise-prioritization/contracts/rest-api.md
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { ApiError } from '../lib/errors.js';
import { makeAuth } from './auth.js';

export function baseUrlOf(config, req) {
  return config.publicBaseUrl || `${req.protocol}://${req.get('host')}`;
}

function limiter(config, windowMs, limit) {
  if (config.rateLimits.disabled) return (_req, _res, next) => next();
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(req, res, _next, options) {
      const retry = Math.ceil(options.windowMs / 1000);
      res
        .status(429)
        .json(new ApiError('RATE_LIMITED', `Too many requests. Try again in about ${retry} seconds.`, { retry_after_seconds: retry }).toJSON());
    },
  });
}

/** The route table, also used by the OpenAPI coverage test. */
export const ROUTES = [
  ['get', '/template'],
  ['post', '/import'],
  ['post', '/sessions'],
  ['get', '/site'],
  ['get', '/admin/session'],
  ['patch', '/admin/session'],
  ['delete', '/admin/session'],
  ['post', '/admin/validate'],
  ['post', '/admin/items'],
  ['patch', '/admin/items/{itemId}'],
  ['delete', '/admin/items/{itemId}'],
  ['post', '/admin/publish'],
  ['post', '/admin/participants'],
  ['get', '/admin/participants'],
  ['post', '/admin/close'],
  ['get', '/admin/results'],
  ['get', '/admin/export'],
  ['post', '/admin/export/confirm'],
  ['get', '/join'],
  ['post', '/join'],
  ['get', '/me'],
  ['get', '/me/next'],
  ['post', '/me/responses'],
  ['post', '/me/comments'],
  ['get', '/me/results'],
];

export function apiRouter(services, config) {
  const r = express.Router();
  const auth = makeAuth(services);
  const createLimit = limiter(config, 60 * 60 * 1000, config.rateLimits.createPerHour);
  const voteLimit = limiter(config, 60 * 1000, config.rateLimits.votePerMinute);
  r.use(limiter(config, 60 * 1000, config.rateLimits.generalPerMinute));
  const base = (req) => baseUrlOf(config, req);

  // Public
  r.get('/template', (_req, res) => res.json(services.template()));
  r.post('/import', (req, res) => res.json(services.importPreview(req.body)));
  r.post('/sessions', createLimit, (req, res) => res.status(201).json(services.sessions.create(req.body, base(req))));
  r.get('/site', (req, res) =>
    res.json({ repo_url: config.repoUrl, mcp_url: `${base(req)}/mcp`, api_base: `${base(req)}/api/v1`, openapi_url: `${base(req)}/openapi.json` }),
  );

  // Admin
  r.get('/admin/session', auth.admin, (req, res) => res.json(services.sessions.view(req.session, base(req), req.adminToken)));
  r.patch('/admin/session', auth.admin, (req, res) => res.json(services.sessions.update(req.session, req.body, base(req), req.adminToken)));
  r.delete('/admin/session', auth.admin, (req, res) => res.json(services.sessions.delete(req.session)));
  r.post('/admin/validate', auth.admin, (req, res) => res.json(services.sessions.validate(req.session)));
  r.post('/admin/items', auth.admin, (req, res) => res.status(201).json(services.sessions.addItems(req.session, req.body)));
  r.patch('/admin/items/:itemId', auth.admin, (req, res) => res.json(services.sessions.updateItem(req.session, req.params.itemId, req.body)));
  r.delete('/admin/items/:itemId', auth.admin, (req, res) => res.json(services.sessions.removeItem(req.session, req.params.itemId)));
  r.post('/admin/publish', auth.admin, (req, res) => res.json(services.sessions.publish(req.session, base(req), req.adminToken)));
  r.post('/admin/participants', auth.admin, (req, res) =>
    res.status(201).json(services.sessions.addParticipants(req.session, req.body, base(req), req.adminToken)),
  );
  r.get('/admin/participants', auth.admin, (req, res) =>
    res.json({ status: req.session.status, participants: services.sessions.participation(req.session, base(req), req.adminToken) }),
  );
  r.post('/admin/close', auth.admin, (req, res) => {
    const s = services.sessions.close(req.session);
    res.json({ status: s.status, closed_at: s.closed_at, purge_at: s.purge_at, results: services.results.results(s) });
  });
  r.get('/admin/results', auth.admin, (req, res) => res.json(services.results.results(req.session)));
  r.get('/admin/export', auth.admin, (req, res) => {
    const format = req.query.format || 'json';
    if (!['json', 'markdown', 'csv'].includes(format)) throw new ApiError('INVALID_INPUT', '"format" must be json, markdown or csv.');
    const out = services.results.export(req.session, format);
    const ext = { json: 'json', markdown: 'md', csv: 'csv' }[format];
    res.set('Content-Disposition', `attachment; filename="prioritization-${req.session.id}.${ext}"`);
    res.type(out.contentType);
    res.send(format === 'json' ? JSON.stringify(out.body, null, 2) : out.body);
  });
  r.post('/admin/export/confirm', auth.admin, (req, res) => res.json(services.sessions.delete(req.session)));

  // Open link
  r.get('/join', auth.open, (req, res) => res.json(services.voting.joinInfo(req.session)));
  r.post('/join', createLimit, auth.open, (req, res) => res.status(201).json(services.voting.join(req.session, req.body, base(req))));

  // Participant
  r.get('/me', auth.participant, (req, res) => res.json(services.voting.me(req.participant)));
  r.get('/me/next', auth.participant, (req, res) => res.json(services.voting.next(req.participant)));
  r.post('/me/responses', voteLimit, auth.participant, (req, res) => res.status(201).json(services.voting.respond(req.participant, req.body)));
  r.post('/me/comments', voteLimit, auth.participant, (req, res) => res.status(201).json(services.voting.comment(req.participant, req.body)));
  r.get('/me/results', auth.participant, (req, res) =>
    res.json(services.results.participantResults(services.voting.sessionOf(req.participant))),
  );

  r.use((_req, _res, next) => next(new ApiError('NOT_FOUND', 'No such API endpoint. See /openapi.json.')));
  return r;
}

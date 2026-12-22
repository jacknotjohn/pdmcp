// Express app factory. Used by src/server.js and by the tests.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { apiRouter } from './api/routes.js';
import { openApiDocument } from './api/openapi.js';
import { mountMcp } from './mcp/server.js';
import { createServices } from './services/index.js';
import { ApiError } from './lib/errors.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, '..', 'public');

const PAGES = { '/': 'index.html', '/connect': 'connect.html', '/create': 'create.html', '/admin': 'admin.html', '/join': 'join.html', '/vote': 'vote.html' };

export function createApp({ db, config }) {
  const services = createServices(db, config);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.get('/openapi.json', (req, res) => res.json(openApiDocument(config.publicBaseUrl || `${req.protocol}://${req.get('host')}`)));

  app.use('/api/v1', express.json({ limit: '512kb' }), apiRouter(services, config));
  mountMcp(app, services, config);

  for (const [route, file] of Object.entries(PAGES)) app.get(route, (_req, res) => res.sendFile(path.join(publicDir, file)));
  app.use(express.static(publicDir, { index: false, extensions: false }));

  // Errors: JSON for API callers. Never log request headers or URLs with tokens.
  app.use((err, _req, res, _next) => {
    if (err instanceof ApiError) return res.status(err.status).json(err.toJSON());
    if (err?.type === 'entity.parse.failed') return res.status(400).json(new ApiError('INVALID_INPUT', 'Request body is not valid JSON.').toJSON());
    if (err?.type === 'entity.too.large') return res.status(413).json(new ApiError('INVALID_INPUT', 'Request body is too large.').toJSON());
    console.error('Unhandled error:', err?.stack || err);
    res.status(500).json(new ApiError('INTERNAL', 'Something went wrong on our side.').toJSON());
  });

  return { app, services };
}

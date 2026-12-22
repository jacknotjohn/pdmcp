# Quickstart & validation

## Run locally

```bash
npm install
npm start                      # http://localhost:3000 (DATA_DIR defaults to ./data)
curl localhost:3000/health     # {"ok":true}
```

## Validate

```bash
npm test                       # unit + contract + integration (node --test)
npm run e2e                    # Playwright: MCP agent loop + 3 voters, ranking recovery
```

Expected: all green. The e2e test prints the recovered ranking and the warnings received.

## Manual API walk-through

1. `GET /api/v1/template` returns a schema, an example and guidance.
2. `POST /api/v1/import` with a bulleted list that contains a duplicate returns a
   `DUPLICATE_LIKELY` warning.
3. `POST /api/v1/sessions` returns an `admin_token` and an admin link (status `draft`).
4. `POST /api/v1/admin/publish` (Bearer admin) returns an open link.
5. Open the open link and vote with ←/→/S.
6. `GET /api/v1/admin/results` returns a ranking with rating and CI.
7. `GET /api/v1/admin/export?format=markdown`, then `POST /api/v1/admin/export/confirm`. The links
   now say "not valid".

## Connect an agent (MCP)

Claude Code: `claude mcp add --transport http prioritization http://localhost:3000/mcp`. Then ask
it: "Set up a prioritization session for these features: …". See `/connect` for other clients.

## Live-agent smoke test (manual, not CI)

Give a Claude session connected to `/mcp` the sample PRD in `tests/fixtures/sample-prd.md` and the
prompt in `/connect`. Pass when it asks at least one clarifying question and publishes a session
with no duplicate cards. Record the result in `docs/smoke-test-log.md`.

## Self-host

```bash
docker build -t productprioritization .
docker run -p 3000:3000 -v pp-data:/data productprioritization
```

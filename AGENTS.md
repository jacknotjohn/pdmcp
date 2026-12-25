# AGENTS.md

Instructions for AI coding agents (Claude Code, Codex, Cursor and others) working on this
repository, whether you are contributing here or running your own copy.

## What this is

A small web service that lets product managers, and especially their AI agents, run
**collaborative prioritization** with stakeholders. Two exercises so far:

- **Pairwise ranking** (`pairwise`, default): people repeatedly pick the more important of two
  features, and a Bradley-Terry model turns the picks into a ranking (Elo-like ratings with 95%
  bands, overall and per group).
- **RICE scoring** (`rice`): people estimate Reach, Impact, Confidence and Effort per card (only
  the factors assigned to their group); the service scores each card from the factor medians,
  flags cards that need estimates, rest on thin data or are contested, and builds a contested
  report that puts high and low estimators' notes side by side.

Three ways in, one implementation:

- **REST API** at `/api/v1`, described by `GET /openapi.json` (source of truth).
- **MCP server** at `POST /mcp` (Streamable HTTP, stateless): tools mirror the API.
- **Pages** in `public/`: landing, connect-your-agent, manual creator, admin, join, vote.

The governing rules are in `.specify/memory/constitution.md`. Read it before changing behavior.
The short version:

1. **Agent-first.** Everything is in the API; the MCP tools and pages are thin layers over
   `src/services`. The UI never does something the API can't.
2. **No LLM calls in the service.** The calling agent turns messy material into cards and
   summarizes results. The service offers templates, schemas and deterministic parsers.
3. **Warnings, not blockers.** Only hard limits reject (3–60 cards, 100 participants, rate limits).
4. **No accounts.** Capability links: admin, open and personal tokens (256-bit, stored hashed,
   carried in URL fragments or `Authorization: Bearer`, never logged).
5. **The user owns the data.** Export anytime. Closed sessions are purged after 30 days.
6. **Pluggable exercises.** Session → Participants → Items → exercise type.

## Run it

Requires Node.js 22+ (CI and Docker use 24).

```bash
npm install
npm start                       # http://localhost:3000, data in ./data
npm test                        # unit + contract + integration (node --test)
npx playwright install chromium # once
npm run e2e                     # MCP agent loop + browser voters
```

Environment variables (all optional):

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` | `./data` | Where the SQLite file lives (mount a volume here) |
| `PUBLIC_BASE_URL` | request host | Base for generated links, e.g. `https://pp.example.com` |
| `REPO_URL` | this repo | "Do it yourself" link on the landing page |
| `RATE_LIMIT_CREATE_PER_HOUR` | `30` | Session creations and open-link joins per IP |
| `RATE_LIMIT_VOTE_PER_MIN` | `120` | Votes and comments per IP |
| `RATE_LIMIT_GENERAL_PER_MIN` | `600` | All other API calls per IP |
| `RATE_LIMIT_DISABLED` | unset | `1` disables rate limits (tests only) |
| `PAIRING_SEED` | unset | Fixed seed makes pair selection reproducible (tests) |

## Self-host

```bash
docker build -t pdmcp .
docker run -p 3000:3000 -v pdmcp-data:/data pdmcp
```

On Railway:

1. Create a service from your fork, using the Dockerfile builder with health check path `/health`.
2. Attach a volume mounted at `/data`.
3. Set the variable `RAILWAY_RUN_UID=0`. Railway mounts volumes owned by root and the image runs
   as the unprivileged `node` user, so without this the app can't create its database
   (`SQLITE_CANTOPEN`).
4. Set `PUBLIC_BASE_URL` to the service's domain, so generated links use it.

The hosted instance's Railway setup lives in `.railway/railway.ts` (Railway's
infrastructure-as-code format, which replaced `railway.json`). Preview changes with
`railway config plan` and apply them with `railway config apply`; deploys don't apply it
automatically. Never drop the volume from that file: apply treats a missing volume as a delete.
If you're on a fork, `railway config pull` imports your own project into the file instead.

## Layout

```text
src/
  server.js           entry: config, db, app, maintenance timer
  app.js              express app factory (tests use it directly)
  config.js  db.js    env parsing; SQLite + migrations (PRAGMA user_version)
  lib/                tokens, errors (ApiError + codes), seeded rng, csv
  domain/             import parsers, card template, warnings + duplicate detection, limits
  exercises/          registry + one folder per exercise type
    pairwise/         bradleyTerry.js (MM fit), pairing.js (adaptive pairs), index.js, pdf.js
    rice/             scoring.js (medians, quartiles, contested rules), index.js, pdf.js
  services/           sessions, voting, results/exports, maintenance (the real logic)
  api/                routes.js (ROUTES table), auth.js (bearer tokens), openapi.js
  mcp/server.js       MCP tools + server instructions
public/               static pages; js/api.js is the shared fetch/DOM helper
tests/                unit/ contract/ integration/ (node --test), e2e/ (Playwright)
specs/                Spec Kit specs, plans, contracts and tasks per feature
```

## Conventions

- ES modules, no build step, no front-end framework. Keep runtime dependencies to a minimum and
  justify new ones in the feature's plan.
- Errors: throw `ApiError(code, message)` from `src/lib/errors.js`. Messages tell the caller
  what to change. Never include tokens in messages or logs.
- Agent-facing responses include `warnings` (`{code, severity, message, items, suggestion}`),
  `suggested_questions` (plain-language questions an agent can put to its PM, only about what is
  still undecided) and, for sessions, `current_setup` (what is decided, for the agent to read back).
- **When you change the API**, update `ROUTES` in `src/api/routes.js`, `src/api/openapi.js`, the
  MCP tool in `src/mcp/server.js`, and the contract in `specs/<feature>/contracts/`. The contract
  tests fail if routes, OpenAPI and MCP tools drift apart.
- Tests must stay deterministic: use `PAIRING_SEED` / `createRng(seed)`, never `Math.random`
  in assertions.

## Adding an exercise type

`rice` is the worked example of everything below.

1. Create `src/exercises/<type>/index.js` implementing the interface in
   `src/exercises/index.js` (see `specs/001-pairwise-prioritization/contracts/exercise-interface.md`):
   `defaultSettings`, `settingsWarnings`, `nextTask`, `parseResponse`, `progress`, `results`,
   `exportCsv`, `exportMarkdown`, `exportPdf`.
2. Use the optional hooks (`specs/002-rice-scoring/contracts/exercise-interface.md`, listed in
   `src/exercises/index.js`) for anything beyond that: your own settings block
   (`normalizeSettings`, stored as `settings.<type>`), per-card data (`normalizeItemData`, stored
   in `items.data`), structured `setupQuestions` and `describeSetup` lines, `revisable` answers
   with `getTask`, `resultWarnings`, and `extraExports`. The services call the hooks when present
   and fall back to defaults otherwise.
3. Store answers through the generic `responses` table: `task_key` is unique per participant
   (for RICE, the item id), and `data` is your JSON payload.
4. Register it in `src/exercises/index.js`. `tests/contract/exercise.contract.test.js` runs
   against every registered type automatically. Make it pass.
5. Give the vote page a screen for your tasks (`public/js/vote.js` loads `vote-rice.js` for
   RICE), and add your settings to the OpenAPI document and the MCP schemas and instructions.
6. Do not branch on exercise type in session, item, participant, voting or results code: add a
   hook instead. Pages may branch, since they render exercise-specific screens.

## Working on this repo with Spec Kit

New features follow `/speckit-specify` → `/speckit-plan` → `/speckit-tasks` →
`/speckit-implement` on a numbered branch (`002-…`). The skills live in `.claude/skills/`.

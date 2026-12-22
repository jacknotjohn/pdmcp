# Implementation Plan: Collaborative Pairwise Feature Prioritization

**Branch**: `001-pairwise-prioritization` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

## Summary

A single Node.js service that exposes a REST/JSON API (source of truth, OpenAPI 3.1), an MCP
server over Streamable HTTP at `/mcp` that calls the same service layer, and plain HTML/JS pages
(landing, connect-your-agent, creator, admin, join, vote). Sessions, items, participants and
responses live in SQLite on a volume. The pairwise exercise is a plug-in implementing a generic
exercise interface: adaptive pair selection, response recording, and a Bradley-Terry ranking
reported on an Elo-like scale with confidence bands. Access is by capability tokens carried in
URL fragments (pages) or `Authorization: Bearer` headers (API/MCP), so tokens never reach logs.

## Technical Context

**Language/Version**: JavaScript (ES modules), Node.js ≥ 22 (container and CI pin Node 24, the version the suite was verified on; the better-sqlite3 prebuilds crash on Node 18)

**Primary Dependencies**: express 5, better-sqlite3, @modelcontextprotocol/sdk, zod (MCP tool
schemas), express-rate-limit, pdfkit (PDF report, added after the first live run: pure JavaScript,
MIT, no native build, draws charts with vector commands, and is the only way to give PMs a
shareable report with charts without a headless browser in the image). Dev: @playwright/test.

**Storage**: SQLite file in `DATA_DIR` (a Railway volume in production; a temp dir in tests)

**Testing**: `node --test` for unit, contract and integration; Playwright for end-to-end; gitleaks
secret scan in CI

**Target Platform**: Linux container (Railway); any Docker host for self-hosting

**Project Type**: web service with static front end

**Performance Goals**: next pair and vote recording each in < 150 ms p95 at the scale limits (60
items, 100 participants, ~4,000 votes)

**Constraints**: no LLM calls, no front-end build step, tokens never logged, ≤ 6 runtime
dependencies

**Scale/Scope**: small-team sessions; one process; tens of concurrent sessions

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | How the design complies | Status |
|---|---|---|
| I. Agent-first | All capabilities in `/api/v1`; MCP tools are thin wrappers over `src/services`; UI pages only call the API; responses carry `warnings` and `suggested_questions` | ✅ |
| II. LLM-free runtime | No model SDKs; import uses deterministic parsers; template endpoint guides the agent | ✅ |
| III. Warnings, not blockers | Validation returns warnings; only `LIMIT_*`, `RATE_LIMITED` and `INVALID_INPUT` errors reject | ✅ |
| IV. Frictionless participation | No accounts; 256-bit random tokens stored as SHA-256 hashes; tokens in URL fragments / headers, never in paths or logs | ✅ |
| V. User owns the data | Export JSON/Markdown/CSV/PDF anytime (or via a 15-minute download link); purge 30 days after close or on confirmed export; idle auto-close; Dockerfile for self-hosting | ✅ |
| VI. Extensible exercises | `src/exercises/<type>/` plugins behind `src/exercises/index.js`; generic `responses` table; shared contract test suite | ✅ |
| VII. Test-proven | Unit (parsers, ranking, pairing), contract (exercise interface, OpenAPI coverage), integration (API), e2e (MCP agent + Playwright voters + ranking recovery); gitleaks in CI | ✅ |
| VIII. Simple, public-ready stack | Express 5, vanilla JS, SQLite, Dockerfile, `railway.json` (since replaced by `.railway/railway.ts`), `/health`; AGENTS.md; no personal data | ✅ |

Post-design re-check: ✅ no violations; Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/001-pairwise-prioritization/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── rest-api.md          # endpoints, auth, error and warning shapes
│   ├── mcp-tools.md         # MCP tool list and descriptions
│   └── exercise-interface.md
└── tasks.md                 # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── server.js                # entry: config, db, app, listen, maintenance timer
├── app.js                   # express app factory (used by tests)
├── config.js                # env parsing (PORT, DATA_DIR, PUBLIC_BASE_URL, limits, seeds)
├── db.js                    # SQLite open + migrations
├── lib/
│   ├── tokens.js            # generate + hash tokens
│   ├── errors.js            # ApiError + codes
│   ├── random.js            # seedable PRNG
│   └── csv.js               # minimal CSV parse/stringify
├── domain/
│   ├── import.js            # format detection + parsers → normalized items + warnings
│   ├── template.js          # card JSON Schema, example, CSV template, guidance
│   ├── warnings.js          # draft validation + duplicate detection + suggested questions
│   └── limits.js
├── exercises/
│   ├── index.js             # registry + interface doc
│   └── pairwise/
│       ├── index.js         # exercise implementation
│       ├── bradleyTerry.js  # MM fit + SEs + Elo scaling
│       └── pairing.js       # adaptive pair selection
├── services/
│   ├── sessions.js          # create/update/publish/close/delete, items, participants
│   ├── voting.js            # join, next task, respond, comment
│   ├── results.js           # results + exports (json/markdown/csv/pdf) + download links
│   └── maintenance.js       # deadline close, idle auto-close, purge
├── api/
│   ├── routes.js            # /api/v1 routes
│   ├── auth.js              # bearer token → session/participant
│   └── openapi.js           # OpenAPI 3.1 document
└── mcp/
    └── server.js            # MCP tools over Streamable HTTP at /mcp
public/
├── index.html  connect.html  create.html  admin.html  join.html  vote.html
├── css/site.css
└── js/api.js  create.js  admin.js  join.js  vote.js  connect.js
tests/
├── unit/  contract/  integration/
└── e2e/                     # Playwright: agent loop + voters
Dockerfile  .railway/railway.ts  .github/workflows/ci.yml  AGENTS.md  CLAUDE.md  README.md  LICENSE
```

**Structure Decision**: a single project: one process serves API, MCP and static pages, matching
the constitution's one-service Railway deployment.

## Complexity Tracking

None.

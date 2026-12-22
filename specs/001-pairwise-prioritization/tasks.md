---
description: "Tasks for 001-pairwise-prioritization"
---

# Tasks: Collaborative Pairwise Feature Prioritization

**Input**: Design documents from `specs/001-pairwise-prioritization/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Required by constitution principle VII and spec SC-003/SC-004, so test tasks are included.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Create `package.json` (type module, engines node ≥ 18, scripts start/test/e2e) and install express, better-sqlite3, @modelcontextprotocol/sdk, zod, express-rate-limit; dev @playwright/test
- [X] T002 [P] Add `.gitignore` (node_modules, data, test-results, playwright-report, .env), `.dockerignore`, `LICENSE` (MIT)
- [X] T003 [P] Create `src/config.js` reading PORT, DATA_DIR, PUBLIC_BASE_URL, REPO_URL, RATE_LIMIT_* and PAIRING_SEED

## Phase 2: Foundational

- [X] T004 Implement `src/db.js`: open SQLite in WAL mode with foreign keys, and migrations for tables sessions, items, participants, responses and item_comments per data-model.md (sessions.*, items.*, participants.*, responses.* with unique (participant_id, task_key), item_comments.*)
- [X] T005 [P] Implement `src/lib/tokens.js` (256-bit base64url tokens, sha256 hash, 12-char ids), `src/lib/random.js` (seedable PRNG), `src/lib/errors.js` (ApiError and codes per contracts/rest-api.md)
- [X] T006 [P] Implement `src/lib/csv.js` (parse with quotes, escaped quotes and CRLF; stringify)
- [X] T007 Implement `src/exercises/index.js` registry and interface per contracts/exercise-interface.md
- [X] T008 Implement `src/app.js` (express factory: JSON body limit, trust proxy, static `public/`, `/health`, error handler that never logs headers) and `src/server.js` (listen and maintenance timer)
- [X] T009 [P] Implement `src/api/auth.js`: resolve the Bearer token to an admin session, an open session or a participant, with one uniform UNAUTHORIZED message
- [X] T010 [P] Unit tests for tokens, csv and random in `tests/unit/lib.test.js`
- [X] T011 Shared test helper `tests/helpers.js`: start the app on an ephemeral port with a temp DATA_DIR, and a JSON fetch helper

## Phase 3: User Story 1 - Agent sets up a session with its PM (P1) 🎯 MVP

**Goal**: template → import → draft → validate → publish → links, via both REST and MCP.
**Independent Test**: `tests/integration/setup.test.js` and the MCP part of the e2e test.

- [X] T012 [P] [US1] Unit tests for import formats and warnings in `tests/unit/import.test.js` (JSON aliases, CSV, Markdown lists and headings, `Title: desc` splits, line fallback, truncation, duplicate detection)
- [X] T013 [P] [US1] Implement `src/domain/template.js` (card JSON Schema per data-model.md items.title, items.description and items.link; example; CSV template; guidance; limits)
- [X] T014 [US1] Implement `src/domain/import.js` (format detection and parsers per research R5; normalization enforcing data-model.md items.title, items.description and items.link)
- [X] T015 [US1] Implement `src/domain/warnings.js` (duplicate detection per R6; MISSING_DESCRIPTION, LONG_SESSION, LOW_COVERAGE, FEW_ITEMS, MANY_ITEMS, NO_GROUPS, NO_PARTICIPANTS, DEADLINE_PAST; suggested questions) and `src/domain/limits.js`
- [X] T016 [US1] Implement `src/services/sessions.js`: create (draft; settings per data-model.md sessions.settings and sessions.title), get, update, validate, add, update and remove items, publish (enforce data-model.md items limit 3–60 and the sessions.status transition), add participants (participants.name, participants.group_name, 100 limit), link building per R10
- [X] T017 [US1] Implement the public and admin routes for setup in `src/api/routes.js` (template, import, sessions, admin session/validate/items/publish/participants) with rate limits per R8
- [X] T018 [US1] Implement `src/mcp/server.js` (tools and instructions per contracts/mcp-tools.md, stateless Streamable HTTP at /mcp) and mount it in `src/app.js`
- [X] T019 [US1] Integration test `tests/integration/setup.test.js`: messy import warnings, a draft that is not votable, a long target warning that doesn't block, the 2- and 61-item rejections, publish links, unauthorized tokens

## Phase 4: User Story 2 - Stakeholder votes on pairs (P1)

**Goal**: join, next pair, answer, comment, progress; adaptive pairing.
**Independent Test**: `tests/integration/voting.test.js`.

- [X] T020 [P] [US2] Implement `src/exercises/pairwise/bradleyTerry.js` (MM fit with anchor prior, SEs and Elo scale per R1)
- [X] T021 [P] [US2] Implement `src/exercises/pairwise/pairing.js` (coverage-first, uncertainty × top weighting, excluding answered pairs, per R2)
- [X] T022 [US2] Implement `src/exercises/pairwise/index.js` (interface methods; responses.data shape and responses.task_key per data-model.md) and register it
- [X] T023 [P] [US2] Unit tests `tests/unit/bradleyTerry.test.js` (known order recovered, finite scores for unanimous wins, circular votes produce near-equal scores, order independence) and `tests/unit/pairing.test.js` (no repeats, coverage first, null when exhausted)
- [X] T024 [US2] Implement `src/services/voting.js`: join (participants.name and participants.group_name per data-model.md), me, next, respond (409 ALREADY_ANSWERED, SESSION_NOT_OPEN, SESSION_CLOSED), comment (item_comments.text per data-model.md), last_activity updates
- [X] T025 [US2] Add join and me routes in `src/api/routes.js` with vote rate limits
- [X] T026 [P] [US2] Build `public/join.html` + `public/js/join.js` (name, group picker, redirect to `/vote#token`)
- [X] T027 [P] [US2] Build `public/vote.html` + `public/js/vote.js` (two cards, expandable descriptions, ←/→/S, comment per card, optional why, progress bar, done screen with keep-going, closed state) and `public/css/site.css` (mobile-first)
- [X] T028 [US2] Integration test `tests/integration/voting.test.js` (open and personal links, groups, no repeated pairs, exhausting all pairs, comments, closed session)
- [X] T029 [P] [US2] Contract test `tests/contract/exercise.contract.test.js` over all registered exercises
- [X] T030 [P] [US2] Simulation test `tests/unit/simulation.test.js` for SC-003 (10 items, 3 voters, default target, 90% agreement, 200 seeded runs, top 3 exact in ≥ 90%)

## Phase 5: User Story 3 - Results and export (P1)

**Goal**: results, exports, close, confirm-and-delete.
**Independent Test**: `tests/integration/results.test.js`.

- [X] T031 [US3] Implement `src/services/results.js` (results per the data-model.md Derived results shape, by_group, comments, reasons; JSON bundle; Markdown and CSV via the exercise) and close in `src/services/sessions.js` (sessions.closed_at, sessions.purge_at and sessions.close_reason per data-model.md)
- [X] T032 [US3] Add the results, export, close, export/confirm, delete and me/results routes in `src/api/routes.js` and the MCP tools in `src/mcp/server.js`
- [X] T033 [US3] Integration test `tests/integration/results.test.js` (known order recovered, by_group, export completeness for SC-005, confirm deletes and links die, participant results visibility)

## Phase 6: User Story 4 - Landing page (P2)

- [X] T034 [P] [US4] Build `public/index.html` (two primary choices + "create by hand" link; the repo link comes from `/api/v1/site`)
- [X] T035 [P] [US4] Build `public/connect.html` + `public/js/connect.js` (MCP URL from origin, snippets for Claude Code, Claude Desktop/claude.ai connector, generic JSON config, starter prompt with copy buttons)
- [X] T036 [US4] Add `GET /api/v1/site` (repo URL, MCP URL) in `src/api/routes.js`

## Phase 7: User Story 5 - Creator UI (P2)

- [X] T037 [P] [US5] Build `public/create.html` + `public/js/create.js` (paste, preview with warnings, title, groups and target, create → `/admin#token`)
- [X] T038 [P] [US5] Build `public/admin.html` + `public/js/admin.js` (draft editing, validate, publish, links with copy, personal links, participation, add and remove items, close, results table with CI, exports, confirm-delete)
- [X] T039 [P] [US5] Shared `public/js/api.js` (fetch wrapper with Bearer token from the fragment; error display)

## Phase 8: User Story 6 - Lifecycle (P3)

- [X] T040 [US6] Implement `src/services/maintenance.js` (deadline close, 30-day idle auto-close, purge after sessions.purge_at per data-model.md) with a lazy check on access
- [X] T041 [US6] Integration test `tests/integration/lifecycle.test.js` (removed items excluded, mid-session add prioritized, past deadline refuses votes, purge deletes, admin delete)

## Phase 9: Polish & cross-cutting

- [X] T042 Implement `src/api/openapi.js` and serve `/openapi.json`; contract test `tests/contract/openapi.test.js` checks that every route is documented
- [X] T043 E2E `tests/e2e/agent-loop.spec.js` + `playwright.config.js`: scripted MCP agent (messy import, warnings asserted, revise, publish, personal and open links), 3 browser voters in 2 groups by a known order, ranking recovered, export complete
- [X] T044 [P] `Dockerfile` (node:22-slim, npm ci --omit=dev, DATA_DIR=/data, healthcheck) and `railway.json` (DOCKERFILE builder, healthcheckPath /health)
- [X] T045 [P] `.github/workflows/ci.yml` (npm ci, npm test, playwright e2e, gitleaks)
- [X] T046 [P] `AGENTS.md` (architecture, run, test, self-host, add an exercise type, conventions), `CLAUDE.md` (points to AGENTS.md), `README.md` (what, why, use via agent, self-host)
- [X] T047 [P] `tests/fixtures/sample-prd.md` and `docs/smoke-test.md` (manual live-agent smoke test procedure and log)
- [X] T048 Run the quickstart validation: npm test, npm run e2e, docker build if available, and a manual browser check with screenshots (done locally except docker build: Docker is not installed here, so the image build and health check run in CI)

## Phase 10: Fixes from the first live-agent run (2026-12-22)

- [X] T049 [P] `current_setup` in session and validate responses; suggested questions only for undecided settings; `groups_chosen` / `deadline_chosen` so `groups: []` and `deadline: null` count as decisions (FR-033, FR-034) in `src/services/sessions.js`, `src/domain/warnings.js`; test in `tests/integration/setup.test.js`
- [X] T050 [P] Exact ties share a rank with `tied: true`; shown as "2=" in the admin page, voting results, Markdown, PDF; `tied` column at the end of the CSV (FR-035) in `src/exercises/pairwise/index.js`; test in `tests/integration/results.test.js`
- [X] T051 [P] Target described as a suggested minimum in `current_setup`, MCP tool and OpenAPI descriptions, exports (FR-036)
- [X] T052 Complete Markdown report: session details, participation, comparisons per card, card descriptions and links (FR-026) in `src/exercises/pairwise/index.js`
- [X] T053 PDF report with charts (ranking bands, group heatmap with biggest disagreements, participation bars) and full text, via pdfkit (FR-026) in `src/exercises/pairwise/pdf.js`; `exportPdf` added to the exercise interface and contract test; admin page button
- [X] T054 Download links: `POST /admin/export/link`, `GET /downloads/{token}` (15 minutes, in memory, dead once the session is deleted); `export_session` returns a link by default, `delivery: "inline"` for the old behavior (FR-026a) in `src/services/results.js`, `src/api/routes.js`, `src/api/openapi.js`, `src/mcp/server.js`; tests in `tests/integration/results.test.js` and the e2e agent loop
- [X] T055 Pairing review: tested uncertainty-aware variants against the current rule in simulation; kept the current rule (research R2b)
- [X] T056 Log the live-agent run in `docs/smoke-test.md`

## Dependencies

Setup → Foundational → US1 → US2 → US3 (US3 needs votes from US2). US4 and US5 depend only on the
US1–US3 APIs, and their page tasks can run in parallel. US6 depends on US3 (close). Polish runs last.

## Parallel examples

- US1: T012 and T013 together.
- US2: T020, T021 and T023 together, then T026 and T027 alongside T024.
- US4/US5: T034, T035, T037, T038 and T039 all in parallel.

## Implementation strategy

MVP = US1 + US2 + US3 (an agent sets up a session, people vote, the agent gets the ranking), then
US4 and US5 for humans, then US6 lifecycle and the polish phase.

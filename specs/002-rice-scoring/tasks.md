# Tasks: Collaborative RICE scoring

**Input**: [spec.md](./spec.md), [plan.md](./plan.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/](./contracts/)

Format: `- [ ] T### [P?] [US?] Description with file path`. Tests are written with or before the
code they prove (constitution VII).

## Phase 1: Foundational (interface v2, blocks every story)

- [X] T201 Migration 2: `items.data` JSON column; `itemFromRow` parses it (data-model.md Item.data) in `src/db.js`, `src/services/context.js`
- [X] T202 Optional exercise hooks wired into services with defaults (contracts/exercise-interface.md): settings hook and item-data hook in `src/services/sessions.js`; `revisable` upsert and `getTask` in `src/services/voting.js`; `resultWarnings` and `extraExports` in `src/services/results.js`; registry docs in `src/exercises/index.js`
- [X] T203 [P] Pairwise unaffected: run the 001 suite after T201–T202

## Phase 2: US3 core — scoring (P1)

- [X] T204 [P] [US3] Unit tests for medians, quartiles, score, needs-estimates, thin, every contested rule, high/low sides and per-group scores in `tests/unit/riceScoring.test.js` (data-model.md RICE result)
- [X] T205 [US3] `src/exercises/rice/scoring.js` (research R1–R3)

## Phase 3: US1 — setup (P1)

- [X] T206 [US1] RICE module: `defaultSettings`, `normalizeSettings` (data-model.md Session.settings `rice.*`), `normalizeItemData` (Item.data `known`), `setupQuestions`, `describeSetup`, `settingsWarnings` (long session, missing Eng group, groups with nothing to score) in `src/exercises/rice/index.js`; register in `src/exercises/index.js`
- [X] T207 [US1] Sessions: `exercise_type` on create, `setup_questions` in view/validate, `known` on items, `copy_cards_from` (research R8) in `src/services/sessions.js`
- [X] T208 [US1] REST and OpenAPI (contracts/rest-api.md) in `src/api/routes.js`, `src/api/openapi.js`; MCP parameters and instructions (contracts/mcp-tools.md) in `src/mcp/server.js`

## Phase 4: US2 — scoring by participants (P1)

- [X] T209 [US2] `nextTask`, `getTask`, `parseResponse` (Response.data), `progress` in `src/exercises/rice/index.js`; `GET /me/task` route
- [X] T210 [US2] RICE card screen: assigned factors only, labels, locked/suggested values, "don't know", note, skip, revise, progress in `public/js/vote.js`, `public/css/site.css`

## Phase 5: US3 — results and exports (P1)

- [X] T211 [US3] `results`, `resultWarnings`, `exportCsv`, `exportMarkdown` in `src/exercises/rice/index.js`
- [X] T212 [US3] PDF report and contested report (Markdown + PDF) in `src/exercises/rice/pdf.js`, `extraExports`
- [X] T213 [US3] Integration tests: full REST flow, revisions, locked/suggested values, needs-estimates, contested report sides, exports and download links in `tests/integration/rice.test.js`

## Phase 6: US4 — by hand in the browser (P2)

- [X] T214 [US4] Creator: exercise picker, three questions, collapsed "More options" in `public/create.html`, `public/js/create.js`
- [X] T215 [US4] Admin: RICE results table (factor medians and spreads, flags), per-group tabs, contested report and PDF buttons in `public/js/admin.js`

## Phase 7: US5 — copy cards (P3)

- [X] T216 [US5] "Start a new session from these cards" on the admin page and `copy_cards_from` tests in `public/js/admin.js`, `tests/integration/rice.test.js`

## Phase 8: Proof and polish

- [X] T217 Contract test runs on both exercise types (`tests/contract/exercise.contract.test.js`)
- [X] T218 E2E: scripted MCP agent + 3 browser voters (SC-205) in `tests/e2e/rice-loop.spec.js`
- [X] T219 [P] Docs: AGENTS.md (exercise hooks), README (RICE), landing copy, backlog (Delphi round, group weighting, side-by-side comparison), 001 contracts cross-links
- [X] T220 Live-agent run with a RICE prompt, logged in `docs/smoke-test.md`

## Dependencies

Phase 1 → Phase 2 → Phases 3–5 (US1 before US2 before US3's results) → Phases 6–7 → Phase 8.

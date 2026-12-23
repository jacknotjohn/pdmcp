# Implementation Plan: Collaborative RICE scoring

**Branch**: `002-rice-scoring` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)

## Summary

Add RICE scoring as a second exercise type behind the 001 exercise interface. Stakeholders
estimate Reach, Impact, Confidence and Effort per card (only the factors their group is
assigned); the service takes the median per factor, computes R × I × C ÷ E, flags cards that need
estimates, have thin data or are contested, and produces a contested report that sets high and
low estimators' notes side by side. Setup is three structured questions with defaults. The
interface grows a few optional hooks so session, voting and results code stays exercise-agnostic.

## Technical Context

**Language/Version**: JavaScript (ES modules), Node.js ≥ 22 (CI and image pin 24), as 001

**Primary Dependencies**: unchanged from 001 (express 5, better-sqlite3, @modelcontextprotocol/sdk,
zod, express-rate-limit, pdfkit). No new dependencies.

**Storage**: SQLite. One migration: `items.data` (JSON, nullable) for per-card exercise data
(RICE known values). RICE answers use the existing `responses` table (`task_key` = item id,
upserted so answers can be revised).

**Testing**: node:test for unit, contract and integration; Playwright end-to-end with a scripted
MCP agent and browser voters, as 001

**Target Platform**: unchanged (Railway container; Docker for self-hosting)

**Project Type**: web service with static front end

**Performance Goals**: results for 60 cards × 100 participants in < 300 ms

**Constraints**: no LLM calls; 001 behavior unchanged (its tests pass untouched except where a
contract is extended); ≤ 6 runtime dependencies (still 6)

**Scale/Scope**: as 001 (3–60 cards, ≤ 100 participants)

## Constitution Check

| Principle | How 002 complies | Status |
|---|---|---|
| I. Agent-first | Every RICE capability is in REST and MCP; setup questions are structured (options + default) for agents; UI adds nothing the API lacks | ✅ |
| II. LLM-free runtime | The contested report only sorts notes by the writer's estimates; the agent summarizes | ✅ |
| III. Warnings not blockers | Long sessions, thin data, contested cards, missing Eng group: warnings and questions only | ✅ |
| IV. Frictionless participation | Same open and personal links, no accounts | ✅ |
| V. User owns the data | JSON/Markdown/CSV/PDF and contested exports, download links, same purge | ✅ |
| VI. Extensible exercises | RICE is a second module behind the interface; new hooks are optional with defaults; shared contract test runs on both | ✅ |
| VII. Test-proven | Deterministic e2e (scripted agent + 3 browser voters), unit tests for scoring and contested rules, live-agent run logged | ✅ |
| VIII. Simple stack | No new dependencies; one additive migration | ✅ |

## Project Structure

### Documentation (this feature)

```text
specs/002-rice-scoring/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/
│   ├── rest-api.md          # additions to the 001 REST contract
│   ├── mcp-tools.md         # additions to the 001 MCP tools
│   └── exercise-interface.md  # interface v2: optional hooks
└── checklists/requirements.md
```

### Source Code (repository root)

```text
src/
  db.js                          # migration 2: items.data
  exercises/
    index.js                     # registry: pairwise + rice; documents optional hooks
    rice/
      index.js                   # exercise module (settings, tasks, answers, results, exports)
      scoring.js                 # medians, quartiles, score, flags, contested rules
      pdf.js                     # RICE report + contested report
  services/
    sessions.js                  # exercise settings hook, item data, setup questions, copy cards
    voting.js                    # upsert for revisable exercises, task by key
    results.js                   # exercise result warnings, extra export formats
  api/routes.js, api/openapi.js  # GET /me/task, exercise_type rice, copy_from, new formats
  mcp/server.js                  # RICE parameters, instructions, formats
public/
  create.html, js/create.js      # exercise picker, three questions, "More options"
  js/vote.js                     # RICE card screen
  js/admin.js                    # RICE results, contested report button
tests/
  unit/riceScoring.test.js
  integration/rice.test.js
  contract/exercise.contract.test.js   # runs on both types
  e2e/rice-loop.spec.js
```

**Structure Decision**: same single-project layout as 001; RICE lives in its own exercise folder.

## Complexity Tracking

No constitution violations.

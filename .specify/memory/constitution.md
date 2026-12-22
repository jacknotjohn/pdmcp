<!--
Sync Impact Report
- Version change: (template) → 1.0.0
- Principles defined: I. Agent-First Interfaces; II. LLM-Free Runtime; III. Warnings, Not Blockers;
  IV. Frictionless Participation; V. The User Owns the Data; VI. Extensible Exercises;
  VII. Test-Proven Behavior (NON-NEGOTIABLE); VIII. Simple, Public-Ready Stack
- Added sections: Product Boundaries & Limits; Development Workflow & Quality Gates
- Removed sections: none
- Deferred TODOs: public product name (internal name "productprioritization" until decided)
-->

# productprioritization Constitution

An open-source (MIT) hosted web service that lets product managers, and above all their AI
agents, run collaborative product-management exercises with stakeholders. The first exercise is
pairwise feature prioritization; collaborative RICE scoring follows.

## Core Principles

### I. Agent-First Interfaces

- Every capability MUST be available through the REST/JSON API, which is the source of truth
  and MUST be described by an OpenAPI document kept in sync with the code.
- A thin MCP server MUST expose the same capabilities by calling the API's service layer; it
  MUST NOT hold logic of its own.
- The human UI MUST NOT offer anything the API cannot do.
- Responses MUST be written for an agent that can go back to its PM: structured `warnings`
  (code, message, affected items) and `suggested_questions` the agent can ask, plus links the
  agent can hand to people.

Rationale: the primary user is a PM's agent; humans are served by the same contract.

### II. LLM-Free Runtime

- The service MUST NOT call any LLM or hold any model API key.
- Turning messy PM material into cards, and summarizing votes and comments, is the calling
  agent's job. The service MUST make that easy with published templates, JSON Schemas,
  examples and lenient, deterministic parsers (JSON, CSV, Markdown lists, plain lines).

Rationale: no per-use cost, no spend caps, predictable and testable behavior. A hosted agent
may come later as a separate, paid feature and requires a constitution amendment.

### III. Warnings, Not Blockers

- Quality concerns (likely duplicates, missing descriptions, long titles, long sessions,
  high per-person targets) MUST produce warnings and MUST NOT reject the request.
- Only hard safety limits (see Product Boundaries & Limits) and malformed input MAY reject,
  and rejections MUST say exactly what to change.

Rationale: the PM decides; the tool advises.

### IV. Frictionless Participation

- Neither creators nor stakeholders need accounts or passwords.
- Access MUST use capability links carrying unguessable tokens of at least 128 bits of
  randomness: an admin link per session, an optional open link, and personal participant links.
- Tokens MUST NOT appear in logs, and admin tokens MUST NOT be derivable from other tokens.

Rationale: setting up a session and voting must take seconds.

### V. The User Owns the Data

- The hosted instance is a temporary workspace, not a system of record.
- Every session MUST be exportable at any time as a complete, self-contained bundle (JSON with
  all items, participants, votes, comments and results; plus Markdown and CSV renderings).
- Closed sessions MUST be purged 30 days after close, or immediately after the creator confirms
  export. Sessions inactive for 30 days MUST auto-close. Creators MUST be able to delete at any time.
- The service MUST be self-hostable with a single documented `docker run`.

Rationale: data belongs in the PM's own system.

### VI. Extensible Exercises

- The domain model MUST be Session → Participants → Items → one pluggable exercise type.
- Exercise types MUST implement a common interface (validation, next task for a participant,
  response recording, results, export) and pass a shared contract test suite.
- Pairwise ranking is the first type; nothing exercise-specific may leak into Session,
  Participant or Item code.

Rationale: RICE and other formats must be additive, not rewrites.

### VII. Test-Proven Behavior (NON-NEGOTIABLE)

- CI MUST run unit, contract and end-to-end tests, plus a secret scan, on every PR and on main.
- The end-to-end gate MUST drive the agent loop through the MCP server (messy import → expected
  warnings → revise → publish), have Playwright stakeholders vote through personal and open
  links across groups, and assert the ranking recovers a known order and the export is complete.
- Ranking math MUST be covered by deterministic tests with seeded data.

Rationale: "agent-friendly" is a claim that must be demonstrated, not asserted.

### VIII. Simple, Public-Ready Stack

- Stack: Node.js + Express 5, vanilla JS/HTML/CSS front end, SQLite on a Railway volume,
  Dockerfile + `railway.json`, `GET /health` returning `{"ok":true}`.
- New runtime dependencies MUST be justified in the plan; no front-end framework or build step.
- The repository is public: it MUST NOT contain secrets, personal paths, or personal setup.
  `AGENTS.md` MUST document architecture, running, testing, self-hosting and adding an exercise
  type for developers' AI agents; `CLAUDE.md` points to it.

Rationale: easy to run, easy to fork, easy for anyone's agent to contribute to.

## Product Boundaries & Limits

- Items per session: 3–60. Participants per session: up to 100. Requests beyond these reject.
- Per-IP rate limits on session creation and on voting, configurable by environment variable.
- Default per-participant target: about 1.5 × item count, with a warning (not a block) above 40.
- Results are visible only via the admin link by default; a session setting may reveal them to
  participants after close.
- All votes weigh equally in V1.

## Development Workflow & Quality Gates

- Features are specified with Spec Kit on numbered branches (`001-…`, `002-…`) and merged via PR.
- A PR MUST pass CI (tests, end-to-end, secret scan) before merge.
- API changes MUST update the OpenAPI document, MCP tool definitions and `AGENTS.md` together.
- Changing repository visibility or deploying publicly requires the owner's explicit go-ahead.

## Governance

This constitution supersedes other practices in this repository. Amendments are made by PR that
edits this file, states the reason, and bumps the version: MAJOR for removing or redefining a
principle, MINOR for adding a principle or materially expanding guidance, PATCH for wording.
Every plan MUST include a Constitution Check against these principles, and any deviation MUST be
recorded with its justification in the plan's Complexity Tracking table.

**Version**: 1.0.0 | **Ratified**: 2026-12-21 | **Last Amended**: 2026-12-21

# REST API contract (`/api/v1`)

The machine-readable version is served at `GET /openapi.json`, from `src/api/openapi.js`. A
contract test checks that every route registered in `src/api/routes.js` appears in the document.

## Conventions

- JSON in, JSON out. Auth: `Authorization: Bearer <token>`. Admin, open and participant tokens are
  distinct.
- Error shape: `{ "error": { "code": "LIMIT_ITEMS", "message": "…what to change…", "details": {} } }`.
  Codes: `INVALID_INPUT` 400, `UNAUTHORIZED` 401 (missing, invalid or deleted token: one message
  that doesn't reveal whether the session existed), `NOT_FOUND` 404, `ALREADY_ANSWERED` 409,
  `SESSION_NOT_OPEN` 409, `SESSION_CLOSED` 409, `LIMIT_ITEMS` 422, `LIMIT_PARTICIPANTS` 422,
  `RATE_LIMITED` 429.
- Warning shape: `{ "code": "DUPLICATE_LIKELY", "severity": "warning"|"info", "message": "…",
  "items": ["<id or preview index>"], "suggestion": "…" }`.
  Codes: `DUPLICATE_LIKELY`, `MISSING_DESCRIPTION`, `TITLE_TRUNCATED`, `DESCRIPTION_TRUNCATED`,
  `INVALID_LINK_DROPPED`, `LONG_SESSION`, `LOW_COVERAGE`, `FEW_ITEMS`, `MANY_ITEMS`, `NO_GROUPS`,
  `NO_PARTICIPANTS`, `IMPORT_FALLBACK_LINES`, `DEADLINE_PAST`.
- Session and validate responses also include `current_setup: string[]`: what is already decided,
  in plain language, for the agent to read back to its PM. Suggested questions only cover what is
  still undecided; `settings.groups: []` and `settings.deadline: null` record "none" as a decision.
- Agent-facing responses include `warnings: []`, `suggested_questions: []` (plain-language
  questions for the PM) and, where relevant, `links: { admin, open, … }` and `purge_at`.

## Public

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | `{ "ok": true }` |
| GET | `/openapi.json` | OpenAPI 3.1 document |
| GET | `/api/v1/site` | `{ repo_url, mcp_url, api_base, openapi_url }` for the landing and connect pages |
| GET | `/api/v1/template` | `{ schema, example, csv_template, guidance, limits }` |
| POST | `/api/v1/import` | body `{ content: string, format?: "auto"\|"json"\|"csv"\|"markdown"\|"lines" }` → `{ format_detected, items: [{title, description, link}], warnings, suggested_questions }`. Saves nothing. |
| POST | `/api/v1/sessions` | body `{ title, exercise_type?: "pairwise", items?: [...], settings?: {...} }` → 201 `{ session, admin_token, links: { admin }, warnings, suggested_questions }`. Status `draft`. Rate-limited. |

## Admin (Bearer admin token)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/admin/session` | session, items, settings, status, links (admin, open), counts, purge_at, warnings |
| PATCH | `/api/v1/admin/session` | `{ title?, settings? }` → session + warnings |
| POST | `/api/v1/admin/validate` | → `{ ready: bool, warnings, suggested_questions, blocking: [errors that would stop publish] }` |
| POST | `/api/v1/admin/items` | `{ items: [...] }` → added items + warnings |
| PATCH | `/api/v1/admin/items/:itemId` | `{ title?, description?, link? }` |
| DELETE | `/api/v1/admin/items/:itemId` | soft-remove |
| POST | `/api/v1/admin/publish` | draft → open; → `{ session, links: { admin, open }, warnings }` |
| POST | `/api/v1/admin/participants` | `{ participants: [{ name, group? }] }` → `[{ id, name, group, link }]` |
| GET | `/api/v1/admin/participants` | participation list |
| POST | `/api/v1/admin/close` | open → closed; sets purge_at |
| GET | `/api/v1/admin/results` | results (see data-model) |
| GET | `/api/v1/admin/export?format=json\|markdown\|csv\|pdf` | bundle / report / CSV / PDF report with charts (`text/markdown`, `text/csv`, `application/pdf`); `Content-Disposition` names the file |
| POST | `/api/v1/admin/export/link` | body `{ format? }` → 201 `{ format, filename, download_url, expires_at, note }`. The link works without a token for 15 minutes |
| GET | `/api/v1/downloads/{token}` | the export the link was made for; 404 once expired or the session is deleted. No `Authorization` header: the path token is the credential |
| POST | `/api/v1/admin/export/confirm` | deletes the session now → `{ deleted: true }` |
| DELETE | `/api/v1/admin/session` | deletes now |

## Open link (Bearer open token)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/join` | `{ title, status, groups, item_count }` |
| POST | `/api/v1/join` | `{ name, group? }` → `{ participant_token, links: { vote } }` |

## Participant (Bearer participant token)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/me` | `{ name, group, session: { title, status }, progress: { answered, target, remaining_possible } }` |
| GET | `/api/v1/me/next` | `{ task: { type: "pair", key, a: Item, b: Item } \| null, progress, finished_all: bool }` |
| POST | `/api/v1/me/responses` | `{ key, choice: "a"\|"b"\|"skip", reason? }` → `{ progress }` |
| POST | `/api/v1/me/comments` | `{ item_id, text }` → 201 |
| GET | `/api/v1/me/results` | results without participant identities, only if closed and `results_visibility = participants_after_close`; otherwise 409 `RESULTS_NOT_AVAILABLE` |

## Pages

`/` landing · `/connect` connect-your-agent · `/create` creator · `/admin#<admin>` ·
`/join#<open>` · `/vote#<participant>`

> Feature 002 (RICE scoring) extends this contract: see [specs/002-rice-scoring/contracts/rest-api.md](../../002-rice-scoring/contracts/rest-api.md).

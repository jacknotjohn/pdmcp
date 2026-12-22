# Data Model

All IDs are short random strings (12 base62 characters), meant only for referencing records
within a session. They grant no access. Tokens are stored only as SHA-256 hashes. Timestamps are
ISO-8601 UTC strings.

## sessions

| Field | Type | Rules |
|---|---|---|
| id | text PK | |
| exercise_type | text | registered type; `pairwise` |
| title | text | 1–120 chars |
| status | text | `draft` → `open` → `closed` |
| settings | JSON | `groups: string[]` (≤ 12, each 1–40 chars, unique), `target: int` (1–1000; default `max(5, round(1.5·items))`), `results_visibility: "admin" \| "participants_after_close"`, `deadline: ISO \| null` |
| admin_token_hash | text unique | |
| open_token_hash | text unique null | set at creation; the open link can be turned off by setting `open_link_enabled=false` |
| open_link_enabled | int bool | default 1 |
| created_at, published_at, closed_at, last_activity_at | text | `last_activity_at` updated on admin writes and votes |
| purge_at | text null | set on close: `closed_at + 30 days` |
| close_reason | text null | `manual`, `deadline`, `idle` |

## items

| Field | Type | Rules |
|---|---|---|
| id | text PK | |
| session_id | FK → sessions, cascade | |
| title | text | 1–80 chars after trim |
| description | text | 0–500 chars |
| link | text null | http(s) URL |
| position | int | import order |
| removed_at | text null | removed items are excluded from pairing and results but kept for export |

Hard limit: 3–60 **active** items at publish time and on every add or remove while open (reject
outside the range with code `LIMIT_ITEMS`). Drafts may temporarily hold fewer than 3.

## participants

| Field | Type | Rules |
|---|---|---|
| id | text PK | |
| session_id | FK cascade | |
| name | text | 1–60 chars |
| group_name | text null | must be one of `settings.groups` if groups exist |
| token_hash | text unique | |
| source | text | `personal` or `open` |
| created_at, last_seen_at | text | |

Hard limit: 100 participants per session (`LIMIT_PARTICIPANTS`).

## responses (generic, exercise-defined payload)

| Field | Type | Rules |
|---|---|---|
| id | text PK | |
| session_id, participant_id | FK cascade | |
| task_key | text | exercise-defined; pairwise = `"<minId>|<maxId>"` |
| data | JSON | pairwise: `{ a, b, choice: "a"\|"b"\|"skip", winner: itemId\|null, reason: string ≤ 1000 }` |
| created_at | text | |

Unique `(participant_id, task_key)`: a duplicate submission returns `409 ALREADY_ANSWERED`.

## item_comments

| Field | Type | Rules |
|---|---|---|
| id | text PK | |
| session_id, participant_id, item_id | FK cascade | |
| text | text | 1–1000 chars |
| created_at | text | |

## State transitions

```
draft --publish (3–60 items)--> open --close(manual|deadline|idle)--> closed --purge_at or confirm export--> deleted
any state --admin delete--> deleted
```

- In `draft`: items, settings and title are freely editable; voting links refuse with
  `SESSION_NOT_OPEN`.
- In `open`: items can be added or removed and settings changed (except `exercise_type`); votes
  are accepted.
- Removing a card from a **draft** deletes it outright (there are no votes to keep). Removing
  from an **open** session sets `removed_at`.
- Drafts with no activity for 30 days are purged by maintenance.
- In `closed`: read-only; results are frozen (computed from stored responses, which no longer
  change); voting refuses with `SESSION_CLOSED`.

## Derived: results (pairwise)

Generic fields come from the service; `exercise` is whatever the exercise type returns.

```
{ session: { id, title, exercise_type, status, settings, …dates, purge_at },
  totals: { items, participants, active_participants, responses, comments },
  participation: [{ participant_id, name, group, source, answered, target, last_seen_at }],
  exercise: {                                   // pairwise
    method, comparisons, skips,
    ranking: [{ rank, item_id, title, rating, ci_low, ci_high, wins, losses, comparisons, skips }],
    by_group: { "<group>": [ ...same shape... ] },
    reasons:  [{ a, b, choice, winner, participant, group, reason, created_at }] },
  comments: [{ item_id, item_title, participant, group, text, created_at }],
  frozen: bool }
```

`ranking` is empty until there is at least one non-skip comparison.

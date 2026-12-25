# Data model: Collaborative RICE scoring

Additive to [001](../001-pairwise-prioritization/data-model.md).

## Session.settings (RICE sessions)

| Field | Type | Default | Notes |
|---|---|---|---|
| `target` | int | number of cards | Cards per person (progress); follows the card count while automatic |
| `rice.assignment` | `"everyone"` \| `"split"` \| object | `"everyone"` | Object form: `{ reach, impact, confidence, effort }`, each a list of group names; empty or missing list = everyone |
| `rice.effort_unit` | `"person-weeks"` \| `"person-months"` | `"person-months"` | |
| `rice.labels` | null \| `{ reach: {high, middle, low}, impact: {...} }` | null (off) | Enabled with partial or empty values: missing labels use defaults |
| `rice.assignment_chosen`, `rice.effort_unit_chosen`, `rice.known_chosen` | bool | false | Setup question answered (R5) |

## Item.data

| Field | Type | Notes |
|---|---|---|
| `known.<factor>` | `{ value: number, mode: "locked" \| "suggested" }` | factor ∈ reach, impact, confidence, effort. Reach/Impact ∈ {3, 2, 1, 0.5, 0.25}; Confidence ∈ {100, 80, 50}; Effort > 0 |

## Response.data (RICE)

`task_key` = item id. One row per participant and card, replaced on revision.

| Field | Type | Notes |
|---|---|---|
| `item_id` | string | |
| `skipped` | bool | Card skipped (counts as answered for progress, no estimates) |
| `estimates` | `{ reach?, impact?, confidence?, effort? }` | Each a value or `null` for "don't know"; only asked factors are kept |
| `note` | string | Optional, ≤ 1000 chars |
| `updated_at` | ISO time | |

## RICE result (per card; overall and per group)

`{ item_id, title, rank, tied, score, flags: { needs_estimates, thin, contested: [factor] },
factors: { <factor>: { value, source: "estimates"|"locked"|"suggested-start", median, q1, q3,
min, max, count, contested } } }`, plus `contested` entries `{ item_id, factor, by_group, high:
[{ participant, group, value, note }], low: [...] }`.

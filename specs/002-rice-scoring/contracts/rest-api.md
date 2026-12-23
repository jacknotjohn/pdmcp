# REST additions for RICE (002)

Additive to [001](../../001-pairwise-prioritization/contracts/rest-api.md).

| Method | Path | Change |
|---|---|---|
| POST | `/api/v1/sessions` | `exercise_type: "pairwise" \| "rice"`; `settings.rice` (see data model); items may carry `known`; `copy_cards_from: <source admin token>` |
| PATCH | `/api/v1/admin/session` | `settings.rice` |
| POST/PATCH | `/api/v1/admin/items[/{id}]` | `known` on a card (`null` clears) |
| GET/POST | `/api/v1/admin/session`, `/admin/validate` | responses add `setup_questions` |
| GET | `/api/v1/admin/results` | adds `warnings`, `suggested_questions`; RICE block in `exercise` |
| GET | `/api/v1/admin/export?format=` | adds `contested_markdown`, `contested_pdf` (RICE) |
| GET | `/api/v1/me/task?key=<item id>` | a specific card with the participant's current answer (RICE) |
| POST | `/api/v1/me/responses` | RICE body: `{ key, skipped?, estimates: { reach?, impact?, confidence?, effort? }, note? }`; a repeat replaces the earlier answer |

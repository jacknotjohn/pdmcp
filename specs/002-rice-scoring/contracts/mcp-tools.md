# MCP additions for RICE (002)

| Tool | Change |
|---|---|
| `create_session` | `exercise_type`, `rice` settings, card `known`, `copy_cards_from` |
| `update_session` | `rice` settings |
| `add_items`, `update_item` | card `known` |
| `get_session`, `validate_session` | return `setup_questions` (structured, unanswered only) |
| `get_results`, `close_session` | return `warnings` and `suggested_questions` (needs estimates, contested) |
| `export_session` | formats `contested_markdown`, `contested_pdf` |

Instructions add a RICE paragraph: ask only the unanswered `setup_questions`, never invent known
values, offer the contested report when cards are contested, and summarize where the high and
low notes differ.

# MCP tools contract (`POST /mcp`, Streamable HTTP, stateless)

Server name `pdmcp`. Every tool returns JSON text content mirroring the REST
response, and errors come back as tool errors carrying the REST error code. Tools that act on a
session take `admin_token`.

Server instructions (sent on initialize):

> You help a product manager run a collaborative prioritization session. Before publishing, ALWAYS
> confirm with your PM: (1) the feature list (show the normalized cards), (2) who should vote and
> which groups to compare, (3) the per-person target if it was warned as long. Relay every
> `suggested_questions` entry you cannot answer from what the PM already gave you. Convert the PM's
> material into cards yourself using `get_card_template`. Never invent features. After closing,
> export the bundle and store it where the PM keeps records, then call `confirm_export_and_delete`.

| Tool | Args | Maps to |
|---|---|---|
| `get_card_template` | – | GET /template |
| `import_features` | `content`, `format?` | POST /import |
| `create_session` | `title`, `items?`, `groups?`, `target?`, `results_visibility?`, `deadline?` | POST /sessions |
| `get_session` | `admin_token` | GET /admin/session |
| `update_session` | `admin_token`, `title?`, `groups?`, `target?`, `results_visibility?`, `deadline?`, `open_link_enabled?` | PATCH /admin/session |
| `validate_session` | `admin_token` | POST /admin/validate |
| `add_items` | `admin_token`, `items` | POST /admin/items |
| `update_item` | `admin_token`, `item_id`, `title?`, `description?`, `link?` | PATCH /admin/items/:id |
| `remove_item` | `admin_token`, `item_id` | DELETE /admin/items/:id |
| `publish_session` | `admin_token` | POST /admin/publish |
| `add_participants` | `admin_token`, `participants: [{name, group?}]` | POST /admin/participants |
| `get_status` | `admin_token` | GET /admin/participants + session status |
| `close_session` | `admin_token` | POST /admin/close |
| `get_results` | `admin_token` | GET /admin/results |
| `export_session` | `admin_token`, `format?` (json default; markdown, csv, pdf), `delivery?` (`link` default: returns a 15-minute `download_url` to save the file from; `inline`: contents in the result, not for pdf) | POST /admin/export/link, or GET /admin/export when inline |
| `confirm_export_and_delete` | `admin_token` | POST /admin/export/confirm |
| `delete_session` | `admin_token` | DELETE /admin/session |

Descriptions of `create_session` and `publish_session` restate the confirm-with-your-PM rule.

> Feature 002 (RICE scoring) extends this contract: see [specs/002-rice-scoring/contracts/mcp-tools.md](../../002-rice-scoring/contracts/mcp-tools.md).

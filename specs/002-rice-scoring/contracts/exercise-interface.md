# Exercise interface v2 (optional hooks)

Everything in [001's contract](../../001-pairwise-prioritization/contracts/exercise-interface.md)
still holds. Exercises may also define these; the services fall back to the default shown.

| Hook | Default | Used by |
|---|---|---|
| `revisable` (bool) | `false` | voting: upsert instead of `ALREADY_ANSWERED` |
| `getTask(ctx, participant, key)` | `null` (404) | `GET /me/task?key=` |
| `normalizeSettings(input, existing, { itemCount })` | none | sessions: validates `settings[<type>]` |
| `normalizeItemData(input, existing)` | none | sessions: validates card `known` values |
| `setupQuestions(session, items)` | `[]` | session/validate responses (`setup_questions`) |
| `describeSetup(session, items)` | `[]` | extra `current_setup` lines |
| `resultWarnings(results)` | `[]` | results: `warnings`, `suggested_questions` |
| `extraExports` (`{ format: { ext, contentType, render(ctx, results) } }`) | `{}` | export, download links |
| `progressLabel` (string) | `"comparisons"` | UI wording |

Session, voting and results code may call these hooks but must never test `exercise_type`.

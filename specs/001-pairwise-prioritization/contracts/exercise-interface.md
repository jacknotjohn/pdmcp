# Exercise interface contract

Each exercise type is a module in `src/exercises/<type>/index.js`, registered in
`src/exercises/index.js`. Session, item and participant code never branches on exercise type.

```js
export default {
  type: 'pairwise',
  label: 'Pairwise ranking',
  defaultSettings(itemCount) -> { target },
  // Extra validation of settings vs items; returns warning objects (never throws for quality).
  settingsWarnings({ settings, items, participantCount }) -> Warning[],
  // Next unit of work for a participant, or null when nothing is left.
  nextTask(ctx, participant) -> Task | null,       // Task = { key, type, ...payload }
  // Validate a submitted answer for a task; returns { task_key, data } or throws ApiError(INVALID_INPUT).
  parseResponse(ctx, participant, body) -> { task_key, data },
  progress(ctx, participant) -> { answered, target, remaining_possible },
  results(ctx) -> object,                          // exercise-specific results block
  exportCsv(ctx, results) -> string,
  exportMarkdown(ctx, results) -> string,
  exportPdf(ctx, results) -> Promise<Buffer>,   // report with charts; see pairwise/pdf.js
}
```

`ctx` = `{ session, items (active), allItems, participants, responses, comments, rng }`, loaded
by the service layer.

Shared contract tests (`tests/contract/exercise.contract.test.js`) run against every registered
type. They check that:

1. `defaultSettings` returns a positive integer target.
2. `nextTask` never returns a task the participant has already answered, and returns null once
   every task is answered.
3. `parseResponse` rejects malformed bodies with `INVALID_INPUT`, and its output round-trips
   through `results`.
4. `results` is deterministic for identical inputs.
5. Exports are non-empty and include every active item.

> Feature 002 (RICE scoring) extends this contract: see [specs/002-rice-scoring/contracts/exercise-interface.md](../../002-rice-scoring/contracts/exercise-interface.md).

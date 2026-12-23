// Exercise registry. Each exercise type implements the interface documented in
// specs/001-pairwise-prioritization/contracts/exercise-interface.md:
//
//   type, label,
//   defaultSettings(itemCount) -> { target }
//   settingsWarnings({ settings, items, participantCount }) -> Warning[]
//   nextTask(ctx, participant) -> Task | null
//   parseResponse(ctx, participant, body) -> { task_key, data }
//   progress(ctx, participant) -> { answered, target, remaining_possible }
//   results(ctx) -> object
//   exportCsv(ctx, results) -> string
//   exportMarkdown(ctx, results) -> string
//   exportPdf(ctx, results) -> Promise<Buffer>
//
// Optional hooks (specs/002-rice-scoring/contracts/exercise-interface.md); services fall back to a
// default when an exercise leaves one out:
//
//   revisable                                  -> answers are replaced, not rejected (default false)
//   getTask(ctx, participant, key)             -> a specific task with the current answer (GET /me/task)
//   normalizeSettings(input, existing, { groups, itemCount }) -> settings[<type>]
//   normalizeItemData(known, existingData)     -> item data (card "known" values)
//   setupQuestions(session, items)             -> [{ id, question, why, options, answered }]
//   describeSetup(session, items)              -> extra current_setup lines
//   describeTarget(settings)                   -> the current_setup line about the per-person target
//   warningQuestions(warnings)                 -> extra suggested questions for this exercise's warnings
//   longSessionTarget                          -> generic length-warning threshold (null = exercise warns itself)
//   resultWarnings(results)                    -> { warnings, suggested_questions } about results
//   extraExports                               -> { format: { ext, contentType, render(ctx, results) } }
//   progressLabel                              -> what one answer is called in the UI (default "comparisons")
//
// Session, item, voting and results code must never branch on exercise type.
import pairwise from './pairwise/index.js';
import rice from './rice/index.js';

const REGISTRY = new Map([
  [pairwise.type, pairwise],
  [rice.type, rice],
]);

export function getExercise(type) {
  return REGISTRY.get(type) || null;
}

export function listExercises() {
  return [...REGISTRY.values()];
}

export const DEFAULT_EXERCISE = 'pairwise';

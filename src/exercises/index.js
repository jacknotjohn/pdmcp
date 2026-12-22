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
//
// Session, item and participant code must never branch on exercise type.
import pairwise from './pairwise/index.js';

const REGISTRY = new Map([[pairwise.type, pairwise]]);

export function getExercise(type) {
  return REGISTRY.get(type) || null;
}

export function listExercises() {
  return [...REGISTRY.values()];
}

export const DEFAULT_EXERCISE = 'pairwise';

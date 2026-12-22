// Hard limits (reject) and soft thresholds (warn). See the constitution, "Product Boundaries & Limits".
export const LIMITS = {
  minItems: 3,
  maxItems: 60,
  maxParticipants: 100,
  titleMax: 80,
  descriptionMax: 500,
  sessionTitleMax: 120,
  nameMax: 60,
  groupMax: 40,
  maxGroups: 12,
  commentMax: 1000,
  reasonMax: 1000,
  importMaxChars: 200_000,
  targetMax: 1000,
};

export const SOFT = {
  longSessionTarget: 40,
  fewItems: 5,
  manyItems: 40,
};

export const RETENTION_DAYS = 30;
export const IDLE_CLOSE_DAYS = 30;

export function defaultTarget(itemCount) {
  return Math.max(5, Math.round(1.5 * Math.max(0, itemCount)));
}

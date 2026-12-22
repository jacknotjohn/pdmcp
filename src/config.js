// Runtime configuration, read once from environment variables.
import path from 'node:path';

function int(name, fallback) {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function loadConfig(overrides = {}) {
  const env = process.env;
  return {
    port: int('PORT', 3000),
    dataDir: path.resolve(env.DATA_DIR || './data'),
    publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/+$/, '') || null,
    repoUrl: env.REPO_URL || 'https://github.com/jacknotjohn/ProductPrioritization',
    rateLimits: {
      disabled: env.RATE_LIMIT_DISABLED === '1',
      createPerHour: int('RATE_LIMIT_CREATE_PER_HOUR', 30),
      votePerMinute: int('RATE_LIMIT_VOTE_PER_MIN', 120),
      generalPerMinute: int('RATE_LIMIT_GENERAL_PER_MIN', 600),
    },
    // Fixed seed makes pair selection reproducible (tests). Unset = random.
    pairingSeed: env.PAIRING_SEED ? int('PAIRING_SEED', 1) : null,
    maintenanceIntervalMs: int('MAINTENANCE_INTERVAL_MS', 15 * 60 * 1000),
    ...overrides,
  };
}

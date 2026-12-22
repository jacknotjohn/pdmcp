import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

const PORT = 3917;
const dataDir = path.join(os.tmpdir(), `pp-e2e-${process.pid}`);

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'off' },
  webServer: {
    command: 'node src/server.js',
    url: `http://127.0.0.1:${PORT}/health`,
    reuseExistingServer: false,
    env: { PORT: String(PORT), DATA_DIR: dataDir, PAIRING_SEED: '7', RATE_LIMIT_DISABLED: '1' },
  },
});

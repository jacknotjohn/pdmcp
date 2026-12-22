// Entry point: config → database → app → listen, plus the periodic maintenance pass.
import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { createApp } from './app.js';
import { runMaintenance } from './services/maintenance.js';

const config = loadConfig();
const db = openDatabase(config.dataDir);
const { app } = createApp({ db, config });

const maintain = () => {
  try {
    const r = runMaintenance(db);
    if (r.closed_deadline || r.closed_idle || r.purged) console.log('maintenance', r);
  } catch (e) {
    console.error('maintenance failed', e);
  }
};
maintain();
const timer = setInterval(maintain, config.maintenanceIntervalMs);
timer.unref();

const server = app.listen(config.port, () => {
  console.log(`productprioritization listening on :${config.port} (data: ${config.dataDir})`);
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}

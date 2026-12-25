// SQLite storage. One file in DATA_DIR. Migrations are ordered SQL strings tracked by user_version.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const MIGRATIONS = [
  `
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    exercise_type TEXT NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft','open','closed')),
    settings TEXT NOT NULL,
    admin_token_hash TEXT NOT NULL UNIQUE,
    open_token_hash TEXT NOT NULL UNIQUE,
    open_link_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    published_at TEXT,
    closed_at TEXT,
    close_reason TEXT,
    last_activity_at TEXT NOT NULL,
    purge_at TEXT
  );
  CREATE TABLE items (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    link TEXT,
    position INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    removed_at TEXT
  );
  CREATE INDEX items_session ON items(session_id);
  CREATE TABLE participants (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    group_name TEXT,
    token_hash TEXT NOT NULL UNIQUE,
    source TEXT NOT NULL CHECK (source IN ('personal','open')),
    created_at TEXT NOT NULL,
    last_seen_at TEXT
  );
  CREATE INDEX participants_session ON participants(session_id);
  CREATE TABLE responses (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    task_key TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (participant_id, task_key)
  );
  CREATE INDEX responses_session ON responses(session_id);
  CREATE TABLE item_comments (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX comments_session ON item_comments(session_id);
  `,
  // 2 (feature 002): per-card exercise data, e.g. RICE known values. JSON or NULL.
  `ALTER TABLE items ADD COLUMN data TEXT;`,
];

// The file name predates the PdMCP name; kept so existing deployments find their data.
export function openDatabase(dataDir, filename = 'productprioritization.sqlite') {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new Database(path.join(dataDir, filename));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  const current = db.pragma('user_version', { simple: true });
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  return db;
}

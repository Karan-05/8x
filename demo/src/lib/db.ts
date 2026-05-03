import Database from 'better-sqlite3';
import path from 'path';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS communication_events (
    id          TEXT PRIMARY KEY,
    event_type  TEXT NOT NULL,
    creator_id  TEXT NOT NULL,
    payload     TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
    received_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS event_outbox (
    id                     TEXT PRIMARY KEY,
    communication_event_id TEXT NOT NULL REFERENCES communication_events(id),
    status                 TEXT NOT NULL DEFAULT 'pending',
    available_at           TEXT NOT NULL DEFAULT (datetime('now')),
    attempts               INTEGER NOT NULL DEFAULT 0,
    created_at             TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_outbox_pending
    ON event_outbox (available_at) WHERE status = 'pending';

  CREATE TABLE IF NOT EXISTS inbox_items (
    id               TEXT PRIMARY KEY,
    creator_id       TEXT NOT NULL,
    source_event_id  TEXT REFERENCES communication_events(id),
    item_type        TEXT NOT NULL,
    title            TEXT NOT NULL,
    preview          TEXT,
    priority         TEXT NOT NULL DEFAULT 'normal',
    unread_count     INTEGER NOT NULL DEFAULT 1,
    last_activity_at TEXT NOT NULL DEFAULT (datetime('now')),
    read_at          TEXT,
    deep_link        TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_inbox_creator
    ON inbox_items (creator_id, last_activity_at DESC)
    WHERE read_at IS NULL;

  CREATE UNIQUE INDEX IF NOT EXISTS idx_inbox_source_event
    ON inbox_items (source_event_id)
    WHERE source_event_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS duplicate_counter (
    id    INTEGER PRIMARY KEY CHECK (id = 1),
    count INTEGER NOT NULL DEFAULT 0
  );
  INSERT OR IGNORE INTO duplicate_counter (id, count) VALUES (1, 0);
`;

declare global {
  // eslint-disable-next-line no-var
  var __db: Database.Database | undefined;
}

export function getDb(): Database.Database {
  if (!global.__db) {
    global.__db = new Database(path.join(process.cwd(), 'comms.db'));
    global.__db.pragma('journal_mode = WAL');
    global.__db.exec(SCHEMA);
  }
  return global.__db;
}

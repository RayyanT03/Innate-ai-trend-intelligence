/**
 * SQLite store for per-user hub state (data/cache/hub-state.sqlite, override via
 * HUB_STATE_DB_PATH): hub_users, hub_sessions, hub_overlays (a member's personal
 * edits as sparse overlays merged over the main hub at render time), and
 * notification read-state. Main hub content itself lives in data/cache/<hub>/
 * JSON files, not here.
 */
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";

let cachedDb: Database.Database | null = null;
let cachedDbPath = "";

export function getHubStateDbPath(): string {
  return process.env.HUB_STATE_DB_PATH
    ? path.resolve(process.env.HUB_STATE_DB_PATH)
    : path.join(process.cwd(), "data", "cache", "hub-state.sqlite");
}

export function getHubStateDb(): Database.Database {
  const dbPath = getHubStateDbPath();
  if (cachedDb && cachedDbPath !== dbPath) {
    closeHubStateDb();
  }

  if (!cachedDb) {
    mkdirSync(path.dirname(dbPath), { recursive: true });
    cachedDb = new Database(dbPath);
    cachedDbPath = dbPath;
    cachedDb.pragma("journal_mode = WAL");
    cachedDb.pragma("foreign_keys = ON");
    cachedDb.pragma("busy_timeout = 5000");
    initializeHubStateSchema(cachedDb);
  }

  return cachedDb;
}

export function closeHubStateDb(): void {
  if (cachedDb) {
    cachedDb.close();
    cachedDb = null;
  }
  cachedDbPath = "";
}

function initializeHubStateSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hub_users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'member')),
      branch_source TEXT NOT NULL DEFAULT 'main',
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      disabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hub_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      ended_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_hub_sessions_token_hash
      ON hub_sessions(token_hash);

    CREATE INDEX IF NOT EXISTS idx_hub_sessions_user_id
      ON hub_sessions(user_id);

    CREATE TABLE IF NOT EXISTS user_card_overlays (
      user_id TEXT NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
      hub TEXT NOT NULL CHECK(hub IN ('home', 'beauty')),
      section_id TEXT NOT NULL,
      card_id TEXT NOT NULL,
      status_override TEXT CHECK(status_override IN ('promoted', 'hidden')),
      edited_fields_json TEXT,
      base_card_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, hub, section_id, card_id)
    );

    CREATE INDEX IF NOT EXISTS idx_user_card_overlays_user_hub
      ON user_card_overlays(user_id, hub);

    CREATE TABLE IF NOT EXISTS user_section_remix (
      user_id TEXT NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
      hub TEXT NOT NULL CHECK(hub IN ('home', 'beauty')),
      section_id TEXT NOT NULL,
      rotation_offset INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, hub, section_id)
    );

    CREATE TABLE IF NOT EXISTS user_section_order (
      user_id TEXT NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
      hub TEXT NOT NULL CHECK(hub IN ('home', 'beauty')),
      section_id TEXT NOT NULL,
      card_order_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, hub, section_id)
    );

    CREATE TABLE IF NOT EXISTS citation_metadata_cache (
      url TEXT PRIMARY KEY,
      canonical_url TEXT,
      title TEXT,
      source TEXT,
      published_at TEXT,
      modified_at TEXT,
      effective_date TEXT,
      date_confidence TEXT CHECK(date_confidence IN ('high', 'medium', 'low')),
      fetched_at TEXT NOT NULL,
      fetch_status TEXT NOT NULL CHECK(fetch_status IN ('resolved', 'not_found', 'failed')),
      error TEXT
    );

    CREATE TABLE IF NOT EXISTS notification_read_state (
      user_id TEXT PRIMARY KEY REFERENCES hub_users(id) ON DELETE CASCADE,
      last_seen_at_utc TEXT NOT NULL,
      updated_at_utc TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hub_usage_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL CHECK(event_type IN ('hub_open')),
      hub TEXT CHECK(hub IN ('home', 'beauty')),
      path TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_hub_usage_events_user_type
      ON hub_usage_events(user_id, event_type);
  `);

  const sessionColumns = db
    .prepare("PRAGMA table_info(hub_sessions)")
    .all() as Array<{ name: string }>;
  if (!sessionColumns.some((column) => column.name === "ended_at")) {
    db.prepare("ALTER TABLE hub_sessions ADD COLUMN ended_at TEXT").run();
  }
}

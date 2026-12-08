import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getConfig } from './config.js';

let db: DatabaseSync | null = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT,
  is_workspace INTEGER NOT NULL DEFAULT 0,
  plan TEXT NOT NULL DEFAULT 'free',
  plan_ends_at INTEGER,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  refresh_token_enc TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_html TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  sheet_id TEXT NOT NULL,
  sheet_tab TEXT NOT NULL,
  status_col TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_html TEXT NOT NULL,
  delay_seconds INTEGER NOT NULL,
  jitter INTEGER NOT NULL DEFAULT 0,
  track_clicks INTEGER NOT NULL DEFAULT 0,
  scheduled_at INTEGER,
  status TEXT NOT NULL,
  next_send_at INTEGER,
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaigns_due ON campaigns(status, next_send_at);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  row_number INTEGER NOT NULL,
  recipient TEXT,
  merge_json TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  skip_reason TEXT,
  gmail_message_id TEXT,
  gmail_thread_id TEXT,
  error TEXT,
  sent_at INTEGER,
  opened_at INTEGER,
  open_count INTEGER NOT NULL DEFAULT 0,
  clicked_at INTEGER,
  replied_at INTEGER,
  bounced_at INTEGER,
  unsubscribed_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE(campaign_id, row_number)
);
CREATE TABLE IF NOT EXISTS team_members (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  email TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'invited',
  created_at INTEGER NOT NULL,
  UNIQUE(owner_id, email)
);
CREATE INDEX IF NOT EXISTS idx_messages_pending ON messages(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_messages_user_sent ON messages(user_id, sent_at);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL REFERENCES messages(id),
  type TEXT NOT NULL,
  url TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS suppressions (
  user_id TEXT NOT NULL REFERENCES users(id),
  email TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, email)
);
`;

/** Adds columns introduced after a database was first created. */
function migrate(d: DatabaseSync): void {
  const cols = (d.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('default_delay_seconds')) {
    d.exec('ALTER TABLE users ADD COLUMN default_delay_seconds INTEGER NOT NULL DEFAULT 60');
  }
  if (!cols.includes('default_random_delay')) {
    d.exec('ALTER TABLE users ADD COLUMN default_random_delay INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.includes('warmup_started_at')) {
    d.exec('ALTER TABLE users ADD COLUMN warmup_started_at INTEGER');
  }
  const tcols = (d.prepare('PRAGMA table_info(templates)').all() as { name: string }[]).map((c) => c.name);
  if (!tcols.includes('shared')) {
    d.exec('ALTER TABLE templates ADD COLUMN shared INTEGER NOT NULL DEFAULT 0');
  }
}

export function getDb(): DatabaseSync {
  if (db) return db;
  const file = getConfig().databasePath;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/** Test hook: inject an in-memory database. */
export function setDbForTests(instance: DatabaseSync | null): void {
  if (instance) {
    instance.exec(SCHEMA);
    migrate(instance);
  }
  db = instance;
}

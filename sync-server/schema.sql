-- Audic Sync Server D1 (SQLite) Schema
-- Metadata-only sync (playlists, liked tracks, library track metadata, settings)
-- Includes 7-day free trial and monthly Ko-fi / Buy Me a Coffee supporter tracking.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  kofi_email TEXT,
  name TEXT,
  avatar_url TEXT,
  provider TEXT NOT NULL,           -- 'google' | 'github'
  provider_id TEXT NOT NULL,
  is_supporter INTEGER NOT NULL DEFAULT 1,
  trial_started_at INTEGER,         -- unix ms (non-null while on trial)
  supporter_until INTEGER,          -- unix ms (null = perpetual)
  sync_cursor INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_kofi_email ON users(kofi_email);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);

-- Latest state of each synced entity per user (playlists, liked_track, library_track, settings)
CREATE TABLE IF NOT EXISTS sync_entities (
  user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload TEXT NOT NULL,            -- JSON string
  deleted INTEGER NOT NULL DEFAULT 0,
  updated_cursor INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, entity_type, entity_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sync_entities_cursor ON sync_entities(user_id, updated_cursor);

-- Append-only change log for incremental cursor-based sync
CREATE TABLE IF NOT EXISTS sync_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  cursor INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,          -- 'upsert' | 'delete'
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sync_log_user_cursor ON sync_log(user_id, cursor);

-- Stores webhook payments whose email hasn't signed up yet or used a different email (claimed via /auth/link-kofi)
CREATE TABLE IF NOT EXISTS pending_payments (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  source TEXT NOT NULL,             -- 'kofi' | 'bmac'
  days INTEGER NOT NULL DEFAULT 31,
  amount TEXT,
  claimed_by TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pending_payments_email ON pending_payments(email);

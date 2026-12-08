-- QMS Tools accounts (Cloudflare D1). Apply with:
--   npx wrangler d1 migrations apply qmstools --remote
-- Personal data held: Google account id, email, name, consent record, synced tool data,
-- tools-used counts, Pro plans, payment receipts, encrypted file records. Nothing else.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  consent_at TEXT,
  consent_version TEXT,
  sync_enabled INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX users_last_seen ON users (last_seen_at);

-- Only the SHA-256 of the session token is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

-- Synced browser data, one row per user and storage key (see src/lib/sync.js SYNC_KEYS).
CREATE TABLE docs (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  data TEXT NOT NULL,
  rev INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);

-- Tools used: a count per tool per month. No inputs or results.
CREATE TABLE usage (
  user_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  month TEXT NOT NULL,
  count INTEGER NOT NULL,
  last_at TEXT NOT NULL,
  PRIMARY KEY (user_id, tool, month)
);

CREATE TABLE entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  starts TEXT NOT NULL,
  exp TEXT NOT NULL,
  seats INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL,
  order_id TEXT UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX entitlements_user ON entitlements (user_id, exp);

-- Payment receipts. Kept for tax records after account deletion, with user_id set to NULL.
CREATE TABLE receipts (
  id TEXT PRIMARY KEY,
  receipt_no TEXT NOT NULL UNIQUE,
  user_id TEXT,
  order_id TEXT NOT NULL UNIQUE,
  payment_id TEXT,
  plan TEXT NOT NULL,
  currency TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  status TEXT NOT NULL,
  issued_at TEXT NOT NULL
);
CREATE INDEX receipts_user ON receipts (user_id);

-- Issued Pro passes per paid order (used when no KV namespace is bound).
CREATE TABLE orders (
  order_id TEXT PRIMARY KEY,
  plan TEXT NOT NULL,
  exp TEXT NOT NULL,
  pass TEXT NOT NULL,
  issued TEXT NOT NULL
);

-- File vault: only the passphrase-wrapped key. The key itself never reaches the server.
CREATE TABLE vault (
  user_id TEXT PRIMARY KEY,
  salt TEXT NOT NULL,
  iterations INTEGER NOT NULL,
  wrapped_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Encrypted files in R2 at u/<user_id>/<id>. meta = encrypted name/type/size.
CREATE TABLE files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  meta TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX files_user ON files (user_id);

-- Security events (sign-in, deletion, vault key set). Deleted after one year.
CREATE TABLE security_log (
  at TEXT NOT NULL,
  user_id TEXT,
  event TEXT NOT NULL
);
CREATE INDEX security_log_at ON security_log (at);

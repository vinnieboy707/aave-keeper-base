-- D1 schema for the Aave health feed API.
-- No secrets are stored here. Keys are stored as SHA-256 hex digests only.

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL CHECK (plan IN ('free', 'paid')),
  daily_limit INTEGER NOT NULL CHECK (daily_limit > 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

-- One row per UTC day. `keys` is a JSON object of key id -> calls that day.
-- One atomic UPSERT updates both the global count and the key count, so one
-- metered call writes exactly one row (inside the 100,000 rows/day free tier).
CREATE TABLE IF NOT EXISTS usage_day (
  day TEXT PRIMARY KEY,
  calls INTEGER NOT NULL DEFAULT 0,
  keys TEXT NOT NULL DEFAULT '{}'
);

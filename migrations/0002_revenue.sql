-- Revenue ledger for the Aave health feed API.
-- No secrets are stored here. Each row is one confirmed sale, in US cents.
-- The ledger starts empty, so the report shows $0.00 until a sale is recorded.

CREATE TABLE IF NOT EXISTS revenue_entry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('api.market', 'direct')),
  description TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  note TEXT NOT NULL DEFAULT '',
  recorded_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS revenue_entry_day ON revenue_entry (day);

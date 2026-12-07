-- Cloudflare D1 schema for Patchday (mirrors local node:sqlite schema)

CREATE TABLE IF NOT EXISTS generations (
  gen_number     INTEGER PRIMARY KEY,
  prompt         TEXT NOT NULL,
  author_handle  TEXT NOT NULL,
  summary        TEXT NOT NULL,
  file_name      TEXT NOT NULL,
  suggestion_id  TEXT,
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suggestions (
  id             TEXT PRIMARY KEY,
  prompt         TEXT NOT NULL,
  author_handle  TEXT NOT NULL,
  tier           TEXT NOT NULL DEFAULT 'standard',
  amount_cents   INTEGER NOT NULL DEFAULT 100,
  votes          INTEGER NOT NULL DEFAULT 1,
  boosts         INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'queued',
  applied_gen    INTEGER,
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS votes (
  suggestion_id  TEXT NOT NULL,
  voter_hash     TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  PRIMARY KEY (suggestion_id, voter_hash)
);

CREATE TABLE IF NOT EXISTS payments (
  id             TEXT PRIMARY KEY,
  suggestion_id  TEXT,
  kind           TEXT NOT NULL,
  amount_cents   INTEGER NOT NULL,
  currency       TEXT NOT NULL DEFAULT 'usd',
  provider       TEXT NOT NULL DEFAULT 'stripe',
  status         TEXT NOT NULL DEFAULT 'paid',
  created_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_suggestions_status_rank
  ON suggestions(status, votes DESC, created_at ASC);

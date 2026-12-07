import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const SCHEMA_SQL = `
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
  provider       TEXT NOT NULL DEFAULT 'stripe_test',
  status         TEXT NOT NULL DEFAULT 'paid',
  created_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_suggestions_status_rank
  ON suggestions(status, votes DESC, created_at ASC);
`;

const STARTER_SUGGESTIONS = [
  {
    prompt: "Turn the background into a midnight observatory with drifting constellations that connect when your mouse passes nearby.",
    author_handle: "stargazer",
    tier: "boosted",
    amount_cents: 300,
    votes: 14,
    boosts: 1,
  },
  {
    prompt: "Add a playable 1980s CRT breakout mini-game right below the headline using the geometric tiles as bricks.",
    author_handle: "pixel_mancer",
    tier: "standard",
    amount_cents: 100,
    votes: 11,
    boosts: 0,
  },
  {
    prompt: "Make every click drop a tiny physics-simulated rubber stamp that bounces and stacks at the bottom of the screen.",
    author_handle: "noodle_fan",
    tier: "standard",
    amount_cents: 100,
    votes: 9,
    boosts: 0,
  },
  {
    prompt: "Invert the whole page into a brutalist Tokyo subway timetable with flashing departure boards for imaginary lines.",
    author_handle: "shibuya_99",
    tier: "standard",
    amount_cents: 100,
    votes: 6,
    boosts: 0,
  },
  {
    prompt: "Add a hidden synth pad strip along the bottom edge so visitors can play warm lo-fi chords with keys A through K.",
    author_handle: "tape_hiss",
    tier: "standard",
    amount_cents: 100,
    votes: 4,
    boosts: 0,
  },
];

export function openDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA_SQL);
  seedInitialData(db);
  return db;
}

function seedInitialData(db) {
  const genCount = db.prepare("SELECT COUNT(*) AS n FROM generations").get().n;
  if (genCount === 0) {
    db.prepare(
      `INSERT INTO generations (gen_number, prompt, author_handle, summary, file_name, suggestion_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      1,
      "Genesis canvas: warm archival paper specimen with interactive kinetic ink field.",
      "patchday",
      "Initial Day 1 canvas deployed inside the isolated sandbox.",
      "gen-001.html",
      null,
      new Date().toISOString()
    );
  }

  const sugCount = db.prepare("SELECT COUNT(*) AS n FROM suggestions").get().n;
  if (sugCount === 0) {
    const ins = db.prepare(
      `INSERT INTO suggestions (id, prompt, author_handle, tier, amount_cents, votes, boosts, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?)`
    );
    const now = Date.now();
    STARTER_SUGGESTIONS.forEach((s, idx) => {
      const id = `sug_${crypto.randomBytes(5).toString("hex")}`;
      const ts = new Date(now - (STARTER_SUGGESTIONS.length - idx) * 42 * 60 * 1000).toISOString();
      ins.run(id, s.prompt, s.author_handle, s.tier, s.amount_cents, s.votes, s.boosts, ts);
    });
  }
}

export function getLatestGeneration(db) {
  return db.prepare("SELECT * FROM generations ORDER BY gen_number DESC LIMIT 1").get();
}

export function getGenerationByNumber(db, genNumber) {
  return db.prepare("SELECT * FROM generations WHERE gen_number = ?").get(genNumber);
}

export function listGenerations(db, limit = 50) {
  return db.prepare("SELECT * FROM generations ORDER BY gen_number DESC LIMIT ?").all(limit);
}

export function listQueuedSuggestions(db, voterHash = null) {
  const rows = db
    .prepare(
      `SELECT id, prompt, author_handle, tier, amount_cents, votes, boosts, status, created_at
       FROM suggestions
       WHERE status = 'queued'
       ORDER BY votes DESC, boosts DESC, created_at ASC
       LIMIT 100`
    )
    .all();

  if (!voterHash) return rows.map((r) => ({ ...r, voted: false }));

  const votedRows = db
    .prepare("SELECT suggestion_id FROM votes WHERE voter_hash = ?")
    .all(voterHash);
  const votedSet = new Set(votedRows.map((r) => r.suggestion_id));
  return rows.map((r) => ({ ...r, voted: votedSet.has(r.id) }));
}

export function createSuggestion(db, { prompt, handle, tier = "standard", voterHash }) {
  const isBoosted = tier === "boosted";
  const amountCents = isBoosted ? 300 : 100;
  const initialVotes = isBoosted ? 4 : 1;
  const initialBoosts = isBoosted ? 1 : 0;
  const id = `sug_${crypto.randomBytes(6).toString("hex")}`;
  const payId = `pay_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();

  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO suggestions (id, prompt, author_handle, tier, amount_cents, votes, boosts, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?)`
    ).run(id, prompt, handle, isBoosted ? "boosted" : "standard", amountCents, initialVotes, initialBoosts, now);

    db.prepare(
      `INSERT INTO payments (id, suggestion_id, kind, amount_cents, currency, provider, status, created_at)
       VALUES (?, ?, ?, ?, 'usd', 'stripe_test', 'paid', ?)`
    ).run(payId, id, isBoosted ? "pitch_boosted" : "pitch_standard", amountCents, now);

    if (voterHash) {
      db.prepare(
        `INSERT OR IGNORE INTO votes (suggestion_id, voter_hash, created_at) VALUES (?, ?, ?)`
      ).run(id, voterHash, now);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id);
}

export function toggleVote(db, suggestionId, voterHash) {
  const sug = db.prepare("SELECT id, status FROM suggestions WHERE id = ?").get(suggestionId);
  if (!sug || sug.status !== "queued") {
    return null;
  }

  const existing = db
    .prepare("SELECT 1 FROM votes WHERE suggestion_id = ? AND voter_hash = ?")
    .get(suggestionId, voterHash);

  db.exec("BEGIN");
  try {
    if (existing) {
      db.prepare("DELETE FROM votes WHERE suggestion_id = ? AND voter_hash = ?").run(suggestionId, voterHash);
      db.prepare("UPDATE suggestions SET votes = MAX(1, votes - 1) WHERE id = ?").run(suggestionId);
    } else {
      db.prepare("INSERT INTO votes (suggestion_id, voter_hash, created_at) VALUES (?, ?, ?)").run(
        suggestionId,
        voterHash,
        new Date().toISOString()
      );
      db.prepare("UPDATE suggestions SET votes = votes + 1 WHERE id = ?").run(suggestionId);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  const updated = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(suggestionId);
  return { ...updated, voted: !existing };
}

export function boostSuggestion(db, suggestionId) {
  const sug = db.prepare("SELECT id, status FROM suggestions WHERE id = ?").get(suggestionId);
  if (!sug || sug.status !== "queued") {
    return null;
  }

  const payId = `pay_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();

  db.exec("BEGIN");
  try {
    db.prepare(
      `UPDATE suggestions
       SET votes = votes + 3, boosts = boosts + 1, tier = 'boosted', amount_cents = amount_cents + 200
       WHERE id = ?`
    ).run(suggestionId);
    db.prepare(
      `INSERT INTO payments (id, suggestion_id, kind, amount_cents, currency, provider, status, created_at)
       VALUES (?, ?, 'boost', 200, 'usd', 'stripe_test', 'paid', ?)`
    ).run(payId, suggestionId, now);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return db.prepare("SELECT * FROM suggestions WHERE id = ?").get(suggestionId);
}

export function pickWinningSuggestion(db) {
  return db
    .prepare(
      `SELECT * FROM suggestions
       WHERE status = 'queued'
       ORDER BY votes DESC, boosts DESC, created_at ASC
       LIMIT 1`
    )
    .get();
}

export function recordAppliedGeneration(db, { genNumber, prompt, authorHandle, summary, fileName, suggestionId }) {
  const now = new Date().toISOString();
  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO generations (gen_number, prompt, author_handle, summary, file_name, suggestion_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(genNumber, prompt, authorHandle, summary, fileName, suggestionId || null, now);

    if (suggestionId) {
      db.prepare("UPDATE suggestions SET status = 'applied', applied_gen = ? WHERE id = ?").run(
        genNumber,
        suggestionId
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getGenerationByNumber(db, genNumber);
}

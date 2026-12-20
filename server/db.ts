import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type MatchState =
  | 'awaiting_deposit' // creator created, has not staked yet
  | 'creator_turn'     // creator staked, must play
  | 'open'             // creator played, waiting for an opponent
  | 'reserved'         // an opponent claimed the slot, must stake
  | 'opponent_turn'    // opponent staked, must play
  | 'settled'
  | 'cancelled'
  | 'expired';

export interface MatchRow {
  id: string; creator: string; opponent: string | null; stake: string; state: MatchState;
  seed: string; created_at: number; reserved_at: number | null; settled_at: number | null;
  winner: string | null; prize: string | null; fee: string | null;
  creator_score: number | null; opponent_score: number | null;
}
export interface RunRow {
  id: string; match_id: string; wallet: string; role: 'creator' | 'opponent';
  started_at: number; deadline: number; submitted_at: number | null; score: number | null;
  runes: number | null; best_combo: number | null; inputs: string | null;
}
export interface PayoutRow {
  id: number; match_id: string; wallet: string; amount: string; reason: string;
  status: 'pending' | 'sending' | 'confirmed' | 'failed'; signature: string | null;
  raw_tx: string | null; last_valid_height: number | null; attempts: number;
  created_at: number; updated_at: number;
}

export function openDb(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY, creator TEXT NOT NULL, opponent TEXT, stake TEXT NOT NULL,
      state TEXT NOT NULL, seed TEXT NOT NULL, created_at INTEGER NOT NULL,
      reserved_at INTEGER, settled_at INTEGER, winner TEXT, prize TEXT, fee TEXT,
      creator_score INTEGER, opponent_score INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_matches_state ON matches(state);
    CREATE TABLE IF NOT EXISTS deposits (
      signature TEXT PRIMARY KEY, match_id TEXT NOT NULL, wallet TEXT NOT NULL,
      amount TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, match_id TEXT NOT NULL, wallet TEXT NOT NULL, role TEXT NOT NULL,
      started_at INTEGER NOT NULL, deadline INTEGER NOT NULL, submitted_at INTEGER,
      score INTEGER, runes INTEGER, best_combo INTEGER, inputs TEXT,
      UNIQUE(match_id, wallet)
    );
    CREATE TABLE IF NOT EXISTS payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, match_id TEXT NOT NULL, wallet TEXT NOT NULL,
      amount TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL, signature TEXT,
      raw_tx TEXT, last_valid_height INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payouts_status ON payouts(status);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, wallet TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS nonces (wallet TEXT PRIMARY KEY, nonce TEXT NOT NULL, expires INTEGER NOT NULL);
  `);
  return db;
}

export function tx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

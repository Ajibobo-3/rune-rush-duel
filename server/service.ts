import type { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { tx, type MatchRow, type PayoutRow, type RunRow } from './db.js';
import type { Chain } from './chain.js';
import { RUN_TICKS, TICK_RATE, simulate, validateInputs } from '../shared/game.js';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface ServiceOptions {
  feeBps: number; minStake: number; maxStake: number;
  openMatchTtlMs: number; reserveTtlMs: number; runGraceMs: number;
  now?: () => number;
}

const RUN_MS = (RUN_TICKS / TICK_RATE) * 1000;

export function memoFor(matchId: string) { return `rune-rush:${matchId}`; }

export function createService(db: DatabaseSync, chain: Chain, o: ServiceOptions) {
  const now = o.now ?? Date.now;
  const unit = 10n ** BigInt(chain.decimals);

  const getMatch = (id: string) => db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as MatchRow | undefined;
  const mustMatch = (id: string) => { const m = getMatch(id); if (!m) throw new HttpError(404, 'Match not found'); return m; };
  const setState = (id: string, state: string, extra: Record<string, unknown> = {}) => {
    const keys = Object.keys(extra);
    const sets = ['state = ?', ...keys.map((k) => `${k} = ?`)].join(', ');
    db.prepare(`UPDATE matches SET ${sets} WHERE id = ?`).run(state, ...(Object.values(extra) as any[]), id);
  };
  const queuePayout = (matchId: string, wallet: string, amount: bigint, reason: string) => {
    if (amount <= 0n) return;
    const t = now();
    db.prepare(`INSERT INTO payouts (match_id, wallet, amount, reason, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'pending', ?, ?)`).run(matchId, wallet, amount.toString(), reason, t, t);
  };
  const hasDeposit = (matchId: string, wallet: string) =>
    !!db.prepare(`SELECT 1 FROM deposits WHERE match_id = ? AND wallet = ? AND status = 'credited'`).get(matchId, wallet);

  /** Public view of a match. Scores stay hidden until settled so the opponent can't see the target. */
  function view(m: MatchRow, viewer?: string) {
    const settled = m.state === 'settled';
    const isCreator = viewer === m.creator;
    return {
      id: m.id, creator: m.creator, opponent: m.opponent, state: m.state,
      stake: m.stake, stakeUi: toUi(BigInt(m.stake)),
      createdAt: m.created_at, settledAt: m.settled_at,
      winner: m.winner, prize: m.prize, prizeUi: m.prize ? toUi(BigInt(m.prize)) : null,
      creatorScore: settled || isCreator ? m.creator_score : null,
      opponentScore: settled || viewer === m.opponent ? m.opponent_score : null,
      reservedUntil: m.state === 'reserved' && m.reserved_at ? m.reserved_at + o.reserveTtlMs : null,
      expiresAt: m.state === 'open' ? m.created_at + o.openMatchTtlMs : null,
    };
  }
  function toUi(base: bigint): string {
    const whole = base / unit;
    const frac = (base % unit).toString().padStart(chain.decimals, '0').replace(/0+$/, '');
    return frac ? `${whole}.${frac}` : whole.toString();
  }

  function settle(m: MatchRow, creatorScore: number, opponentScore: number) {
    const stake = BigInt(m.stake);
    const pot = stake * 2n;
    const t = now();
    if (creatorScore === opponentScore) {
      queuePayout(m.id, m.creator, stake, 'tie_refund');
      queuePayout(m.id, m.opponent!, stake, 'tie_refund');
      setState(m.id, 'settled', { settled_at: t, winner: null, prize: '0', fee: '0' });
      return;
    }
    const fee = (pot * BigInt(o.feeBps)) / 10000n;
    const prize = pot - fee;
    const winner = creatorScore > opponentScore ? m.creator : m.opponent!;
    queuePayout(m.id, winner, prize, 'win');
    setState(m.id, 'settled', { settled_at: t, winner, prize: prize.toString(), fee: fee.toString() });
  }

  function recordScore(m: MatchRow, run: RunRow, score: number) {
    if (run.role === 'creator') {
      setState(m.id, 'open', { creator_score: score, created_at: now() }); // listing clock starts after the creator plays
    } else {
      db.prepare('UPDATE matches SET opponent_score = ? WHERE id = ?').run(score, m.id);
      settle({ ...m, opponent_score: score }, m.creator_score ?? 0, score);
    }
  }

  return {
    toUi,
    config() {
      return {
        mode: chain.mode, mint: chain.mint, decimals: chain.decimals, vault: chain.vaultOwner,
        feeBps: o.feeBps, minStake: o.minStake, maxStake: o.maxStake, runSeconds: RUN_MS / 1000,
      };
    },

    listOpen(viewer?: string) {
      const rows = db.prepare(`SELECT * FROM matches WHERE state IN ('open','reserved') ORDER BY CAST(stake AS INTEGER) DESC, created_at DESC LIMIT 100`).all() as unknown as MatchRow[];
      // Duels below today's minimum were opened in an older stake token: hide them until they're refunded.
      return rows.filter((m) => BigInt(m.stake) >= BigInt(o.minStake) * unit).map((m) => view(m, viewer));
    },
    listMine(wallet: string) {
      const rows = db.prepare(`SELECT * FROM matches WHERE creator = ? OR opponent = ? ORDER BY created_at DESC LIMIT 50`).all(wallet, wallet) as unknown as MatchRow[];
      return rows.map((m) => view(m, wallet));
    },
    get(id: string, viewer?: string) { return view(mustMatch(id), viewer); },

    stats() {
      const s = db.prepare(`SELECT COUNT(*) AS settled,
          COALESCE(SUM(CAST(stake AS INTEGER) * 2), 0) AS volume,
          COALESCE(MAX(CAST(prize AS INTEGER)), 0) AS biggest
        FROM matches WHERE state = 'settled'`).get() as { settled: number; volume: number; biggest: number };
      const paid = db.prepare(`SELECT COALESCE(SUM(CAST(amount AS INTEGER)),0) AS paid FROM payouts WHERE status='confirmed' AND reason='win'`).get() as { paid: number };
      const open = db.prepare(`SELECT COUNT(*) AS n FROM matches WHERE state IN ('open','reserved')`).get() as { n: number };
      const recent = db.prepare(`SELECT * FROM matches WHERE state='settled' AND winner IS NOT NULL ORDER BY settled_at DESC LIMIT 12`).all() as unknown as MatchRow[];
      return {
        settledMatches: s.settled,
        volumeUi: toUi(BigInt(s.volume)),
        paidOutUi: toUi(BigInt(paid.paid)),
        biggestWinUi: toUi(BigInt(s.biggest)),
        openMatches: open.n,
        recent: recent.map((m) => ({
          id: m.id, winner: m.winner, prizeUi: toUi(BigInt(m.prize ?? '0')),
          score: Math.max(m.creator_score ?? 0, m.opponent_score ?? 0), at: m.settled_at,
        })),
      };
    },

    leaderboard() {
      const rows = db.prepare(`SELECT winner AS wallet, COUNT(*) AS wins, SUM(CAST(prize AS INTEGER)) AS won, MAX(MAX(COALESCE(creator_score,0)), MAX(COALESCE(opponent_score,0))) AS best
        FROM matches WHERE state = 'settled' AND winner IS NOT NULL GROUP BY winner ORDER BY won DESC LIMIT 50`).all() as { wallet: string; wins: number; won: number; best: number }[];
      const played = db.prepare(`SELECT w, COUNT(*) AS n FROM (SELECT creator AS w FROM matches WHERE state='settled' UNION ALL SELECT opponent AS w FROM matches WHERE state='settled') GROUP BY w`).all() as { w: string; n: number }[];
      const pm = new Map(played.map((p) => [p.w, p.n]));
      const top = db.prepare(`SELECT MAX(s) AS best FROM (SELECT creator_score AS s FROM matches WHERE state='settled' UNION ALL SELECT opponent_score FROM matches WHERE state='settled')`).get() as { best: number | null };
      return {
        bestScore: top.best ?? 0,
        players: rows.map((r) => ({ wallet: r.wallet, wins: r.wins, played: pm.get(r.wallet) ?? r.wins, wonUi: toUi(BigInt(r.won)) })),
      };
    },

    create(wallet: string, stakeUi: number) {
      if (!Number.isFinite(stakeUi) || stakeUi < o.minStake || stakeUi > o.maxStake) {
        throw new HttpError(400, `Stake must be between ${o.minStake} and ${o.maxStake}`);
      }
      if (!Number.isInteger(stakeUi * 100)) throw new HttpError(400, 'Use at most 2 decimal places');
      const pending = db.prepare(`SELECT COUNT(*) AS n FROM matches WHERE creator = ? AND state = 'awaiting_deposit'`).get(wallet) as { n: number };
      if (pending.n >= 3) throw new HttpError(429, 'Finish or cancel your pending challenges first');
      const stake = (BigInt(Math.round(stakeUi * 100)) * unit) / 100n;
      const id = randomUUID();
      db.prepare(`INSERT INTO matches (id, creator, stake, state, seed, created_at) VALUES (?, ?, ?, 'awaiting_deposit', ?, ?)`)
        .run(id, wallet, stake.toString(), randomBytes(32).toString('hex'), now());
      return view(mustMatch(id), wallet);
    },

    join(id: string, wallet: string) {
      return tx(db, () => {
        const m = mustMatch(id);
        if (m.creator === wallet) throw new HttpError(400, "You can't join your own challenge");
        if (BigInt(m.stake) < BigInt(o.minStake) * unit) throw new HttpError(409, 'This duel was opened in an older token and is being refunded');
        const t = now();
        const reservedExpired = m.state === 'reserved' && (m.reserved_at ?? 0) + o.reserveTtlMs < t && !hasDeposit(m.id, m.opponent!);
        if (m.state === 'reserved' && m.opponent === wallet) return view(m, wallet);
        if (m.state !== 'open' && !reservedExpired) throw new HttpError(409, 'This challenge was just taken');
        setState(m.id, 'reserved', { opponent: wallet, reserved_at: t });
        return view(mustMatch(id), wallet);
      });
    },

    async depositTx(id: string, wallet: string) {
      const m = mustMatch(id);
      const mine = (m.state === 'awaiting_deposit' && m.creator === wallet) || (m.state === 'reserved' && m.opponent === wallet);
      if (!mine) throw new HttpError(409, 'Nothing to stake on this match right now');
      return { tx: await chain.buildDepositTx(wallet, BigInt(m.stake), memoFor(m.id)), memo: memoFor(m.id), amount: m.stake };
    },

    async confirmDeposit(id: string, wallet: string, signature: string) {
      if (typeof signature !== 'string' || signature.length < 8 || signature.length > 128) throw new HttpError(400, 'Bad signature');
      const m0 = mustMatch(id);
      if (db.prepare('SELECT 1 FROM deposits WHERE signature = ?').get(signature)) throw new HttpError(409, 'Deposit already used');
      let v;
      try { v = await chain.verifyDeposit(signature, wallet, BigInt(m0.stake), memoFor(m0.id)); }
      catch (e) { console.warn('[deposit] RPC error, will retry:', (e as Error).message); throw new HttpError(425, 'Still confirming your stake on Solana…'); }
      if (!v.ok) throw new HttpError(v.retryable ? 425 : 400, v.reason);
      const status = tx(db, () => {
        if (db.prepare('SELECT 1 FROM deposits WHERE signature = ?').get(signature)) throw new HttpError(409, 'Deposit already used');
        const m = mustMatch(id);
        let status: 'credited' | 'orphan' = 'credited';
        if (m.state === 'awaiting_deposit' && m.creator === wallet) setState(m.id, 'creator_turn');
        else if (m.state === 'reserved' && m.opponent === wallet) setState(m.id, 'opponent_turn');
        else status = 'orphan';
        db.prepare(`INSERT INTO deposits (signature, match_id, wallet, amount, status, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(signature, m.id, wallet, m.stake, status, now());
        if (status === 'orphan') queuePayout(m.id, wallet, BigInt(m.stake), 'orphan_refund');
        return status;
      });
      // thrown after commit so the refund is kept
      if (status === 'orphan') throw new HttpError(409, 'The match changed before your stake landed. Your stake is being refunded.');
      return view(mustMatch(id), wallet);
    },

    /** Stake from a built-in e-wallet: the server signs the transfer to the vault, then credits it like any deposit. */
    async stakeFromEwallet(id: string, wallet: string, kp: import('@solana/web3.js').Keypair) {
      const m = mustMatch(id);
      const mine = (m.state === 'awaiting_deposit' && m.creator === wallet) || (m.state === 'reserved' && m.opponent === wallet);
      if (!mine) throw new HttpError(409, 'Nothing to stake on this match right now');
      const balance = await chain.tokenBalance(wallet);
      if (balance < BigInt(m.stake)) throw new HttpError(400, `Not enough tokens. Your e-wallet has ${toUi(balance)}, this duel needs ${toUi(BigInt(m.stake))}.`);
      let sig: string;
      try { sig = await chain.custodialTransfer(kp, chain.vaultOwner, BigInt(m.stake), memoFor(m.id)); }
      catch (e) { throw new HttpError(502, `Stake transfer failed: ${(e as Error).message}`); }
      for (let i = 0; i < 10; i++) {
        try { return await this.confirmDeposit(id, wallet, sig); }
        catch (e) { if (e instanceof HttpError && e.status === 425) { await new Promise((r) => setTimeout(r, 1500)); continue; } throw e; }
      }
      throw new HttpError(504, 'Stake sent but still confirming. Refresh in a minute.');
    },

    startRun(id: string, wallet: string) {
      return tx(db, () => {
        const m = mustMatch(id);
        const role = m.state === 'creator_turn' && m.creator === wallet ? 'creator'
          : m.state === 'opponent_turn' && m.opponent === wallet ? 'opponent' : null;
        if (!role) throw new HttpError(409, "It's not your turn on this match");
        if (db.prepare('SELECT 1 FROM runs WHERE match_id = ? AND wallet = ?').get(m.id, wallet)) {
          throw new HttpError(409, 'Your run already started. Each player gets one run.');
        }
        const t = now();
        const runId = randomUUID();
        db.prepare(`INSERT INTO runs (id, match_id, wallet, role, started_at, deadline) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(runId, m.id, wallet, role, t, t + RUN_MS + o.runGraceMs);
        return { runId, seed: m.seed, role };
      });
    },

    submitRun(id: string, wallet: string, runId: string, inputs: unknown) {
      if (!validateInputs(inputs)) throw new HttpError(400, 'Invalid input log');
      return tx(db, () => {
        const m = mustMatch(id);
        const run = db.prepare('SELECT * FROM runs WHERE id = ? AND match_id = ? AND wallet = ?').get(runId, id, wallet) as RunRow | undefined;
        if (!run) throw new HttpError(404, 'Run not found');
        if (run.submitted_at) throw new HttpError(409, 'Run already submitted');
        const t = now();
        if (t > run.deadline) throw new HttpError(410, 'Run deadline passed; it was scored as 0');
        const result = simulate(m.seed, inputs);
        const minElapsed = (result.ticks / TICK_RATE) * 1000 * 0.9 - 1500; // allow clock drift
        if (t - run.started_at < minElapsed) throw new HttpError(400, 'Run submitted faster than it can be played');
        db.prepare(`UPDATE runs SET submitted_at = ?, score = ?, runes = ?, best_combo = ?, inputs = ? WHERE id = ?`)
          .run(t, result.score, result.runes, result.bestCombo, JSON.stringify(inputs), run.id);
        recordScore(m, run, result.score);
        return { result, match: view(mustMatch(id), wallet) };
      });
    },

    cancel(id: string, wallet: string) {
      return tx(db, () => {
        const m = mustMatch(id);
        if (m.creator !== wallet) throw new HttpError(403, 'Only the creator can cancel');
        const started = db.prepare('SELECT 1 FROM runs WHERE match_id = ? AND wallet = ?').get(m.id, wallet);
        if (m.state === 'awaiting_deposit') setState(m.id, 'cancelled');
        else if (m.state === 'creator_turn' && !started) {
          queuePayout(m.id, m.creator, BigInt(m.stake), 'cancel_refund');
          setState(m.id, 'cancelled');
        } else throw new HttpError(409, 'After you play, a challenge can only end by being answered or expiring (full refund)');
        return view(mustMatch(id), wallet);
      });
    },

    /** Housekeeping: expire runs and reservations, refund stale challenges. Runs every few seconds. */
    sweep() {
      const t = now();
      tx(db, () => {
        const late = db.prepare('SELECT * FROM runs WHERE submitted_at IS NULL AND deadline < ?').all(t) as unknown as RunRow[];
        for (const run of late) {
          db.prepare('UPDATE runs SET submitted_at = ?, score = 0, runes = 0, best_combo = 0 WHERE id = ?').run(t, run.id);
          const m = mustMatch(run.match_id);
          recordScore(m, run, 0);
        }
        const stale = db.prepare(`SELECT * FROM matches WHERE state = 'open' AND created_at < ?`).all(t - o.openMatchTtlMs) as unknown as MatchRow[];
        for (const m of stale) { queuePayout(m.id, m.creator, BigInt(m.stake), 'expired_refund'); setState(m.id, 'expired'); }
        const reserved = db.prepare(`SELECT * FROM matches WHERE state = 'reserved' AND reserved_at < ?`).all(t - o.reserveTtlMs) as unknown as MatchRow[];
        for (const m of reserved) if (!hasDeposit(m.id, m.opponent!)) setState(m.id, 'open', { opponent: null, reserved_at: null });
        const unpaid = db.prepare(`SELECT * FROM matches WHERE state = 'awaiting_deposit' AND created_at < ?`).all(t - 3600_000) as unknown as MatchRow[];
        for (const m of unpaid) setState(m.id, 'cancelled');
      });
    },

    /** Sends queued payouts. Safe to call repeatedly and after a crash: a payout is never signed twice while a previous attempt could still land. */
    async processPayouts() {
      const rows = db.prepare(`SELECT * FROM payouts WHERE status IN ('pending','sending') ORDER BY id LIMIT 20`).all() as unknown as PayoutRow[];
      for (const p of rows) {
        const t = now();
        try {
          if (p.status === 'sending' && p.signature) {
            const st = await chain.checkSignature(p.signature, p.last_valid_height ?? 0);
            if (st === 'confirmed') { db.prepare(`UPDATE payouts SET status='confirmed', updated_at=? WHERE id=?`).run(t, p.id); continue; }
            if (st === 'pending') { if (p.raw_tx) await chain.broadcast(p.raw_tx).catch(() => {}); continue; }
            // expired or failed: safe to rebuild with a fresh blockhash
            if (p.attempts >= 8) { db.prepare(`UPDATE payouts SET status='failed', updated_at=? WHERE id=?`).run(t, p.id); continue; }
          }
          const prep = await chain.preparePayout(p.wallet, BigInt(p.amount));
          db.prepare(`UPDATE payouts SET status='sending', signature=?, raw_tx=?, last_valid_height=?, attempts=attempts+1, updated_at=? WHERE id=?`)
            .run(prep.signature, prep.rawTx, prep.lastValidBlockHeight, t, p.id);
          await chain.broadcast(prep.rawTx);
        } catch (e) {
          console.error(`[payout ${p.id}]`, (e as Error).message);
        }
      }
    },
  };
}

export type Service = ReturnType<typeof createService>;

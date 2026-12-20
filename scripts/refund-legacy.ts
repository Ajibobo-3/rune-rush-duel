// Closes duels that were opened before the stake token changed, and refunds each creator's
// stake in the OLD token (the one they actually deposited).
// Usage (Railway console):  npx tsx scripts/refund-legacy.ts <OLD_MINT> [--go]
// Without --go it only lists what it would do.
import { PublicKey } from '@solana/web3.js';
import { config } from '../server/config.js';
import { openDb } from '../server/db.js';
import { createSolanaChain } from '../server/chain.js';

const oldMint = process.argv[2];
const go = process.argv.includes('--go');
if (!oldMint) { console.error('Usage: npx tsx scripts/refund-legacy.ts <OLD_MINT> [--go]'); process.exit(1); }
new PublicKey(oldMint);
if (oldMint === config.stakeMint) { console.error('That is the current stake token; nothing to do.'); process.exit(1); }

const db = openDb(config.dbPath);
type Row = { id: string; creator: string; opponent: string | null; state: string; stake: string };
// Live duels where only the creator has paid in, all made before the switch (stake below today's minimum is the tell).
const minBase = BigInt(config.minStake) * 10n ** 6n;
const rows = (db.prepare(`SELECT id, creator, opponent, state, stake FROM matches WHERE state IN ('creator_turn','open','reserved')`).all() as unknown as Row[])
  .filter((r) => BigInt(r.stake) < minBase);
if (!rows.length) { console.log('No legacy duels to close.'); process.exit(0); }

const chain = await createSolanaChain({ rpcUrl: config.rpcUrl, mint: oldMint, vaultSecret: config.vaultSecret, maxDepositAgeMs: config.depositMaxAgeMs });
const ui = (b: bigint) => (Number(b) / 10 ** chain.decimals).toLocaleString();
for (const r of rows) {
  const deps = db.prepare(`SELECT wallet, amount FROM deposits WHERE match_id = ? AND status = 'credited'`).all(r.id) as { wallet: string; amount: string }[];
  console.log(`duel ${r.id} (${r.state}): refunds ${deps.map((d) => `${ui(BigInt(d.amount))} to ${d.wallet}`).join(', ') || 'none'}`);
  if (!go) continue;
  db.prepare(`UPDATE matches SET state = 'cancelled' WHERE id = ?`).run(r.id);
  for (const d of deps) {
    const p = await chain.preparePayout(d.wallet, BigInt(d.amount));
    await chain.broadcast(p.rawTx);
    let st = 'pending';
    for (let i = 0; i < 30 && st === 'pending'; i++) { await new Promise((res) => setTimeout(res, 2000)); st = await chain.checkSignature(p.signature, p.lastValidBlockHeight); }
    db.prepare(`INSERT INTO payouts (match_id, wallet, amount, reason, status, signature, attempts, created_at, updated_at) VALUES (?, ?, ?, 'legacy_refund', ?, ?, 1, ?, ?)`)
      .run(r.id, d.wallet, d.amount, st === 'confirmed' ? 'confirmed' : 'sending', p.signature, Date.now(), Date.now());
    console.log(`  refund ${st}: ${p.signature}`);
  }
}
if (!go) console.log('Dry run. Re-run with --go to close these duels and send the refunds.');

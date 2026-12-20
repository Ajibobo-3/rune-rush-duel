// Moves collected house fees out of the vault to your treasury wallet.
// Only the surplus moves: stakes still in play and payouts still owed always stay.
// Usage (Railway console):  npx tsx scripts/sweep-fees.ts <TREASURY_ADDRESS> [--go]
// Without --go it only prints what it would send.
import { PublicKey } from '@solana/web3.js';
import { config } from '../server/config.js';
import { openDb } from '../server/db.js';
import { createSolanaChain } from '../server/chain.js';

const to = process.argv[2];
const go = process.argv.includes('--go');
if (!to) { console.error('Usage: npx tsx scripts/sweep-fees.ts <TREASURY_ADDRESS> [--go]'); process.exit(1); }
new PublicKey(to); // throws on a bad address
const db = openDb(config.dbPath);
const chain = await createSolanaChain({ rpcUrl: config.rpcUrl, mint: config.stakeMint, vaultSecret: config.vaultSecret, maxDepositAgeMs: config.depositMaxAgeMs });
const sum = (sql: string) => BigInt((db.prepare(sql).get() as { v: string | number | null }).v ?? 0);
const inPlay = sum(`SELECT COALESCE(SUM(CAST(d.amount AS INTEGER)),0) AS v FROM deposits d JOIN matches m ON m.id = d.match_id
  WHERE d.status = 'credited' AND m.state IN ('creator_turn','open','reserved','opponent_turn')`);
const owed = sum(`SELECT COALESCE(SUM(CAST(amount AS INTEGER)),0) AS v FROM payouts WHERE status IN ('pending','sending')`);
const balance = await chain.tokenBalance(chain.vaultOwner);
const buffer = 10n ** BigInt(chain.decimals); // keep 1 token as dust buffer
const surplus = balance - inPlay - owed - buffer;
const ui = (b: bigint) => (Number(b) / 10 ** chain.decimals).toLocaleString();
console.log(`vault balance ${ui(balance)} | stakes in play ${ui(inPlay)} | payouts owed ${ui(owed)} | sweepable ${ui(surplus > 0n ? surplus : 0n)}`);
if (surplus <= 0n) { console.log('Nothing to sweep.'); process.exit(0); }
if (!go) { console.log(`Dry run. Re-run with --go to send ${ui(surplus)} to ${to}.`); process.exit(0); }
const p = await chain.preparePayout(to, surplus);
await chain.broadcast(p.rawTx);
let st = 'pending';
for (let i = 0; i < 30 && st === 'pending'; i++) { await new Promise((r) => setTimeout(r, 2000)); st = await chain.checkSignature(p.signature, p.lastValidBlockHeight); }
console.log(st === 'confirmed' ? `Sent ${ui(surplus)} to ${to}. Tx ${p.signature}` : `Transfer status: ${st}. Tx ${p.signature}`);

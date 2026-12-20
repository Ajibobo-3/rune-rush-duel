// On-chain self-test against the live devnet setup. Read-only for the database.
// Mints test tokens to a throwaway wallet, stakes them into the vault, verifies
// the deposit like the game does, pays them back, and checks balances.
import { Keypair } from '@solana/web3.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSolanaChain } from '../server/chain.js';

const dataDir = process.env.DATA_DIR ?? 'data';
const setup = JSON.parse(readFileSync(join(dataDir, 'devnet-setup.json'), 'utf8'));
const chain = await createSolanaChain({ rpcUrl: process.env.RPC_URL ?? 'https://api.devnet.solana.com', mint: setup.mint, vaultSecret: setup.vaultSecret, maxDepositAgeMs: 30 * 60_000, allowFaucet: true });
const unit = 10n ** BigInt(chain.decimals);
const user = Keypair.generate(); const w = user.publicKey.toBase58();
const step = (s: string) => console.log(`✓ ${s}`);
await chain.faucet!(w, 1000n * unit); step(`faucet minted 1000 to ${w.slice(0, 6)}…`);
console.log('  balance', (await chain.tokenBalance(w)) / unit);
const memo = 'rune-rush:selftest-' + Date.now();
const sig = await chain.custodialTransfer(user, chain.vaultOwner, 250n * unit, memo); step(`staked 250 into vault, tx ${sig.slice(0, 10)}…`);
let v = await chain.verifyDeposit(sig, w, 250n * unit, memo);
for (let i = 0; !v.ok && (v as any).retryable && i < 10; i++) { await new Promise((r) => setTimeout(r, 1500)); v = await chain.verifyDeposit(sig, w, 250n * unit, memo); }
if (!v.ok) throw new Error('verifyDeposit failed: ' + (v as any).reason); step('deposit verified (right token, amount, signer, memo)');
const bad = await chain.verifyDeposit(sig, w, 251n * unit, memo); if (bad.ok) throw new Error('wrong amount accepted'); step('wrong amount correctly rejected');
const p = await chain.preparePayout(w, 475n * unit); await chain.broadcast(p.rawTx);
let st = 'pending'; for (let i = 0; i < 20 && st === 'pending'; i++) { await new Promise((r) => setTimeout(r, 1500)); st = await chain.checkSignature(p.signature, p.lastValidBlockHeight); }
if (st !== 'confirmed') throw new Error('payout ' + st); step('payout of 475 confirmed');
const fin = await chain.tokenBalance(w); console.log('  final balance', fin / unit, '(expected 1225)');
if (fin !== 1225n * unit) throw new Error('unexpected final balance');
const back = await chain.custodialTransfer(user, chain.vaultOwner, fin); step(`returned test tokens to vault (${back.slice(0, 10)}…)`);
console.log('SELFTEST PASSED');

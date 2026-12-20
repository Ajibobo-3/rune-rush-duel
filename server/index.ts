import express, { type NextFunction, type Request, type Response } from 'express';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { PublicKey, Transaction } from '@solana/web3.js';
import { config, isTestNet } from './config.js';
import { createAccounts, loadEncKey, type Accounts } from './accounts.js';
import { bootstrapDevnet } from './bootstrap.js';
import { join as pjoin } from 'node:path';
import { openDb } from './db.js';
import { createMockChain, createSolanaChain, type Chain } from './chain.js';
import { createService, HttpError, type Service } from './service.js';
import type { DatabaseSync } from 'node:sqlite';

export function signInMessage(wallet: string, nonce: string) {
  return `Sign in to Rune Rush Duel\n\nWallet: ${wallet}\nNonce: ${nonce}\n\nThis signature is free and does not move any funds.`;
}

export function createApp(db: DatabaseSync, svc: Service, chain: Chain, accounts: Accounts, extra: { tokenSymbol: string; cluster: string; rpcUrl: string }) {
  const chainMode = chain.mode;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));
  if (config.corsOrigin) {
    app.use((req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin', config.corsOrigin);
      res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization');
      if (req.method === 'OPTIONS') return void res.sendStatus(204);
      next();
    });
  }

  // simple per-IP rate limit
  const hits = new Map<string, { n: number; reset: number }>();
  app.use('/api', (req, res, next) => {
    const k = String(req.headers['x-real-ip'] ?? req.ip ?? 'x');
    const t = Date.now();
    const h = hits.get(k);
    if (!h || h.reset < t) hits.set(k, { n: 1, reset: t + 60_000 });
    else if (++h.n > 600) return void res.status(429).json({ error: 'Too many requests' });
    next();
  });

  const walletOf = (req: Request): string | undefined => {
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    if (!token) return undefined;
    const row = db.prepare('SELECT wallet, expires FROM sessions WHERE token = ?').get(token) as { wallet: string; expires: number } | undefined;
    return row && row.expires > Date.now() ? row.wallet : undefined;
  };
  const auth = (req: Request) => {
    const w = walletOf(req);
    if (!w) throw new HttpError(401, 'Connect and sign in with your wallet');
    return w;
  };
  const faucetLog = new Map<string, number>();
  const isWallet = (w: unknown): w is string => {
    try { return typeof w === 'string' && new PublicKey(w).toBase58() === w; } catch { return false; }
  };
  const newSession = (wallet: string) => {
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token, wallet, expires) VALUES (?, ?, ?)').run(token, wallet, Date.now() + 7 * 864e5);
    return { token, wallet };
  };

  app.get('/api/config', (_req, res) => {
    res.json({ ...svc.config(), symbol: extra.tokenSymbol, cluster: extra.cluster, rpcUrl: config.publicRpcUrl || (isTestNet ? extra.rpcUrl : 'https://api.mainnet-beta.solana.com'), minWithdraw: config.minWithdraw, faucet: !!chain.faucet && (chainMode === 'mock' || isTestNet), faucetAmount: config.faucetAmount });
  });

  // ---- email accounts with a built-in e-wallet
  app.post('/api/auth/signup', (req, res) => {
    const u = accounts.signup(req.body?.email, req.body?.password);
    res.json({ ...newSession(u.wallet), email: u.email, kind: 'ewallet' });
  });
  app.post('/api/auth/login', (req, res) => {
    const u = accounts.login(req.body?.email, req.body?.password);
    res.json({ ...newSession(u.wallet), email: u.email, kind: 'ewallet' });
  });
  app.get('/api/me', async (req, res) => {
    const w = auth(req);
    const u = accounts.byWallet(w);
    const bal = await chain.tokenBalance(w).catch(() => 0n);
    res.json({ wallet: w, kind: u ? 'ewallet' : 'external', email: u?.email ?? null, balance: bal.toString(), balanceUi: svc.toUi(bal),
      faucetReadyAt: u?.last_faucet ? u.last_faucet + config.faucetCooldownMs : 0 });
  });
  app.post('/api/me/faucet', async (req, res) => {
    const w = auth(req);
    if (!chain.faucet || !(chainMode === 'mock' || isTestNet)) throw new HttpError(404, 'Test tokens are only available on the test network');
    const u = accounts.byWallet(w);
    const key = u ? `u${u.id}` : w;
    const last = faucetLog.get(key) ?? u?.last_faucet ?? 0;
    if (Date.now() - last < config.faucetCooldownMs) throw new HttpError(429, 'You already claimed test tokens recently. Try again later.');
    const amount = BigInt(config.faucetAmount) * 10n ** BigInt(chain.decimals);
    await chain.faucet(w, amount);
    faucetLog.set(key, Date.now()); if (u) accounts.markFaucet(u.id);
    res.json({ ok: true, amountUi: svc.toUi(amount) });
  });
  // Some wallets only sign; the browser can't reach the public RPC, so the server sends the stake for them.
  app.post('/api/tx/send', async (req, res) => {
    const wallet = auth(req);
    const raw = String(req.body?.tx ?? '');
    if (!raw || raw.length > 2000) throw new HttpError(400, 'Bad transaction');
    let payer: string | undefined;
    try { payer = Transaction.from(Buffer.from(raw, 'base64')).feePayer?.toBase58(); } catch { throw new HttpError(400, 'Bad transaction'); }
    if (payer !== wallet) throw new HttpError(403, 'That transaction is not from your wallet');
    try { res.json({ signature: await chain.relay(raw) }); }
    catch (e) { throw new HttpError(502, `Solana rejected the transaction: ${(e as Error).message.slice(0, 160)}`); }
  });

  app.post('/api/me/withdraw', async (req, res) => {
    const w = auth(req);
    const u = accounts.verifyPassword(w, req.body?.password);
    const to = req.body?.to;
    if (!isWallet(to)) throw new HttpError(400, 'Enter a valid Solana address');
    const amt = Number(req.body?.amount);
    if (!Number.isFinite(amt) || amt <= 0) throw new HttpError(400, 'Enter an amount');
    if (amt < config.minWithdraw) throw new HttpError(400, `The minimum withdrawal is ${config.minWithdraw} ${extra.tokenSymbol}`);
    if (to === chain.vaultOwner || to === w) throw new HttpError(400, 'Choose a different destination address');
    if (accounts.withdrawalsSince(u.id, Date.now() - 864e5) >= config.maxWithdrawsPerDay) throw new HttpError(429, `You can make up to ${config.maxWithdrawsPerDay} withdrawals a day. Try again tomorrow.`);
    if ((await chain.vaultSol()) < config.minVaultSol) throw new HttpError(503, 'Withdrawals are paused for a few minutes while network fees are topped up.');
    const base = BigInt(Math.round(amt * 100)) * 10n ** BigInt(chain.decimals) / 100n;
    const bal = await chain.tokenBalance(w);
    if (base > bal) throw new HttpError(400, `You only have ${svc.toUi(bal)} ${extra.tokenSymbol}`);
    // The vault never pays to open token accounts for withdrawal addresses (that would drain its SOL).
    if (!(await chain.hasTokenAccount(to))) throw new HttpError(400, `That address has no ${extra.tokenSymbol} account yet. Withdraw to a wallet that already holds ${extra.tokenSymbol}, such as the one you bought it with.`);
    const sig = await chain.custodialTransfer(accounts.keypair(u), to, base, undefined, { createDest: false });
    accounts.logWithdrawal(u.id, to, base, sig);
    res.json({ ok: true, signature: sig });
  });
  app.post('/api/matches/:id/stake-ewallet', async (req, res) => {
    const w = auth(req);
    const u = accounts.byWallet(w);
    if (!u) throw new HttpError(400, 'This account uses an external wallet');
    res.json(await svc.stakeFromEwallet(req.params.id, w, accounts.keypair(u)));
  });
  app.get('/api/stats', (_req, res) => res.json(svc.stats()));
  app.get('/api/leaderboard', (_req, res) => res.json(svc.leaderboard()));

  app.post('/api/auth/nonce', (req, res) => {
    const { wallet } = req.body ?? {};
    if (!isWallet(wallet)) throw new HttpError(400, 'Invalid wallet address');
    const nonce = randomBytes(16).toString('hex');
    db.prepare('INSERT OR REPLACE INTO nonces (wallet, nonce, expires) VALUES (?, ?, ?)').run(wallet, nonce, Date.now() + 5 * 60_000);
    res.json({ message: signInMessage(wallet, nonce) });
  });
  app.post('/api/auth/verify', (req, res) => {
    const { wallet, signature } = req.body ?? {};
    if (!isWallet(wallet) || typeof signature !== 'string') throw new HttpError(400, 'Bad request');
    const row = db.prepare('SELECT nonce, expires FROM nonces WHERE wallet = ?').get(wallet) as { nonce: string; expires: number } | undefined;
    if (!row || row.expires < Date.now()) throw new HttpError(401, 'Sign-in expired, try again');
    const ok = nacl.sign.detached.verify(
      new TextEncoder().encode(signInMessage(wallet, row.nonce)),
      bs58.decode(signature),
      new PublicKey(wallet).toBytes(),
    );
    if (!ok) throw new HttpError(401, 'Signature check failed');
    db.prepare('DELETE FROM nonces WHERE wallet = ?').run(wallet);
    res.json(newSession(wallet));
  });
  if (chainMode === 'mock') {
    // Local testing only: sign in as any address without a wallet.
    app.post('/api/auth/dev', (req, res) => {
      const wallet = req.body?.wallet;
      if (!isWallet(wallet)) throw new HttpError(400, 'Invalid wallet address');
      res.json(newSession(wallet));
    });
  }

  app.get('/api/matches', (req, res) => res.json(svc.listOpen(walletOf(req))));
  app.get('/api/me/matches', (req, res) => res.json(svc.listMine(auth(req))));
  app.get('/api/me/payouts', (req, res) => {
    const w = auth(req);
    const rows = db.prepare(`SELECT id, match_id, amount, reason, status, signature, created_at FROM payouts WHERE wallet = ? ORDER BY id DESC LIMIT 50`).all(w) as any[];
    res.json(rows.map((r) => ({ ...r, amountUi: svc.toUi(BigInt(r.amount)) })));
  });
  app.get('/api/matches/:id', (req, res) => res.json(svc.get(req.params.id, walletOf(req))));
  app.post('/api/matches', (req, res) => res.json(svc.create(auth(req), Number(req.body?.stake))));
  app.post('/api/matches/:id/join', (req, res) => res.json(svc.join(req.params.id, auth(req))));
  app.post('/api/matches/:id/deposit-tx', async (req, res) => res.json(await svc.depositTx(req.params.id, auth(req))));
  app.post('/api/matches/:id/deposit', async (req, res) => res.json(await svc.confirmDeposit(req.params.id, auth(req), req.body?.signature)));
  app.post('/api/matches/:id/start', (req, res) => res.json(svc.startRun(req.params.id, auth(req))));
  app.post('/api/matches/:id/submit', (req, res) => res.json(svc.submitRun(req.params.id, auth(req), req.body?.runId, req.body?.inputs)));
  app.post('/api/matches/:id/cancel', (req, res) => res.json(svc.cancel(req.params.id, auth(req))));

  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found' }); });

  // Serve the built frontend in production
  const dist = resolve('dist');
  if (existsSync(dist)) {
    app.use(express.static(dist, { maxAge: '1h', index: 'index.html' }));
    app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  });
  return app;
}

/** Mainnet: hold a "starting" page until the vault has SOL for network fees. */
async function waitForVaultSol(vaultSecret: string) {
  const { Connection } = await import('@solana/web3.js');
  const { parseSecret } = await import('./chain.js');
  const conn = new Connection(config.rpcUrl, 'confirmed');
  const vault = parseSecret(vaultSecret).publicKey;
  let sol = 0;
  const holding = express();
  holding.use((_req, res) => { res.status(503).json({ error: 'Game server is starting up. Try again in a minute.' }); });
  const hold = holding.listen(config.port, '0.0.0.0');
  for (let i = 0; (sol = (await conn.getBalance(vault).catch(() => 0)) / 1e9) < config.minVaultSol; i++) {
    if (i % 6 === 0) console.log(`[mainnet] waiting for SOL in vault ${vault.toBase58()} (has ${sol}, needs ${config.minVaultSol}+)`);
    await new Promise((r) => setTimeout(r, 10_000));
  }
  console.log(`[mainnet] vault ${vault.toBase58()} has ${sol} SOL`);
  await new Promise<void>((r) => hold.close(() => r()));
}

async function main() {
  const db = openDb(config.dbPath);
  let mint = config.stakeMint, vaultSecret = config.vaultSecret;
  if (config.chainMode === 'solana' && isTestNet && (!mint || !vaultSecret)) {
    // Answer requests with a clear "starting up" message while the devnet vault gets funded.
    let waitingFor = '';
    const holding = express();
    holding.use((_req, res) => { res.status(503).json({ error: waitingFor ? `Game server is starting: waiting for devnet SOL in the vault (${waitingFor}).` : 'Game server is starting up. Try again in a minute.' }); });
    const holdServer = holding.listen(config.port, '0.0.0.0');
    const b = await bootstrapDevnet(config.rpcUrl, config.dataDir, (v) => { waitingFor = v; });
    await new Promise<void>((r) => holdServer.close(() => r()));
    mint = mint || b.mint; vaultSecret = vaultSecret || b.vaultSecret;
  }
  if (config.chainMode === 'solana' && !isTestNet) await waitForVaultSol(vaultSecret);
  const chain: Chain = config.chainMode === 'solana'
    ? await createSolanaChain({ rpcUrl: config.rpcUrl, mint, vaultSecret, maxDepositAgeMs: config.depositMaxAgeMs, allowFaucet: isTestNet })
    : createMockChain();
  const accounts = createAccounts(db, loadEncKey(config.walletEncKey, pjoin(config.dataDir, 'wallet-enc.key'), isTestNet || config.chainMode === 'mock'));
  const svc = createService(db, chain, config);
  const app = createApp(db, svc, chain, accounts, { tokenSymbol: config.tokenSymbol, cluster: config.cluster, rpcUrl: config.rpcUrl });

  let busy = false, lastSolWarn = 0;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      svc.sweep();
      const sol = await chain.vaultSol().catch(() => 1);
      if (sol < config.minVaultSol) {
        if (Date.now() - lastSolWarn > 600_000) { console.warn(`[vault] LOW SOL: ${sol} SOL. Payouts are paused until you top up ${chain.vaultOwner}.`); lastSolWarn = Date.now(); }
      } else await svc.processPayouts();
    } catch (e) { console.error('[worker]', e); } finally { busy = false; }
  }, 4000);

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`Rune Rush Duel API on http://localhost:${config.port}  (chain: ${chain.mode}, mint: ${chain.mint}, vault: ${chain.vaultOwner})`);
    if (chain.mode === 'mock') console.log('MOCK MODE: no real tokens move. Set CHAIN_MODE=solana for devnet/mainnet.');
  });
}

if (process.argv[1] && resolve(process.argv[1]).endsWith(join('server', 'index.ts'))) {
  main().catch((e) => { console.error(e); process.exit(1); });
}

// Railway stops the old container with SIGTERM on every deploy: exit cleanly so it isn't reported as a crash.
// Payouts are safe to interrupt: each one stores its signature before broadcasting and is re-checked on start.
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => { console.log(`[shutdown] ${sig}, exiting cleanly`); process.exit(0); });

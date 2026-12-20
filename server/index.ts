import express, { type NextFunction, type Request, type Response } from 'express';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { PublicKey } from '@solana/web3.js';
import { config } from './config.js';
import { openDb } from './db.js';
import { createMockChain, createSolanaChain, type Chain } from './chain.js';
import { createService, HttpError, type Service } from './service.js';
import type { DatabaseSync } from 'node:sqlite';

export function signInMessage(wallet: string, nonce: string) {
  return `Sign in to Rune Rush Duel\n\nWallet: ${wallet}\nNonce: ${nonce}\n\nThis signature is free and does not move any funds.`;
}

export function createApp(db: DatabaseSync, svc: Service, chainMode: 'mock' | 'solana', extra: { tokenSymbol: string; cluster: string; rpcUrl: string }) {
  const app = express();
  app.disable('x-powered-by');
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
    const k = req.ip ?? 'x';
    const t = Date.now();
    const h = hits.get(k);
    if (!h || h.reset < t) hits.set(k, { n: 1, reset: t + 60_000 });
    else if (++h.n > 240) return void res.status(429).json({ error: 'Too many requests' });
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
  const isWallet = (w: unknown): w is string => {
    try { return typeof w === 'string' && new PublicKey(w).toBase58() === w; } catch { return false; }
  };
  const newSession = (wallet: string) => {
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token, wallet, expires) VALUES (?, ?, ?)').run(token, wallet, Date.now() + 7 * 864e5);
    return { token, wallet };
  };

  app.get('/api/config', (_req, res) => {
    res.json({ ...svc.config(), symbol: extra.tokenSymbol, cluster: extra.cluster, rpcUrl: extra.rpcUrl });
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

async function main() {
  const db = openDb(config.dbPath);
  const chain: Chain = config.chainMode === 'solana'
    ? await createSolanaChain({ rpcUrl: config.rpcUrl, mint: config.stakeMint, vaultSecret: config.vaultSecret, maxDepositAgeMs: config.depositMaxAgeMs })
    : createMockChain();
  const svc = createService(db, chain, config);
  const app = createApp(db, svc, chain.mode, { tokenSymbol: config.tokenSymbol, cluster: config.cluster, rpcUrl: config.rpcUrl });

  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try { svc.sweep(); await svc.processPayouts(); } catch (e) { console.error('[worker]', e); } finally { busy = false; }
  }, 4000);

  app.listen(config.port, () => {
    console.log(`Rune Rush Duel API on http://localhost:${config.port}  (chain: ${chain.mode}, mint: ${chain.mint}, vault: ${chain.vaultOwner})`);
    if (chain.mode === 'mock') console.log('MOCK MODE: no real tokens move. Set CHAIN_MODE=solana for devnet/mainnet.');
  });
}

if (process.argv[1] && resolve(process.argv[1]).endsWith(join('server', 'index.ts'))) {
  main().catch((e) => { console.error(e); process.exit(1); });
}

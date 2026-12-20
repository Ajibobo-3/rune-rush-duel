// Email accounts with a built-in (custodial) Solana e-wallet.
// The wallet's secret key is encrypted with AES-256-GCM using WALLET_ENC_KEY
// (or a key file kept next to the database). Passwords are hashed with scrypt.
import type { DatabaseSync } from 'node:sqlite';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Keypair } from '@solana/web3.js';
import { HttpError } from './service.js';

export interface UserRow { id: number; email: string; pass_hash: string; wallet: string; enc_secret: string; created_at: number; last_faucet: number | null }

export function loadEncKey(hexFromEnv: string, keyFile: string, allowGenerate = true): Buffer {
  if (hexFromEnv) {
    const k = Buffer.from(hexFromEnv, 'hex');
    if (k.length !== 32) throw new Error('WALLET_ENC_KEY must be 64 hex characters');
    return k;
  }
  if (existsSync(keyFile)) return Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'hex');
  if (!allowGenerate) throw new Error('WALLET_ENC_KEY is required');
  mkdirSync(dirname(keyFile), { recursive: true });
  const k = randomBytes(32);
  writeFileSync(keyFile, k.toString('hex'), { mode: 0o600 });
  console.warn(`Generated a wallet encryption key at ${keyFile}. Back it up: without it, e-wallets can't be recovered.`);
  return k;
}

function encrypt(key: Buffer, data: Uint8Array): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
function decrypt(key: Buffer, blob: string): Uint8Array {
  const b = Buffer.from(blob, 'base64');
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return new Uint8Array(Buffer.concat([d.update(b.subarray(28)), d.final()]));
}
function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex')}`;
}
function checkPassword(pw: string, stored: string): boolean {
  const [, saltHex, hashHex] = stored.split('$');
  const got = scryptSync(pw, Buffer.from(saltHex, 'hex'), 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(hashHex, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

export function createAccounts(db: DatabaseSync, encKey: Buffer) {
  db.exec(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL,
    wallet TEXT NOT NULL UNIQUE, enc_secret TEXT NOT NULL, created_at INTEGER NOT NULL, last_faucet INTEGER);
    CREATE TABLE IF NOT EXISTS withdrawals (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, to_addr TEXT NOT NULL,
      amount TEXT NOT NULL, signature TEXT, created_at INTEGER NOT NULL);`);
  const byEmail = (e: string) => db.prepare('SELECT * FROM users WHERE email = ?').get(e) as UserRow | undefined;
  const byWallet = (w: string) => db.prepare('SELECT * FROM users WHERE wallet = ?').get(w) as UserRow | undefined;

  return {
    signup(emailRaw: unknown, password: unknown): UserRow {
      const email = String(emailRaw ?? '').trim().toLowerCase();
      if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
      if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw new HttpError(400, 'Password must be at least 8 characters');
      if (byEmail(email)) throw new HttpError(409, 'An account with this email already exists. Log in instead.');
      const kp = Keypair.generate();
      db.prepare('INSERT INTO users (email, pass_hash, wallet, enc_secret, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(email, hashPassword(password), kp.publicKey.toBase58(), encrypt(encKey, kp.secretKey), Date.now());
      return byEmail(email)!;
    },
    login(emailRaw: unknown, password: unknown): UserRow {
      const email = String(emailRaw ?? '').trim().toLowerCase();
      const u = byEmail(email);
      if (!u || typeof password !== 'string' || !checkPassword(password, u.pass_hash)) throw new HttpError(401, 'Wrong email or password');
      return u;
    },
    verifyPassword(wallet: string, password: unknown) {
      const u = byWallet(wallet);
      if (!u || typeof password !== 'string' || !checkPassword(password, u.pass_hash)) throw new HttpError(401, 'Wrong password');
      return u;
    },
    byWallet,
    keypair(u: UserRow): Keypair { return Keypair.fromSecretKey(decrypt(encKey, u.enc_secret)); },
    withdrawalsSince(userId: number, since: number): number {
      return (db.prepare('SELECT COUNT(*) AS n FROM withdrawals WHERE user_id = ? AND created_at > ?').get(userId, since) as { n: number }).n;
    },
    logWithdrawal(userId: number, to: string, amount: bigint, sig: string) {
      db.prepare('INSERT INTO withdrawals (user_id, to_addr, amount, signature, created_at) VALUES (?, ?, ?, ?, ?)').run(userId, to, amount.toString(), sig, Date.now());
    },
    markFaucet(id: number) { db.prepare('UPDATE users SET last_faucet = ? WHERE id = ?').run(Date.now(), id); },
  };
}
export type Accounts = ReturnType<typeof createAccounts>;

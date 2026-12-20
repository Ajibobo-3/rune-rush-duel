import { api, session, type Config } from './api.js';

interface Provider {
  publicKey?: { toString(): string } | null;
  connect(): Promise<{ publicKey: { toString(): string } } | void>;
  disconnect?(): Promise<void>;
  signMessage(msg: Uint8Array, enc?: string): Promise<{ signature: Uint8Array } | Uint8Array>;
  signAndSendTransaction?(tx: unknown): Promise<{ signature: string }>;
  signTransaction?(tx: unknown): Promise<any>;
}

export function getProvider(): Provider | null {
  const w = window as any;
  return w.phantom?.solana ?? w.solflare ?? w.backpack ?? w.solana ?? null;
}

async function b58(bytes: Uint8Array) { const { default: bs58 } = await import('bs58'); return bs58.encode(bytes); }

function randomAddress(): Promise<string> { return b58(crypto.getRandomValues(new Uint8Array(32))); }

/** Connect a wallet and sign in. In demo (mock) mode, creates a throwaway demo identity. */
export async function signIn(cfg: Config): Promise<string> {
  if (cfg.mode === 'mock') {
    const demo = session.wallet || (await randomAddress());
    const r = await api<{ token: string; wallet: string }>('/api/auth/dev', { wallet: demo });
    session.set(r.token, r.wallet);
    return r.wallet;
  }
  const p = getProvider();
  if (!p) {
    window.open('https://phantom.app/', '_blank');
    throw new Error('No Solana wallet found. Install Phantom or Solflare, then reload.');
  }
  const c = await p.connect();
  const address = (c && 'publicKey' in c ? c.publicKey : p.publicKey)!.toString();
  const { message } = await api<{ message: string }>('/api/auth/nonce', { wallet: address });
  const signed = await p.signMessage(new TextEncoder().encode(message), 'utf8');
  const sigBytes = signed instanceof Uint8Array ? signed : signed.signature;
  const r = await api<{ token: string; wallet: string }>('/api/auth/verify', { wallet: address, signature: await b58(sigBytes) });
  session.set(r.token, r.wallet);
  return r.wallet;
}

/** Ask the wallet to send the stake to the vault. Returns the transaction signature. */
export async function sendStake(cfg: Config, matchId: string): Promise<string> {
  if (cfg.mode === 'mock') return 'mock:' + (await randomAddress());
  await import('./polyfill.js');
  const { Transaction, Connection } = await import('@solana/web3.js');
  const { tx } = await api<{ tx: string }>(`/api/matches/${matchId}/deposit-tx`, {});
  const t = Transaction.from(Uint8Array.from(atob(tx), (c) => c.charCodeAt(0)));
  const p = getProvider();
  if (!p) throw new Error('Wallet not found');
  if (p.signAndSendTransaction) {
    const { signature } = await p.signAndSendTransaction(t);
    return signature;
  }
  const signed = await p.signTransaction!(t);
  const conn = new Connection(cfg.rpcUrl, 'confirmed');
  return conn.sendRawTransaction(signed.serialize());
}

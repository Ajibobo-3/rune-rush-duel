// Wallet connections: any Solana wallet that implements the Wallet Standard
// (Phantom, MetaMask, Solflare, Backpack...) plus email accounts with a
// built-in e-wallet created by the server.
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import { api, session, ApiError, type Config } from './api.js';

export interface WalletOption { name: string; icon: string; wallet: Wallet | null; installUrl?: string }

const KNOWN = [
  { name: 'Phantom', installUrl: 'https://phantom.com/download' },
  { name: 'MetaMask', installUrl: 'https://metamask.io/download' },
];

function isSolanaWallet(w: Wallet) {
  const f = w.features as Record<string, unknown>;
  return 'standard:connect' in f && ('solana:signAndSendTransaction' in f || 'solana:signTransaction' in f)
    && 'solana:signMessage' in f && w.chains.some((c) => c.startsWith('solana:'));
}

export function listWallets(): WalletOption[] {
  const found = getWallets().get().filter(isSolanaWallet);
  const opts: WalletOption[] = found.map((w) => ({ name: w.name, icon: w.icon, wallet: w }));
  for (const k of KNOWN) {
    if (!opts.some((o) => o.name.toLowerCase().includes(k.name.toLowerCase()))) opts.push({ name: k.name, icon: '', wallet: null, installUrl: k.installUrl });
  }
  // Phantom and MetaMask first
  const rank = (n: string) => (/phantom/i.test(n) ? 0 : /metamask/i.test(n) ? 1 : 2);
  return opts.sort((a, b) => rank(a.name) - rank(b.name));
}

/** Calls back when a wallet extension registers after page load. */
export function onWalletsChanged(cb: () => void): () => void {
  const w = getWallets();
  const a = w.on('register', cb), b = w.on('unregister', cb);
  return () => { a(); b(); };
}

let active: { wallet: Wallet; account: WalletAccount } | null = null;

const bs58 = async () => (await import('bs58')).default;
const chainFor = (cfg: Config) => (cfg.cluster === 'mainnet-beta' ? 'solana:mainnet' : `solana:${cfg.cluster}`);

async function connect(wallet: Wallet, silent = false): Promise<WalletAccount> {
  const f = wallet.features as any;
  const res = await f['standard:connect'].connect(silent ? { silent: true } : undefined);
  const accounts: readonly WalletAccount[] = res?.accounts?.length ? res.accounts : wallet.accounts;
  const acc = accounts.find((a) => a.chains.some((c) => c.startsWith('solana:'))) ?? accounts[0];
  if (!acc) throw new Error(`${wallet.name} didn't share a Solana account`);
  active = { wallet, account: acc };
  return acc;
}

/** Connect an external wallet and prove ownership by signing a free message. */
export async function signInWithWallet(opt: WalletOption): Promise<string> {
  if (!opt.wallet) { window.open(opt.installUrl, '_blank', 'noopener'); throw new Error(`${opt.name} isn't installed in this browser. Install it, then reload this page.`); }
  const acc = await connect(opt.wallet);
  const { message } = await api<{ message: string }>('/api/auth/nonce', { wallet: acc.address });
  const f = opt.wallet.features as any;
  const [out] = await f['solana:signMessage'].signMessage({ account: acc, message: new TextEncoder().encode(message) });
  const r = await api<{ token: string; wallet: string }>('/api/auth/verify', { wallet: acc.address, signature: (await bs58()).encode(out.signature) });
  session.set(r.token, r.wallet, 'external', '', opt.wallet.name);
  return r.wallet;
}

export async function signUpEmail(email: string, password: string) {
  const r = await api<{ token: string; wallet: string; email: string }>('/api/auth/signup', { email, password });
  session.set(r.token, r.wallet, 'ewallet', r.email);
  return r.wallet;
}
export async function logInEmail(email: string, password: string) {
  const r = await api<{ token: string; wallet: string; email: string }>('/api/auth/login', { email, password });
  session.set(r.token, r.wallet, 'ewallet', r.email);
  return r.wallet;
}

/** Re-attach to the external wallet after a page reload. */
async function ensureActive(): Promise<{ wallet: Wallet; account: WalletAccount }> {
  if (active && active.account.address === session.wallet) return active;
  const w = getWallets().get().filter(isSolanaWallet).find((x) => x.name === session.walletName)
    ?? getWallets().get().filter(isSolanaWallet).find((x) => x.accounts.some((a) => a.address === session.wallet));
  if (!w) throw new Error(`Open ${session.walletName || 'your wallet'} to continue. It isn't available in this browser right now.`);
  let acc: WalletAccount;
  try { acc = await connect(w, true); } catch { acc = await connect(w); }
  if (acc.address !== session.wallet) throw new Error(`Switch ${w.name} to the account you signed in with (${session.wallet.slice(0, 4)}…${session.wallet.slice(-4)}).`);
  return active!;
}

/** Stake on a duel. E-wallet: the server signs. External wallet: the wallet signs and sends. Resolves when the stake is confirmed. */
export async function stake(cfg: Config, matchId: string, onStatus: (s: string) => void): Promise<void> {
  if (session.kind === 'ewallet') {
    onStatus('Sending your stake from your e-wallet…');
    await api(`/api/matches/${matchId}/stake-ewallet`, {});
    return;
  }
  const pendingKey = `rr_stake_${matchId}`;
  let pendingSig = '';
  try { pendingSig = localStorage.getItem(pendingKey) ?? ''; } catch {}
  if (pendingSig) { onStatus('Finishing your earlier stake…'); await confirmStake(matchId, pendingSig, pendingKey); return; }
  const { wallet, account } = await ensureActive();
  const { tx } = await api<{ tx: string }>(`/api/matches/${matchId}/deposit-tx`, {});
  const bytes = Uint8Array.from(atob(tx), (c) => c.charCodeAt(0));
  onStatus(`Approve the stake in ${wallet.name}…`);
  const f = wallet.features as any;
  let sig: string;
  if (f['solana:signAndSendTransaction']) {
    const [out] = await f['solana:signAndSendTransaction'].signAndSendTransaction({ account, chain: chainFor(cfg), transaction: bytes });
    sig = (await bs58()).encode(out.signature);
  } else {
    const [out] = await f['solana:signTransaction'].signTransaction({ account, chain: chainFor(cfg), transaction: bytes });
    let bin = ''; (out.signedTransaction as Uint8Array).forEach((b: number) => (bin += String.fromCharCode(b)));
    ({ signature: sig } = await api<{ signature: string }>('/api/tx/send', { tx: btoa(bin) }));
  }
  try { localStorage.setItem(pendingKey, sig); } catch {}
  onStatus('Stake sent, confirming on-chain…');
  await confirmStake(matchId, sig, pendingKey);
}

async function confirmStake(matchId: string, sig: string, pendingKey: string) {
  for (let i = 0; i < 45; i++) {
    try { await api(`/api/matches/${matchId}/deposit`, { signature: sig }); try { localStorage.removeItem(pendingKey); } catch {} return; }
    catch (e) {
      if (e instanceof ApiError && (e.status === 425 || e.status >= 500)) { await new Promise((r) => setTimeout(r, 2000)); continue; }
      if (e instanceof ApiError && e.status === 409 && /already used/.test(e.message)) { try { localStorage.removeItem(pendingKey); } catch {} return; }
      if (e instanceof ApiError && e.status === 400) { try { localStorage.removeItem(pendingKey); } catch {} }
      throw e;
    }
  }
  throw new Error('Your stake is still confirming. Refresh this page in a minute and press Stake again: it will finish the same payment, not charge you twice.');
}

export async function disconnect() {
  try { const f = active?.wallet.features as any; await f?.['standard:disconnect']?.disconnect(); } catch {}
  active = null;
  session.clear();
}

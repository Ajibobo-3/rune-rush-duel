const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';

const ls = { get: (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} }, del: (k: string) => { try { localStorage.removeItem(k); } catch {} } };
let token = ls.get('rr_token');
let wallet = ls.get('rr_wallet');
let kind = (ls.get('rr_kind') || 'external') as 'ewallet' | 'external';
let email = ls.get('rr_email');
let walletName = ls.get('rr_wallet_name');

export const session = {
  get token() { return token; },
  get wallet() { return wallet; },
  get kind() { return kind; },
  get email() { return email; },
  get walletName() { return walletName; },
  set(t: string, w: string, k: 'ewallet' | 'external' = 'external', e = '', name = '') {
    token = t; wallet = w; kind = k; email = e; walletName = name;
    ls.set('rr_token', t); ls.set('rr_wallet', w); ls.set('rr_kind', k); ls.set('rr_email', e); ls.set('rr_wallet_name', name);
  },
  clear() { token = ''; wallet = ''; email = ''; walletName = ''; for (const k of ['rr_token', 'rr_wallet', 'rr_kind', 'rr_email', 'rr_wallet_name']) ls.del(k); },
};

export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }

export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(API_BASE + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) session.clear();
    throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export interface Config { mode: 'mock' | 'solana'; mint: string; decimals: number; vault: string; feeBps: number; minStake: number; maxStake: number; runSeconds: number; symbol: string; cluster: string; rpcUrl: string; faucet: boolean; faucetAmount: number; minWithdraw: number }
export interface Me { wallet: string; kind: 'ewallet' | 'external'; email: string | null; balance: string; balanceUi: string; faucetReadyAt: number }
export interface Match {
  id: string; creator: string; opponent: string | null; state: string; stake: string; stakeUi: string;
  createdAt: number; settledAt: number | null; winner: string | null; prize: string | null; prizeUi: string | null;
  creatorScore: number | null; opponentScore: number | null; reservedUntil: number | null; expiresAt: number | null;
}
export interface Stats { settledMatches: number; volumeUi: string; paidOutUi: string; biggestWinUi: string; openMatches: number; recent: { id: string; winner: string; prizeUi: string; score: number; at: number }[] }

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';

let token = localStorage.getItem('rr_token') ?? '';
let wallet = localStorage.getItem('rr_wallet') ?? '';

export const session = {
  get token() { return token; },
  get wallet() { return wallet; },
  set(t: string, w: string) { token = t; wallet = w; localStorage.setItem('rr_token', t); localStorage.setItem('rr_wallet', w); },
  clear() { token = ''; wallet = ''; localStorage.removeItem('rr_token'); localStorage.removeItem('rr_wallet'); },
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

export interface Config { mode: 'mock' | 'solana'; mint: string; decimals: number; vault: string; feeBps: number; minStake: number; maxStake: number; runSeconds: number; symbol: string; cluster: string; rpcUrl: string }
export interface Match {
  id: string; creator: string; opponent: string | null; state: string; stake: string; stakeUi: string;
  createdAt: number; settledAt: number | null; winner: string | null; prize: string | null; prizeUi: string | null;
  creatorScore: number | null; opponentScore: number | null; reservedUntil: number | null; expiresAt: number | null;
}
export interface Stats { settledMatches: number; volumeUi: string; paidOutUi: string; biggestWinUi: string; openMatches: number; recent: { id: string; winner: string; prizeUi: string; score: number; at: number }[] }

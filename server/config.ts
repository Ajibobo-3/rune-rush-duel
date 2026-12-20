import 'dotenv/config';

function num(name: string, def: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`Invalid number for ${name}`);
  return n;
}

export const config = {
  port: num('PORT', 8787),
  chainMode: (process.env.CHAIN_MODE ?? 'mock') as 'mock' | 'solana',
  rpcUrl: process.env.RPC_URL ?? 'https://api.devnet.solana.com',
  cluster: process.env.CLUSTER ?? 'devnet',
  /** SPL mint players stake. Real ETCHY on mainnet: GM8EysYT8NRSsoULdeYShbRsUdhoUoiB9EN4eW3YETCH */
  stakeMint: process.env.STAKE_MINT ?? '',
  tokenSymbol: process.env.TOKEN_SYMBOL ?? 'ETCHY',
  /** Vault keypair: base58 secret key or JSON byte array. Holds all stakes. Keep secret. */
  vaultSecret: process.env.VAULT_SECRET ?? '',
  feeBps: num('FEE_BPS', 500), // 5% of the pot
  minStake: num('MIN_STAKE', 100), // whole tokens
  maxStake: num('MAX_STAKE', 1_000_000),
  dataDir: process.env.DATA_DIR ?? 'data',
  dbPath: process.env.DB_PATH ?? `${process.env.DATA_DIR ?? 'data'}/rune-rush.db`,
  walletEncKey: process.env.WALLET_ENC_KEY ?? '',
  faucetAmount: num('FAUCET_AMOUNT', 10_000),
  faucetCooldownMs: num('FAUCET_COOLDOWN_HOURS', 6) * 3600_000,
  openMatchTtlMs: num('OPEN_MATCH_TTL_HOURS', 24) * 3600_000,
  reserveTtlMs: num('RESERVE_TTL_MINUTES', 5) * 60_000,
  runGraceMs: num('RUN_GRACE_SECONDS', 60) * 1000,
  depositMaxAgeMs: num('DEPOSIT_MAX_AGE_MINUTES', 30) * 60_000,
  corsOrigin: process.env.CORS_ORIGIN ?? '',
};

if (config.feeBps < 0 || config.feeBps > 2000) throw new Error('FEE_BPS must be between 0 and 2000');
export const isTestNet = config.cluster !== 'mainnet-beta';
if (config.chainMode === 'solana' && !isTestNet && (!config.stakeMint || !config.vaultSecret)) {
  throw new Error('On mainnet, CHAIN_MODE=solana needs STAKE_MINT and VAULT_SECRET.');
}

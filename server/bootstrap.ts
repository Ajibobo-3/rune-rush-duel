// Devnet bootstrap: on first start with no vault configured, create a vault
// wallet, fund it with devnet SOL, create a test "ETCHY" mint and the vault's
// token account, and remember them in the data folder. Never used on mainnet.
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { createMint, getOrCreateAssociatedTokenAccount } from '@solana/spl-token';
import bs58 from 'bs58';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export async function bootstrapDevnet(rpcUrl: string, dataDir: string): Promise<{ vaultSecret: string; mint: string }> {
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, 'devnet-setup.json');
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as { vaultSecret: string; mint?: string } : null;
  const vault = saved ? Keypair.fromSecretKey(bs58.decode(saved.vaultSecret)) : Keypair.generate();
  const vaultSecret = bs58.encode(vault.secretKey);
  if (!saved) writeFileSync(file, JSON.stringify({ vaultSecret }), { mode: 0o600 });
  const conn = new Connection(rpcUrl, 'confirmed');
  console.log(`[devnet] vault ${vault.publicKey.toBase58()}`);

  let sol = await conn.getBalance(vault.publicKey);
  for (let i = 0; sol < 0.5 * LAMPORTS_PER_SOL && i < 4; i++) {
    try {
      const sig = await conn.requestAirdrop(vault.publicKey, LAMPORTS_PER_SOL);
      await conn.confirmTransaction(sig, 'confirmed');
    } catch (e) { console.warn('[devnet] airdrop failed:', (e as Error).message); await new Promise((r) => setTimeout(r, 4000)); }
    sol = await conn.getBalance(vault.publicKey);
  }
  if (sol < 0.05 * LAMPORTS_PER_SOL) {
    throw new Error(`[devnet] The vault needs devnet SOL. Send some to ${vault.publicKey.toBase58()} at https://faucet.solana.com, then restart.`);
  }
  let mint = saved?.mint;
  if (!mint) {
    mint = (await createMint(conn, vault, vault.publicKey, null, 6)).toBase58();
    writeFileSync(file, JSON.stringify({ vaultSecret, mint }), { mode: 0o600 });
    console.log(`[devnet] created test mint ${mint}`);
  }
  await getOrCreateAssociatedTokenAccount(conn, vault, new PublicKey(mint), vault.publicKey);
  return { vaultSecret, mint };
}

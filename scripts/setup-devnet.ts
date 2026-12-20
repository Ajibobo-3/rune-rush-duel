// Creates a vault wallet, a test "ETCHY" mint on devnet, the vault's token account,
// and prints the .env lines. Usage: npm run setup:devnet [-- <your wallet address to fund>]
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from '@solana/spl-token';
import bs58 from 'bs58';

const conn = new Connection(process.env.RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed');
const vault = Keypair.generate();
console.log('Requesting devnet SOL for the vault (if this fails, fund it at https://faucet.solana.com)…');
await conn.confirmTransaction(await conn.requestAirdrop(vault.publicKey, 2 * LAMPORTS_PER_SOL));
const mint = await createMint(conn, vault, vault.publicKey, null, 6);
await getOrCreateAssociatedTokenAccount(conn, vault, mint, vault.publicKey);
for (const w of process.argv.slice(2)) {
  const ata = await getOrCreateAssociatedTokenAccount(conn, vault, mint, new PublicKey(w));
  await mintTo(conn, vault, mint, ata.address, vault, 1_000_000n * 10n ** 6n);
  console.log(`Minted 1,000,000 test tokens to ${w}`);
}
console.log(`\nAdd to .env:\nCHAIN_MODE=solana\nCLUSTER=devnet\nRPC_URL=https://api.devnet.solana.com\nSTAKE_MINT=${mint.toBase58()}\nVAULT_SECRET=${bs58.encode(vault.secretKey)}\n`);
console.log(`Vault address (keep ~0.1 SOL in it for payout fees): ${vault.publicKey.toBase58()}`);

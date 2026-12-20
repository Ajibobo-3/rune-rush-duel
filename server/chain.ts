import {
  ComputeBudgetProgram, Connection, Keypair, PublicKey, Transaction, TransactionInstruction,
  type ParsedInstruction, type PartiallyDecodedInstruction,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction, createMintToInstruction, getAssociatedTokenAddressSync, getMint,
} from '@solana/spl-token';
import bs58 from 'bs58';
import { randomBytes } from 'node:crypto';

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

export type VerifyResult = { ok: true } | { ok: false; reason: string; retryable?: boolean };
export type SigStatus = 'confirmed' | 'pending' | 'expired' | 'failed';
export interface PreparedPayout { signature: string; rawTx: string; lastValidBlockHeight: number }

export interface Chain {
  mode: 'mock' | 'solana';
  mint: string;
  decimals: number;
  vaultOwner: string;
  verifyDeposit(sig: string, wallet: string, amount: bigint, memo: string): Promise<VerifyResult>;
  buildDepositTx(wallet: string, amount: bigint, memo: string): Promise<string>;
  preparePayout(to: string, amount: bigint): Promise<PreparedPayout>;
  broadcast(rawTx: string): Promise<void>;
  /** Send a transaction a player's wallet already signed (for wallets that sign but don't send). Returns its signature. */
  relay(rawTx: string): Promise<string>;
  checkSignature(sig: string, lastValidBlockHeight: number): Promise<SigStatus>;
  /** Move tokens out of a custodial (e-wallet) account. The vault pays the network fee. Returns the confirmed signature. */
  custodialTransfer(from: Keypair, to: string, amount: bigint, memo?: string, opts?: { createDest?: boolean }): Promise<string>;
  /** True if the wallet already has a token account for the stake token. */
  hasTokenAccount(owner: string): Promise<boolean>;
  tokenBalance(owner: string): Promise<bigint>;
  /** Vault SOL balance in SOL (pays network fees). */
  vaultSol(): Promise<number>;
  /** Test networks only: mint test tokens to a wallet. */
  faucet?(owner: string, amount: bigint): Promise<string>;
}

export function parseSecret(secret: string): Keypair {
  const s = secret.trim();
  const bytes = s.startsWith('[') ? Uint8Array.from(JSON.parse(s)) : bs58.decode(s);
  return Keypair.fromSecretKey(bytes);
}

// ---------------------------------------------------------------- Solana
export async function createSolanaChain(opts: {
  rpcUrl: string; mint: string; vaultSecret: string; maxDepositAgeMs: number; allowFaucet?: boolean;
}): Promise<Chain> {
  const conn = new Connection(opts.rpcUrl, 'confirmed');
  const vault = parseSecret(opts.vaultSecret);
  const mint = new PublicKey(opts.mint);
  const mintAcc = await conn.getAccountInfo(mint);
  if (!mintAcc) throw new Error(`Mint ${opts.mint} not found on ${opts.rpcUrl}`);
  const programId = mintAcc.owner; // Token or Token-2022
  const mintInfo = await getMint(conn, mint, 'confirmed', programId);
  const decimals = mintInfo.decimals;
  const vaultAta = getAssociatedTokenAddressSync(mint, vault.publicKey, false, programId);
  if (!(await conn.getAccountInfo(vaultAta))) {
    // First start: create the vault's token account (needs a little SOL in the vault).
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
    const t = new Transaction({ feePayer: vault.publicKey, blockhash, lastValidBlockHeight });
    t.add(createAssociatedTokenAccountIdempotentInstruction(vault.publicKey, vaultAta, vault.publicKey, mint, programId));
    t.sign(vault);
    const sig = await conn.sendRawTransaction(t.serialize());
    await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
    console.log(`Created vault token account ${vaultAta.toBase58()}`);
  }
  // Keep network fees tiny: ~100k compute units at 1,000 micro-lamports = 100 lamports of priority fee per tx.
  const priorityFee = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 });
  const cuLimit = ComputeBudgetProgram.setComputeUnitLimit({ units: 100_000 });

  const isParsed = (ix: ParsedInstruction | PartiallyDecodedInstruction): ix is ParsedInstruction => 'parsed' in ix;

  return {
    mode: 'solana',
    mint: mint.toBase58(),
    decimals,
    vaultOwner: vault.publicKey.toBase58(),

    async buildDepositTx(wallet, amount, memo) {
      const owner = new PublicKey(wallet);
      const source = getAssociatedTokenAddressSync(mint, owner, false, programId);
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
      const t = new Transaction({ feePayer: owner, blockhash, lastValidBlockHeight });
      t.add(cuLimit, priorityFee);
      t.add(createTransferCheckedInstruction(source, mint, vaultAta, owner, amount, decimals, [], programId));
      t.add(new TransactionInstruction({
        programId: MEMO_PROGRAM_ID,
        keys: [{ pubkey: owner, isSigner: true, isWritable: false }],
        data: Buffer.from(memo, 'utf8'),
      }));
      return t.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64');
    },

    async verifyDeposit(sig, wallet, amount, memo) {
      const ptx = await conn.getParsedTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
      if (!ptx) return { ok: false, reason: 'Transaction not found yet', retryable: true };
      if (ptx.meta?.err) return { ok: false, reason: 'Transaction failed on-chain' };
      if (ptx.blockTime && Date.now() - ptx.blockTime * 1000 > opts.maxDepositAgeMs) {
        return { ok: false, reason: 'Transaction is too old' };
      }
      const signer = ptx.transaction.message.accountKeys.find((k) => k.pubkey.toBase58() === wallet);
      if (!signer?.signer) return { ok: false, reason: 'Wallet did not sign this transaction' };

      const ixs = ptx.transaction.message.instructions;
      const memoOk = ixs.some((ix) => isParsed(ix) && ix.programId.equals(MEMO_PROGRAM_ID) && ix.parsed === memo);
      if (!memoOk) return { ok: false, reason: 'Memo does not match this match' };

      const want = amount.toString();
      const transferOk = ixs.some((ix) => {
        if (!isParsed(ix) || !ix.programId.equals(programId)) return false;
        const p = ix.parsed as { type?: string; info?: Record<string, any> };
        if (p.type !== 'transferChecked' || !p.info) return false;
        return p.info.mint === mint.toBase58()
          && p.info.destination === vaultAta.toBase58()
          && p.info.authority === wallet
          && p.info.tokenAmount?.amount === want;
      });
      if (!transferOk) return { ok: false, reason: 'No matching stake transfer to the vault found' };
      return { ok: true };
    },

    async preparePayout(to, amount) {
      const owner = new PublicKey(to);
      const dest = getAssociatedTokenAddressSync(mint, owner, true, programId);
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
      const t = new Transaction({ feePayer: vault.publicKey, blockhash, lastValidBlockHeight });
      t.add(cuLimit, priorityFee);
      t.add(createAssociatedTokenAccountIdempotentInstruction(vault.publicKey, dest, owner, mint, programId));
      t.add(createTransferCheckedInstruction(vaultAta, mint, dest, vault.publicKey, amount, decimals, [], programId));
      t.sign(vault);
      return {
        signature: bs58.encode(t.signature!),
        rawTx: t.serialize().toString('base64'),
        lastValidBlockHeight,
      };
    },

    async broadcast(rawTx) {
      await conn.sendRawTransaction(Buffer.from(rawTx, 'base64'), { skipPreflight: false, maxRetries: 5 });
    },

    async relay(rawTx) {
      return conn.sendRawTransaction(Buffer.from(rawTx, 'base64'), { skipPreflight: false, maxRetries: 5 });
    },

    async hasTokenAccount(owner) {
      return !!(await conn.getAccountInfo(getAssociatedTokenAddressSync(mint, new PublicKey(owner), true, programId)));
    },

    async custodialTransfer(from, to, amount, memo, opts) {
      const toOwner = new PublicKey(to);
      const src = getAssociatedTokenAddressSync(mint, from.publicKey, false, programId);
      const dest = getAssociatedTokenAddressSync(mint, toOwner, true, programId);
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
      const t = new Transaction({ feePayer: vault.publicKey, blockhash, lastValidBlockHeight });
      t.add(cuLimit, priorityFee);
      if (!toOwner.equals(vault.publicKey) && opts?.createDest !== false) t.add(createAssociatedTokenAccountIdempotentInstruction(vault.publicKey, dest, toOwner, mint, programId));
      t.add(createTransferCheckedInstruction(src, mint, dest, from.publicKey, amount, decimals, [], programId));
      if (memo) t.add(new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [{ pubkey: from.publicKey, isSigner: true, isWritable: false }], data: Buffer.from(memo, 'utf8') }));
      t.sign(vault, from);
      const sig = await conn.sendRawTransaction(t.serialize(), { maxRetries: 5 });
      const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
      if (res.value.err) throw new Error('Transfer failed on-chain');
      return sig;
    },

    async vaultSol() { return (await conn.getBalance(vault.publicKey, 'confirmed')) / 1e9; },

    async tokenBalance(owner) {
      const ata = getAssociatedTokenAddressSync(mint, new PublicKey(owner), true, programId);
      try { const b = await conn.getTokenAccountBalance(ata, 'confirmed'); return BigInt(b.value.amount); } catch { return 0n; }
    },

    ...(opts.allowFaucet ? {
      async faucet(owner: string, amount: bigint) {
        const ownerPk = new PublicKey(owner);
        const ata = getAssociatedTokenAddressSync(mint, ownerPk, true, programId);
        const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
        const t = new Transaction({ feePayer: vault.publicKey, blockhash, lastValidBlockHeight });
        t.add(createAssociatedTokenAccountIdempotentInstruction(vault.publicKey, ata, ownerPk, mint, programId));
        t.add(createMintToInstruction(mint, ata, vault.publicKey, amount, [], programId));
        t.sign(vault);
        const sig = await conn.sendRawTransaction(t.serialize(), { maxRetries: 5 });
        await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
        return sig;
      },
    } : {}),

    async checkSignature(sig, lastValidBlockHeight) {
      const { value } = await conn.getSignatureStatuses([sig], { searchTransactionHistory: true });
      const st = value[0];
      if (st) {
        if (st.err) return 'failed';
        if (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized') return 'confirmed';
        return 'pending';
      }
      const height = await conn.getBlockHeight('confirmed');
      return height > lastValidBlockHeight ? 'expired' : 'pending';
    },
  };
}

// ---------------------------------------------------------------- Mock
// For local development without a blockchain. Deposits are accepted when the
// signature is "mock:<anything>". Never use in production.
export function createMockChain(): Chain & { sent: { to: string; amount: bigint }[] } {
  const prepared = new Map<string, { to: string; amount: bigint }>();
  const landed = new Set<string>();
  const sent: { to: string; amount: bigint }[] = [];
  const balances = new Map<string, bigint>();
  const bal = (w: string) => balances.get(w) ?? 0n;
  return {
    mode: 'mock',
    mint: 'MockMint1111111111111111111111111111111111',
    decimals: 6,
    vaultOwner: 'MockVau1t11111111111111111111111111111111',
    sent,
    async buildDepositTx() { return ''; },
    async verifyDeposit(sig) {
      return sig.startsWith('mock:') ? { ok: true } : { ok: false, reason: 'Mock mode expects mock: signatures' };
    },
    async preparePayout(to, amount) {
      const signature = 'mockpay_' + randomBytes(16).toString('hex');
      prepared.set(signature, { to, amount });
      return { signature, rawTx: signature, lastValidBlockHeight: Number.MAX_SAFE_INTEGER };
    },
    async relay() { throw new Error('Relay is not used in mock mode'); },
    async broadcast(rawTx) {
      const p = prepared.get(rawTx);
      if (p && !landed.has(rawTx)) { landed.add(rawTx); sent.push(p); balances.set(p.to, bal(p.to) + p.amount); }
    },
    async checkSignature(sig) { return landed.has(sig) ? 'confirmed' : 'pending'; },
    async custodialTransfer(from, to, amount) {
      const w = from.publicKey.toBase58();
      if (bal(w) < amount) throw new Error('Not enough tokens in your e-wallet');
      balances.set(w, bal(w) - amount); balances.set(to, bal(to) + amount);
      return 'mock:' + randomBytes(16).toString('hex');
    },
    async tokenBalance(owner) { return bal(owner); },
    async vaultSol() { return 1; },
    async hasTokenAccount() { return true; },
    async faucet(owner, amount) { balances.set(owner, bal(owner) + amount); return 'mock:faucet'; },
  };
}

export { TOKEN_PROGRAM_ID };

# Rune Rush Duel

1v1 skill duels on Solana. Players stake ETCHY (or any SPL token), both play the same seeded 45-second course, and the higher score wins the pot minus a fee. The server replays every run's inputs to compute the official score.

## Run locally (demo mode, no blockchain)
    npm install
    cp .env.example .env
    npm run dev          # site at http://localhost:5173, API at :8787
Click "Play demo". Open a second browser profile to play the other side.

## Devnet with real wallets
    npm run setup:devnet -- <your Phantom address>   # prints .env values and mints test tokens
Paste the printed lines into `.env`, switch Phantom to devnet, then `npm run dev`.

## Mainnet with real ETCHY
Set `CLUSTER=mainnet-beta`, a paid `RPC_URL` (Helius, Triton or QuickNode), `STAKE_MINT=GM8EysYT8NRSsoULdeYShbRsUdhoUoiB9EN4eW3YETCH`, and a fresh `VAULT_SECRET` whose vault holds a little SOL and has an ETCHY token account. Then `npm run build && npm start`.

## Rules the server enforces
- Every stake is verified on-chain: correct mint, exact amount, sent to the vault, signed by the player, tagged with that match's memo, and never reused.
- Each player gets one run; scores come only from server replay; the opponent's score stays hidden until settlement.
- Ties refund both players. A challenge nobody answers in 24h refunds in full. An abandoned run scores 0.
- Payouts are retried safely, and a payout is never signed twice while an earlier one could still land.

## Tests
    npm test

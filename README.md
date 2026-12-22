# SprLatch

Open-source client-side privacy workbench built on **Solana Privacy Rings** ([`helius-labs/privacy-rings`](https://github.com/helius-labs/privacy-rings), `@heliuslabs/spr`).

Live mainnet programs inspected directly on Solana:
- **Shielded Pool:** `ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW`
- **User Registry:** `regy3WAeRXMYuMYxr5iK3Bf9Arr3PcxGxyzAddbiqDQ`

## What SprLatch ships (zero simulation)

1. **Private Claim Links (`#claim=...`)** — Create a one-time ephemeral Solana deposit keypair + claim secret stored strictly in the URL hash fragment (`#...`), which browsers never transmit in HTTP requests. Receivers open the link on any phone or browser (no CLI, no API key), see the live balance, and sweep directly to their wallet.
2. **Wallet Leak Audit** — Inspect any Solana mainnet wallet for real on-chain exposure: CEX hot-wallet touchpoints, shared external fee payers, repeated peer clusters, public SPL fingerprints, and Zolana User Registry registration status.
3. **1-Sign Shielded Identity & Encrypted Backup Card** — Derive deterministic Ed25519/X25519 keys from a single wallet signature, register directly into `regy3WAeRX...` (`REGISTER` discriminator `0`), and export an AES-256-GCM (PBKDF2 250,000 rounds) encrypted recovery JSON + printable QR card entirely client-side.
4. **No-Key Mainnet Pool, Registry & Nullifier Checker** — Read live `SOL` & `USDC` shielded pool TVL, `splAssetCounter`, `protocolConfig` permissions, `spl_asset_registry` / `spl_asset_vault` PDAs for any SPL mint, `zolana/registry/v0` user records, and `SPENT`/`UNSPENT` nullifier PDAs.
5. **BYO-Helius `/v1/spr` Mode** — Store your own Helius API key locally in `localStorage` (never sent to SprLatch servers) to probe `/v1/spr` prover/indexer endpoints for private transfers and withdrawals.

## Claim Link Security Model

```
https://sprlatch.xyz/#claim=<base64url({ v:1, s:<32B-seed-b64url>, m?:<memo> })>
```

- Secret seed lives exclusively after `#`. HTTP servers, CDNs, and proxies never receive it.
- Sweeping signs the Solana transfer transaction locally inside the browser and relays only the signed bytes via `POST /api/tx`.
- Treat claim links like cash — anyone with the link can sweep the funds before you do.

## Local Development

```bash
npm install
npm run bundle     # Bundles browser crypto helpers -> public/vendor/spr-browser.js
npm test           # Runs PDA, decoder, and crypto unit tests
npm run dev        # Starts local server at http://localhost:3000
```

Optional environment variable (falls back to `https://solana-rpc.publicnode.com` if omitted):

```bash
HELIUS_RPC=https://mainnet.helius-rpc.com/?api-key=YOUR_KEY
```

## Architecture

- `lib/spr.js` — Exact mainnet program IDs, PDA derivation, binary decoders, and `UserRegistry` register instruction builder (matched against `@heliuslabs/spr` v0.10.0-alpha).
- `lib/audit.js` — Real mainnet transaction/peer/CEX leak analysis.
- `lib/rpc.js` — Server-side RPC helper + dual-RPC broadcast relay (API key never exposed to client).
- `api/{pool,audit,lookup,tx}.js` — Vercel serverless functions.
- `public/` — Zero-framework responsive browser client + bundled crypto (`public/vendor/spr-browser.js`).

## License

Apache-2.0. Upstream protocol by Helius Labs (`helius-labs/privacy-rings`).

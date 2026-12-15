# Cuota agent notes
Stellar Hacks: Full Orbit entry. Deadline 2026-12-29 21:00 WAT. Testnet only in Phase 1.
Run frontend: cd app && npm install && npm run dev
Contract tests: cd contracts && cargo test
Build WASM: stellar contract build (or cargo build --target wasm32v1-none --release)
Proof scripts: cd scripts && npm install && node prove.mjs (reads .secrets/testnet.json, gitignored, never commit)
Rules: no admin/redirect function may ever be added to the escrow. Never pitch naira payout without a licensed partner. No em dashes in copy. Font Awesome icons, no emojis. Mobile first.
Phase 2: writes bound (Freighter + labelled demo wallet), sponsor endpoints /api/sponsor/onboard + /api/sponsor/claim (env SPONSOR_SECRET, rate-limited, claim-code gated), demo funding /api/demo/fund (env DEMO_ISSUER_SECRET). Audience: anyone with the link, not family-only. Jackson redesigns later; features first. Rehearsal: scripts/rehearse.mjs against a running app (CUOTA_BASE). Event reads: wildcard topic + created_at window (RPC max 5 topic filters, each page scans few thousand ledgers).

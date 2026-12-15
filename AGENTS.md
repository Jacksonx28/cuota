# Cuota agent notes
Stellar Hacks: Full Orbit entry. Deadline 2026-12-29 21:00 WAT. Testnet only in Phase 1.
Run frontend: cd app && npm install && npm run dev
Contract tests: cd contracts && cargo test
Build WASM: stellar contract build (or cargo build --target wasm32v1-none --release)
Proof scripts: cd scripts && npm install && node prove.mjs (reads .secrets/testnet.json, gitignored, never commit)
Rules: no admin/redirect function may ever be added to the escrow. Never pitch naira payout without a licensed partner. No em dashes in copy. Font Awesome icons, no emojis. Mobile first.

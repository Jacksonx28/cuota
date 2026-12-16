# Existing-account trustline fix (proven 2026-12-16, 11/11)

Scenario U10b weak leg: a beneficiary whose Stellar account already
exists but has no trustline for Cuota test USDC (issuer
GCV7IWSGI5KR7RQHF25OJ6WQPIKODQXEPZNTZM6VAZRFWZIWCON3SCIF) had no
guided claim path. Sponsor onboard only created new accounts and
returned 409 for this case.

## What changed (on top of a57c283)

- `app/src/app/api/sponsor/onboard/route.ts`: accepts a second sandwich
  shape for existing accounts: begin sponsoring / changeTrust (source:
  beneficiary) / end sponsoring, with no createAccount. The shape must
  match the account's real state. Gates unchanged and tightened:
  unclaimed pool, claim code checked against the on-chain hash, exact
  ops for the pool's immutable beneficiary, beneficiary signature
  verified before the sponsor co-signs. Trustline already present is
  an idempotent `alreadyOnboarded` success.
- `app/src/lib/tx.ts`: `checkBeneficiarySetup` detects missing account /
  needs trustline / ready from Horizon; `onboardViaSponsor` builds the
  right sandwich for the account state and skips the signature prompt
  when already ready.
- `app/src/app/pool/[id]/claim/page.tsx`: detects the state when the
  connected wallet is the beneficiary, shows a plain-words notice, the
  setup button reads "Add USDC trustline, sponsored", and Claim becomes
  one tap "Set up and claim the USDC" that runs setup then claim.
- `app/src/lib/cuota.ts`: trustline simulation error now points at the
  sponsored setup instead of naming the problem only.
- `scripts/prove-trustline.mjs`: fresh-wallet testnet proof, rows
  T0 to T10 (see below).

Honest limit: a fully sponsor-signed trustline add is impossible for
an existing account. Only the account holder can sign changeTrust on
their own account. So the beneficiary signs twice in flow (setup, then
claim) through Freighter or the demo key, exactly like the existing
claim signing. The sponsor pays the reserve and both fees; the
beneficiary's XLM balance does not move.

## Proof status: PASSED 11/11 on 2026-12-16

Run against a local build on port 3100 with fresh wallets. Pool 24
(existing-account beneficiary) and pool 25 (zero-XLM regression).
Key hashes: sponsored trustline
37b917a2c824201ce9f8604b83ce7d73369874700d43850a259509fc35312a1b,
claim 5d0a5804f0964df1eed9f64928dd5d12419bd92d46518886689b298a2e12f254
(40 USDC, beneficiary XLM 10000 before and after). Full rows in
prep/proof-trustline.json.

Run it from a normal session against a local build:

```bash
cd ~/workspace/stellar-hacks/cuota/app && npm run build
# start with sponsor + issuer env from .secrets/testnet.json, port 3100
cd ../scripts && CUOTA_BASE=http://127.0.0.1:3100 node prove-trustline.mjs
```

Rows: T0 existing funded account, no trustline. T1 pool met 40/40.
T2 claim before setup cannot land. T3 wrong code 403. T4 wrong account
403. T5 unsigned sandwich 403. T6 old 4-op shape on existing account
403. T7 sponsored trustline lands, beneficiary XLM untouched. T8
repeat onboard idempotent. T9 claim lands 40 USDC, XLM untouched.
T10 regression: new zero-XLM beneficiary still onboards and claims.
Hashes land in prep/proof-trustline.json.

## Local checks done

- `npx tsc --noEmit`: pass.
- `npm run build`: pass, claim route 3.07 kB.
- Local server served /api/sponsor/onboard GET with the expected
  sponsor and issuer, and the demo claim page at HTTP 200.
- Contract untouched, cargo not available in that session, so
  contract tests were not rerun.

## Remaining steps after Jackson says yes

1. Run prove-trustline.mjs as above, confirm 11/11, keep the hashes.
2. Commit the five files, push main (deploy key muse-vm-cuota, socat
   proxy tunnel to ssh.github.com:443).
3. Deploy app to Vercel project cuota (root app), env vars already set.
4. Live check: claim page for a fresh pool, existing-account
   beneficiary, confirm the notice and one-tap flow on getcuota.

# Cuota

Everyone pays their share. Nobody holds the money.

Cuota lets family and friends pool USDC toward one named bill: rent, school
fees, a hospital bill, a community levy. The money sits in a Soroban escrow
contract on Stellar, not in the organiser's account. The contract can pay
only the beneficiary named when the bill was created. There is no admin,
redirect, or payee-change function. If the target is missed by the deadline,
every contributor is refunded.

## Who it is for

Families and groups split across cities and countries who already collect
money over chat for one specific bill, and who need the collection to be
trustless: contributors can see the bill fill, the organiser cannot touch
the pot, and the beneficiary can claim without ever buying XLM.

## How it works

1. The organiser creates a bill: purpose, target, deadline, immutable
   beneficiary address, and a claim code whose hash is stored on-chain.
2. Contributors pay USDC into the escrow. A relative can prefund a
   conditional matching tranche that unlocks only if the group raises a
   threshold amount by a date, and refunds to the matcher if it does not.
3. When the target is met, the beneficiary claims with their account
   signature plus the claim code. Sponsored reserves create their account
   at 0 XLM with a sponsored trustline, and a fee-bump transaction pays
   the claim fee, so the beneficiary never needs XLM.
4. If the deadline passes short, refunds are pull-based and idempotent:
   anyone can trigger them, funds go only to each contributor, and a
   repeat call pays zero.

## Testnet proof (2026-12-15)

Stellar testnet, protocol 30. Full machine-readable record in
`prep/proof.json`.

| Item | Value |
|---|---|
| Cuota contract | `CDWXQ67K5DTYFEZBX67Z6GQJW7YAX7TGIFFIVLSQWSWSOWU34AQLGTHE` |
| Test token SAC | `CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK` |
| Deploy tx | `58020e26c47bf2a5d404576fc13c76e694c230f7ae429406acd0e8adb68b9778` |
| Sponsored beneficiary (0 XLM) | `8975de72885c4d2714268e68019e77fcad6001db3b216cbbd8626993f88a9ad5` |
| Create pool | `3d30e9a11a67b6b89a1b1ef99ef795c1107b8abf472da70dea9eee2e9ad4eb84` |
| Fund match (20, unlocks at 40) | `e41b8ae22ad60e292e16db7be8fa20a926a7d9518e74d700296139b073d87625` |
| Contribution that unlocked match | `21a661abbb592ab4012b37181a805fd81d2b7ab07521b10a7f1616e1ad6ab53b` |
| Zero-XLM claim (fee-bump) | `8d8e584bac69d82c8e46c76f55550e7da7126b2cb90c666e70286211defadf91` |
| Missed-target refund | `917af44356ffd84afdc5382d3dc6e903883e511d63a8884a7dc4386583cb3176` |
| Match refund | `efa803ce31639ff549eba9bc89ca9ea673c7640621df9999ee9ae106654c9fb8` |

Verified on testnet in that run: beneficiary XLM balance 0 before and after
claiming 60 test USDC; organiser claim rejected (contract error 10,
WrongBeneficiary); wrong claim code rejected (error 11); match unlocked at
the threshold; missed pool refunded 5 to the contributor, repeat refund
paid 0, match refunded 10 to the matcher.

Honest note on the token: the demo uses a test USDC-like asset issued by
our own testnet issuer and wrapped as a Stellar Asset Contract. It is not
Circle USDC. The contract stores the token address per pool, so the real
USDC SAC works unchanged.

## Run it

Frontend (one command after install):

```bash
cd app && npm install && npm run dev
```

Contract tests:

```bash
cd contracts && cargo test --lib
```

Reproduce the testnet proof (generates fresh testnet keys, friendbot
funded, secrets written to a gitignored local file):

```bash
cd scripts && npm install && node prove.mjs
```

Environment variables for the frontend are documented in `app/.env.example`
(contract id, token id, RPC URL, site URL). No secrets are needed to read
the chain.

## Not built yet

- Cross-chain contributions via Circle CCTP (stretch).
- Muxed bill addresses for memo-free attribution (optional).
- Contribution credit passport (deferred).
- Naira payout. Cuota does not pay naira today; that needs a licensed
  anchor or off-ramp partner and is not claimed anywhere in the product.
- Frontend write paths (create, contribute, claim) validate fully and
  report an honest not-bound state; binding them to Freighter signing and
  a sponsor endpoint for fee-bump claims is the next step. Pool reads are
  live from testnet RPC.
- A real family pool with real contributors before the deadline.

## Originality

Built during Stellar Hacks: Full Orbit (started 2026-12-15). The escrow
contract, sponsored zero-XLM claim flow, and frontend are original work for
this event, using the public Soroban SDK, Stellar JS SDK, Next.js, and
Font Awesome under their licences. AI assistance was used during
development; all claims above are backed by the testnet transactions in
`prep/proof.json`.

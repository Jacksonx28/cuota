# Cuota

Everyone pays their share. Nobody holds the money.

Cuota lets family, friends, classmates, teammates, or any group pool USDC
toward one named bill: rent, school fees, a hospital bill, a trip, an event
levy, a wedding contribution. Anyone with the pool link can view the bill
and pay their share; there is no account system. The money sits in a Soroban escrow
contract on Stellar, not in the organiser's account. The contract can pay
only the beneficiary named when the bill was created. There is no admin,
redirect, or payee-change function. If the target is missed by the deadline,
every contributor is refunded.

## Who it is for

Any group split across cities and countries who already collect money over
chat for one specific bill, and who need the collection to be trustless:
contributors can see the bill fill, the organiser cannot touch the pot, and
the beneficiary can claim without ever buying XLM.

## How it works

1. The organiser creates a bill: purpose, target, deadline, immutable
   beneficiary address, and a claim code whose hash is stored on-chain.
2. Anyone with the link pays USDC into the escrow and appears on the bill
   from real contract events. A contributor can also ask someone to cover
   their share: the payer pays through a cover link, the bill credits the
   covered person's line ("Jackson's share, covered by Tunde"), and refund
   and withdrawal rights stay with the payer, never the covered person.
   Covered money counts toward the target and any matching threshold. A
   friend can prefund a
   conditional matching tranche that unlocks only if the group raises a
   threshold amount by a date, and refunds to the matcher if it does not.
3. When the target is met, the beneficiary claims exactly the target
   amount with their account signature plus the claim code. Sponsored
   reserves create their account at 0 XLM with a sponsored trustline,
   and a fee-bump transaction pays the claim fee, so the beneficiary
   never needs XLM. If the group overfunded, the excess above target
   returns pro-rata to everyone who funded the bill (contributors,
   cover payers, and an unlocked matcher by their share), pull-based
   and idempotent, once the bill is claimed or the deadline passes
   with the target met. Bills created on earlier contracts keep their
   original terms; excess refund protects every new bill.
4. If the deadline passes short, refunds are pull-based and idempotent:
   anyone can trigger them, funds go only to each contributor, and a
   repeat call pays zero.

## Testnet proof

Current live contract (2026-12-18, with claim-code rotation, organiser
cancel, contributor withdrawal delay with vote waiver, cover-my-share,
CCTP crediting, and pro-rata excess refund):

| Item | Value |
|---|---|
| Cuota contract | `CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E` |
| CCTP adapter contract | `CALSSBVQM37XP4W6UTOZAZLBYVHA3YOZBS2UKV2JITBFE65VLOC7LXPS` |

Excess-refund proof (2026-12-18, fresh wallets, 17/17 rows,
`prep/proof-excess.json`, script `scripts/deploy-excess.mjs`): pool
target 690 overfunded to 981 (312 + 269 + 400 covering Tanjiro).
Excess refund before claim/deadline rejected (error 27); claim paid
exactly 690; covered person received 0; excess shares 92.5504587 +
79.7951070 + 118.6544343 (last sweeps rounding dust) sum exactly 291;
double excess refund paid 0. Contract tests 31/31.

| Item | Value |
|---|---|
| Create pool (target 690) | `667ed13cda5db00b065cddd8e3dbad5d7ad415ae2a949589f74266cdef886a62` |
| Contribute 312 | `243553fa1e67595e09010f0e679e0c5294ec7bf03fdd9f8b995238973dbe91a8` |
| Contribute 269 | `451fbfd8d6beccc36bc81c95b1160cfc237fe0043ec2a95a9eaeafc60c966272` |
| Cover 400 for Tanjiro | `2e6f0500021da6b83c68e64280f3ea06302435f6de3c69eed9a2ff1fda5878d6` |
| Claim exactly 690 | `9110cf9d0bff274f7eb613fe7aebbe147545b36a1fb23e5b4a2c89fb0fed183e` |
| Excess refund (312 payer) | `dd4d76b5830f1f21c3ca3efe9744b54b086e1f5ca29cc80c7ef0dbbb30c93d24` |
| Excess refund (269 payer) | `d8c3e76a4a7a5976a5e184c3fa281040832e69853b9a126758ed9291ef00ba6d` |
| Excess refund (400 cover payer, dust sweep) | `73fe71334a23fb205860b76097c35b5d2b6fdfb580f03efc95249db34be55a92` |

Crowd/stress pools (2026-12-18, scripted fresh wallets on the current
contract, `prep/proof-crowd-pools.json` + `prep/proof-crowd-pool8.json`,
scripts `scripts/crowd-pools.mjs`): 5 pools, 75 contributor wallets,
75 contributions, 3 conditional match tranches, 4,288.11 test USDC
contributed + 410 matched = 4,698.11 test USDC into escrow, zero
failures. Scenarios: pool 8 exact fill 1,345/1,345 claimed (16
wallets); pool 9 match + cover, 800 + 200 match, claimed exactly
1,000 at zero XLM (16); pool 10 missed target, 616.9 refunded in
full + 120 match refund (14); pool 11 overfund 944.45 of 700,
claimed exactly 700, 244.45 excess returned pro-rata (15); pool 12
cancelled, 581.76 refunded + 90 match refund (14). These are
scripted stress tests with our own test token, not real users.
Friendsgiving (3 real people, 981 of 690, claimed) is separate and
not counted in any number above. Receipt nickname labels in the
proof are stress-script labels for rendering variety (41 of 59 new
contributors named, rest wallet-id only), not identities.

Previous contract (2026-12-17, superseded; its bills, including the
overfunded Friendsgiving pool, keep their original terms):

| Item | Value |
|---|---|
| Previous Cuota contract | `CAELUOYAEI4IQRJQJVIC5XCQED2XDDS6QVFNAYSXKEYSNVZUAKY24V5B` |
| Previous CCTP adapter | `CDCBJUL35TMLLIB3IDANLB4MRLODMWY5CBWD2CMREHIKGAJZ4F7UGZF7` |
| Adapter deploy | `fdda7015425e4665eb2cee6840949fd742b6bd58506b61823016b33ceff51ad6` |
| Circle-USDC pool created | `d05979490e71e3cbefb0d06c3f9a8f950dfa6af968534aa686e60783fb0de84c` |

Cover-my-share proof (2026-12-17, fresh wallets, 13/13 rows,
`prep/proof-cover.json`, script `scripts/deploy-cover.mjs`): covered money
unlocked the match and claimed in full; refund to the covered person paid
0 while the payer received the exact amount, on both missed-target and
cancelled pools; the covered person with no money of their own could not
vote on the payer's exit; the payer withdrew the covered share after a
majority vote waiver. Contract tests 25/25.

Cover-my-share proof hashes belong to the cover contract below
(2026-12-17, superseded the same day by the current contract above,
which carries the same cover code plus CCTP crediting):

| Item | Value |
|---|---|
| Cover contract | `CBN7XSNOJHNQT2JSJNCVLVEYJVZSNQ6HWHI4FNFZQWJXBRMY7F5BKCRF` |
| Cover contribution (60, unlocked match 40) | `001576101275b4eb3412c11ffd94e9dc3e90c83b75064e584edf9019a4916d80` |
| Claim incl. covered money + match (100) | `9a6cf3e71a997b11d573b6efcf107b6160733535cedae26e654ea712f7107e96` |
| Missed-target refund to payer (30) | `9df5235769e110f433eeb9a7ea878b72bf247d39f7c6fe7ede76bc22a8f46248` |
| Cancel refund to payer (25) | `503cdfb3bca3989f0895bdc269ecb7f9d2351fa93e044b7e0bc4d99e12985a84` |
| Payer withdrawal of covered share (30) | `57b9054d3c4dcd22c1499104bdf1ba70cf39d30904660df9b428d5a6c3c35b19` |

Previous contract (2026-12-16, superseded):

| Item | Value |
|---|---|
| Previous Cuota contract | `CAVUMRCNQ7NZW4UTQZG5L7QDQSFIQHSK2X6VTA43HUNH2YPCTP3HXLG3` |
| Claim on previous contract | `4f268341701ac37d2bf07cdf0628ee0d4b9df544bc6e1d044548ddaf4de7af37` |
| Organiser cancel on previous contract | `a1dc8ebb6d95c38edff54af691e5a9531f9bb54574301b76ea25ae9e03bcdb06` |

Original rehearsal (2026-12-15). Stellar testnet, protocol 30. Full
machine-readable record in `prep/proof.json`. These hashes belong to the
first deployed contract, since superseded by the contract above.

| Item | Value |
|---|---|
| Original Cuota contract | `CDWXQ67K5DTYFEZBX67Z6GQJW7YAX7TGIFFIVLSQWSWSOWU34AQLGTHE` |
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

## Claim-code recovery + Freighter fix (2026-12-16)

Jackson's manual Freighter pass exposed "Bad union switch: 4": the app
pinned @stellar/stellar-sdk 13.3.0, which cannot decode TransactionMeta v4
when polling getTransaction, so a successful create_pool showed as an
error (his bill landed as pool 4 on the previous contract). App SDK is now
17.5.0, XDR call sites migrated to the class-based union API, regression
script `scripts/regress-meta-v4.mjs` decodes that exact transaction.

Claim-code safety: the code is saved in the organiser's browser at
creation and shown again on the pool page only to the organiser wallet.
New organiser-only `rotate_claim_code` reissues a lost code before claim;
it cannot change the beneficiary, target, or move funds. Contract
redeployed, proof in `prep/proof-rotate.json` (script
`scripts/deploy-rotate.mjs`): create, contribute 60, wrong code rejected,
rotate, old code rejected, new code claimed 60 via sponsor fee-bump,
missed pool refunded 5. Contract tests 16/16.

## Phase 2 rehearsal proof (2026-12-15)

Full lifecycle through the app HTTP endpoints and the same invoke path the
UI uses, fresh keys, beneficiary starting with no account. Machine-readable
record in `prep/proof-phase2.json`, script `scripts/rehearse.mjs`.

| Item | Value |
|---|---|
| Pool | 2, "Friends trip house deposit", target 60 |
| Create pool | `87abc3941269c5f10a554181ef01f6bc5a48b12267e34040cbd076d44079e7a8` |
| Contributions 25 + 15 unlocking match 20 | `a9336e3b6d42859ccfece5597393fdff0454b8ca37b86b02b899e95d162febca`, `07dd7b43eb65a968d4c09c813af3a75d6335afa7749ac876621daa41c7924565` |
| Sponsored onboarding via HTTP (0 XLM) | `27d6732aa0f8c6a88e7d3dd88111fba68096dbfae3adbe0ef3b736aabd0ef183` |
| Zero-XLM claim via sponsor fee-bump HTTP | `283810a9cfa78f199a95ed41378a1c30f030f5adcdf75c5636fe4e9385177af8` |
| Missed pool refund / repeat / match refund | `555634088f0aae9f7bc19ca1d25d3c6281b2d5a0652bd7c9bf2524599c9dd801`, `9981e7d7732fca591411b53b92d561420e2abdeafc97036f42d0c6e9e236417c`, `750969d60994279d1b965a3473a5991e8548ed80de44e16e94dc824d85e52123` |

Verified in that run: demo wallets funded through `/api/demo/fund`;
organiser claim rejected in simulation and refused by the sponsor
endpoint; wrong claim code refused by the sponsor and rejected in
simulation; beneficiary onboarded at 0 XLM through `/api/sponsor/onboard`,
claimed 60 through `/api/sponsor/claim`, XLM balance 0 before and after;
missed pool refunded 5, repeat refund paid 0, match refunded 10.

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

Environment variables are documented in `app/.env.example` (contract id,
token id, RPC/Horizon URLs, site URL, plus server-only `SPONSOR_SECRET` and
`DEMO_ISSUER_SECRET` for the sponsor and demo-funding endpoints; never
commit real values). No secrets are needed to read the chain.

Writes are bound end to end: create, contribute, prefund match, claim, and
refund triggers sign with Freighter or a clearly labelled in-browser demo
wallet (testnet keypair in local storage, funded with test USDC through
`/api/demo/fund`). The beneficiary claim runs through the sponsor service:
`/api/sponsor/onboard` creates the beneficiary account at 0 XLM with a
sponsored trustline after checking the claim code against the on-chain
hash, and `/api/sponsor/claim` fee-bumps the beneficiary-signed claim,
refusing anything that is not exactly that claim. Pool pages carry share
links, a QR code, WhatsApp-ready text, a beneficiary claim link, and
per-pool Open Graph metadata.

TTL keeper: Soroban entries archive when their TTL runs out, and an
idle bill gets no writes to extend it. `scripts/ttl-keeper.mjs`
enumerates pools across the current and every legacy contract,
reads each entry's remaining TTL, bumps anything under 100k ledgers
to 500k (about 29 days) with `ExtendFootprintTtl`, and attempts
`RestoreFootprint` for anything already archived. It is idempotent
(long-lived entries are skipped) and supports `--dry-run`. First
real run 2026-12-18: 85 entries tracked across six generations, 45
bumped (remaining 73k-82k to 500k ledgers), 40 skipped, none
archived, about 191 testnet XLM in rent fees. Run weekly through
judging; the sponsor key comes from `SPONSOR_SECRET` or
`app/.env.local` and is never printed.

```bash
cd scripts && npm install && node ttl-keeper.mjs --dry-run
cd scripts && node ttl-keeper.mjs
```

Auto-refund keeper: refunds are pull-based by design (anyone may
trigger them, funds go only to the recorded contributor, matcher,
or excess source, repeats pay 0), so `scripts/refund-keeper.mjs`
is the someone who taps. It scans every contract generation and,
gated on pool phase, triggers contributor refunds and match
refunds on missed-target and cancelled bills, and pro-rata excess
refunds on claimed or deadline-passed overfunded bills (current
contract). It never touches open bills and never claims for the
beneficiary. Balances are read from storage views first, so zero
balances are skipped and a second run sends nothing; every action
is simulated before sending, one bad pool never blocks the rest,
and sponsor fees are capped per run (`REFUND_FEE_CAP_STROOPS`,
default 5 testnet XLM). Proven 2026-12-18
(`prep/proof-refund-keeper.json`): fresh missed pool refunded in
full plus locked match, cancelled pool refunded plus match,
claimed overfund excess returned exactly pro-rata, open pool
untouched, second run a no-op at 0 fee. First full run also
cleared 15 owed refunds (350 test USDC) on an earlier generation.
Run hourly through judging; most runs send nothing and cost 0.

```bash
cd scripts && node refund-keeper.mjs --dry-run
cd scripts && node refund-keeper.mjs
```

## Cross-chain contributions (CCTP, testnet)

A bill created in Circle USDC (testnet) can be paid from Base Sepolia or
Solana devnet. The payer burns USDC with `depositForBurnWithHook`:
destination domain 27 (Stellar), mintRecipient and destinationCaller both
set to Circle's CctpForwarder raw id, and hook data naming the Cuota
adapter plus a payload with the pool id, contributor, and fallback
address. Circle attests; anyone (the site relayer does it for you) calls
the adapter's `execute(message, attestation)`, which validates the whole
message on-chain, calls the forwarder, measures the minted delta, and
credits the pool in the same Stellar transaction. If the bill has
closed, the money returns to the fallback address instead. If a mint is
submitted directly, bypassing the adapter flow, `reconcile(message)`
flushes it the same way. No person or server holds the money; it moves
forwarder to adapter to escrow inside one transaction, and the adapter
has no admin, sweep, or redirect function.

Proven end to end on testnet 2026-12-19: 1 USDC burned on Base Sepolia
(`0xcc72e74f8aefb5a7c068e8ba0de07a4ca89363ded54763874434239059938e56`),
Circle Iris attestation complete, site relayer submitted adapter
`execute` on Stellar (`979018ea134a80d76457293f67478a877a388b8751cd50394a2138fd3727bd02`),
pool 19 credited exactly 1 USDC to contributor GAWZFE…VICF
(https://getcuota.vercel.app/pool/19?c=ccd3zv). Adapter
`CALSSBVQM37XP4W6UTOZAZLBYVHA3YOZBS2UKV2JITBFE65VLOC7LXPS`, current Cuota
contract. Execute/reconcile also unit-proven; live rejection proofs in
`prep/proof-cctp.json`. Testnet only, small test amounts.

## Not built yet
- Muxed bill addresses for memo-free attribution (optional).
- Contribution credit passport (deferred).
- Naira payout. Cuota does not pay naira today; that needs a licensed
  anchor or off-ramp partner and is not claimed anywhere in the product.
- A real pool with real contributors before the deadline.

## Originality

Built during Stellar Hacks: Full Orbit (started 2026-12-15). The escrow
contract, sponsored zero-XLM claim flow, and frontend are original work for
this event, using the public Soroban SDK, Stellar JS SDK, Next.js, and
Font Awesome under their licences. AI assistance was used during
development; all claims above are backed by the testnet transactions in
`prep/proof.json`.

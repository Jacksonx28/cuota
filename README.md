# Cuota

**A group bill where the organiser never touches the money, the named
beneficiary claims at zero XLM, and a missed target refunds contributors
through an hourly external keeper.**

Contributors refund via an hourly external keeper (operated through judging; the repo does not self-schedule) on a missed target. One edge case: if a match unlocks but the bill still misses its target, the organiser cancels to make the match refund eligible, and that refund currently needs a manual trigger (anyone can tap it) until the keeper planner update is in the running keeper (see Plain limits).

Everyone pays their share. Nobody holds the money.

Today the organiser holds the pot in a personal account and refunds are
manual, if they happen at all. Cuota removes the holder: family, friends,
classmates, teammates, or any group pool USDC toward one named bill
(rent, school fees, a hospital bill, a trip, a levy, a wedding
contribution) into a Soroban escrow on Stellar. The contract can pay only
the beneficiary named when the bill was created. There is no admin,
redirect, or payee-change function. Anyone with the pool link can view
the bill, and pay a share with Freighter or the labelled demo wallet;
there is no account system.

## Scoreboard (Stellar testnet, honest labels)

| Number | What it means | Receipt |
|---|---|---|
| 3 real people, 981 claimed | Friendsgiving: target 690, paid 312 + 269 + 400 covering a friend's share, beneficiary claimed 981 under that bill's original terms. Real people, testnet money. | [Bill](https://getcuota.vercel.app/pool/1?c=caeluoya), [claim tx](https://stellar.expert/explorer/testnet/tx/aed071f336b43cb1e3bdaeefc1056861b4ce2406fc767f315513c6f3a979d3de) |
| 95 stress wallets, 5,751.62 test USDC, zero failures | 6 scripted crowd pools (exact fill, match + cover, missed refunds, overfund excess, cancelled refunds, 20-wallet overfund). Scripted stress, not real users, never counted as market fit. | Pools [8](https://getcuota.vercel.app/pool/8?c=ccd3zv), [9](https://getcuota.vercel.app/pool/9?c=ccd3zv), [10](https://getcuota.vercel.app/pool/10?c=ccd3zv), [11](https://getcuota.vercel.app/pool/11?c=ccd3zv), [12](https://getcuota.vercel.app/pool/12?c=ccd3zv), [20](https://getcuota.vercel.app/pool/20?c=ccd3zv), `prep/proof-crowd-pools.json`, `prep/proof-crowd-20.json` |
| 690 claimed, 291 returned | Overfund proof on the current contract: raised 981 against 690, beneficiary claimed exactly 690, excess returned pro-rata 92.55 + 79.80 + 118.65. | [Claim tx](https://stellar.expert/explorer/testnet/tx/9110cf9d0bff274f7eb613fe7aebbe147545b36a1fb23e5b4a2c89fb0fed183e), `prep/proof-excess.json` |
| CCTP burn to auto-refund, closed | 1 Circle USDC burned on Base Sepolia, credited to Stellar pool 19, target missed, and the 1 USDC was refunded to the contributor on Stellar (not back to Base). Full loop, testnet. | [Burn](https://sepolia.basescan.org/tx/0xcc72e74f8aefb5a7c068e8ba0de07a4ca89363ded54763874434239059938e56), [credit](https://stellar.expert/explorer/testnet/tx/979018ea134a80d76457293f67478a877a388b8751cd50394a2138fd3727bd02), [refund](https://stellar.expert/explorer/testnet/tx/108fc8244b3ab1e0ac2be1cadf93b6696ac98646579de29ab65a9b6777b52757) |
| 0 XLM | Beneficiary claim cost. Sponsored account, sponsored trustline, fee-bump pays the fee. | [Zero-XLM claim tx](https://stellar.expert/explorer/testnet/tx/8d8e584bac69d82c8e46c76f55550e7da7126b2cb90c666e70286211defadf91) (original rehearsal contract, see proof below) |
| 31 + 2 tests, 22/22 back-test | Contract tests plus a fresh-wallet end-to-end back-test through the live APIs. | `contracts/`, `prep/proof-backtest.json` |

## Judges start here (about 3 minutes)

1. **0:00 Watch the refusal first.** Demo video, 2:02, refusal in the
   opening seconds: [youtu.be/B8S-mBV3d30](https://youtu.be/B8S-mBV3d30)
2. **2:05 Open the real bill.** Friendsgiving, paid 981 of 690, every
   contributor line links to its transaction:
   [getcuota.vercel.app/pool/1?c=caeluoya](https://getcuota.vercel.app/pool/1?c=caeluoya)
3. **2:35 Try it with no wallet.** Live app, labelled demo wallet built
   in, create a bill and pay a share:
   [getcuota.vercel.app](https://getcuota.vercel.app)

The judge path, adversarial order: organiser cannot claim (no function
exists), wrong wallet or wrong code is refused by the contract, a missed
target refunds contributors via the keeper without anyone begging the
organiser (an unlocked match on a missed bill needs the organiser to
cancel to release the match refund), then the
beneficiary claims at zero XLM.

## Verify in 60 seconds (no keys)

One command re-reads live testnet contract state by RPC simulation and
prints PASS/FAIL lines: Friendsgiving settled, excess returned exactly
291, missed and cancelled crowd pools refunded to zero, CCTP pool
credited then auto-refunded, organiser claim refused with contract
error 10. Nothing is signed or sent.

```bash
cd scripts && npm install && node verify.mjs
```

Proof hashes with explorer links are in the scoreboard above and the
full proof tables below, each hash under the contract it belongs to:
current contract `CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E`,
CCTP adapter `CALSSBVQM37XP4W6UTOZAZLBYVHA3YOZBS2UKV2JITBFE65VLOC7LXPS`,
Friendsgiving on legacy contract
`CAELUOYAEI4IQRJQJVIC5XCQED2XDDS6QVFNAYSXKEYSNVZUAKY24V5B` under its
original terms (beneficiary claimed the full 981, excess included;
pro-rata excess refund protects every bill on the current contract).

## Stellar primitives, load-bearing

| Primitive | What it does in Cuota | Where |
|---|---|---|
| Soroban escrow contract | Holds the pot, immutable beneficiary, no admin or redirect function, all-or-nothing target, pull refunds, matching tranche, cover-my-share, excess refund | `contracts/cuota/src/lib.rs` |
| Sponsored reserves (CAP-33) | Creates the beneficiary account at 0 XLM with a sponsored USDC trustline | `app/src/app/api/sponsor/onboard/route.ts` |
| Fee-bump transaction | Sponsor pays the claim fee; beneficiary signs only their own claim, validated before wrapping | `app/src/app/api/sponsor/claim/route.ts` |
| Circle CCTP adapter | Validates the attested burn message on-chain, calls the forwarder, measures the minted delta, credits the pool in one transaction | `contracts/cctp-adapter/src/lib.rs`, relayer `app/src/app/api/cctp/relay/route.ts` |
| Contract events + storage reads | Contributor lines, receipts, and My bills read from chain state, not a database of record | `app/src/lib/cuota.ts` |
| Keepers | External auto-refund keeper, run hourly through judging (not self-scheduled by this repo), triggers owed refunds; TTL keeper extends storage every 48 hours, before entries archive during judging | `scripts/refund-keeper.mjs`, `scripts/ttl-keeper.mjs` |

## Judging criteria map

| Criterion | Where to see it |
|---|---|
| Working product (30) | Live app with demo wallet, demo video, `node scripts/verify.mjs` PASS lines, proof tables below |
| Innovation (25) | Immutable named-payee escrow plus zero-XLM sponsored claim, conditional matching, cover-my-share, pro-rata excess refund, CCTP crediting into the same pool |
| Market fit (25) | Friendsgiving: 3 real people paid a real group bill with testnet money and the beneficiary claimed. Scripted stress is labelled separately and is not the market-fit claim |
| Code quality (20) | 31 + 2 contract tests, fresh-wallet proof scripts in `scripts/`, machine-readable records in `prep/proof*.json`, honest limits below |

## Costs

The beneficiary needs zero XLM: the sponsor pays account and trustline
reserves and the claim fee. Contributors pay their own Stellar fees
(testnet XLM in this deployment). The refund keeper is run hourly
through judging on an external schedule (this repo does not
self-schedule it) and the TTL keeper every 48 hours; most runs send
nothing and cost nothing beyond
testnet rent when entries need extending. Per-run sponsor fees are
capped, so actions beyond the cap defer to the next run.

## Plain limits

- Testnet only. No real money has moved.
- Demo bills use a test USDC-like asset from our own testnet issuer,
  honestly labelled, not Circle USDC. Circle USDC appears only in the
  CCTP pool. The contract stores the token per pool, so the real USDC
  SAC drops in unchanged.
- Unlocked-match edge case: if a matching tranche unlocks but the
  effective total still misses the target at deadline, the match refund
  path returns 0 until the organiser cancels, which frees the full
  match refund (cancel has no deadline check), after which the match
  refund is eligible in full; in the currently running keeper that
  cancelled-and-unlocked refund still needs a manual trigger (anyone
  can tap it, funds go only to the matcher) until the planner update
  is deployed to the keeper runtime. No live pool is in that state.
  The one-line contract fix is a post-hackathon change, because
  redeploying now would churn the adapter wiring and every proof hash
  days before submission.
- Lost claim code: the code is saved in the organiser's browser and
  shown only to the organiser wallet; the organiser can rotate it before
  claim. Rotation changes only the code hash, never the beneficiary,
  target, or funds. If the organiser and the code are both gone, the
  claim cannot be made; that is the cost of no admin function.
- Refund and excess transfers need the recipient to hold a trustline
  for the pool token; without one the transfer cannot land and the
  keeper retries hourly until it exists (pool 19 proved this).
- Cuota settles in USDC. Bank conversion is the beneficiary's own
  off-ramp step until a licensed anchor or off-ramp partner exists.

## Who it is for

Any group split across cities and countries who already collect money over
chat for one specific bill, and who need the collection to be trustless:
contributors can see the bill fill, the organiser cannot touch the pot, and
the beneficiary can claim through the sponsored flow without buying XLM.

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
   threshold amount by the match deadline; a match that never unlocks
   refunds to the matcher after that deadline. If it unlocks but the
   bill still misses its target, the organiser cancels to release the
   match refund (see Plain limits).
3. When the target is met, the beneficiary claims exactly the target
   amount with their account signature plus the claim code. Sponsored
   reserves create their account at 0 XLM with a sponsored trustline,
   and a fee-bump transaction pays the claim fee, so the beneficiary
   never needs XLM. If the group overfunded, the excess above target
   returns pro-rata to everyone who funded the bill (contributors,
   cover payers, and an unlocked matcher by their share), pull-based
   and idempotent, once the bill is claimed or the deadline passes
   with the target met. Bills created on earlier contracts keep their
   original terms; excess refund applies to bills on the current contract.
4. If the deadline passes short, refunds are pull-based and idempotent:
   anyone can trigger them (the refund keeper does, hourly), funds go
   only to each contributor's wallet on Stellar, a repeat call pays
   zero, and the contributor needs a trustline for the pool token.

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

Crowd/stress pools (2026-12-18 and 2026-12-24, scripted fresh wallets
on the current contract, `prep/proof-crowd-pools.json` +
`prep/proof-crowd-pool8.json` + `prep/proof-crowd-20.json`, scripts
`scripts/crowd-pools.mjs` + `scripts/crowd-20.mjs`): 6 pools, 95
contributor wallets, 95 contributions, 3 conditional match tranches,
5,341.62 test USDC contributed + 410 matched = 5,751.62 test USDC into
escrow, zero failures. Scenarios: pool 8 exact fill 1,345/1,345 claimed (16
wallets); pool 9 match + cover, 800 + 200 match, claimed exactly
1,000 at zero XLM (16); pool 10 missed target, 616.9 refunded in
full + 120 match refund (14); pool 11 overfund 944.45 of 700,
claimed exactly 700, 244.45 excess returned pro-rata (15); pool 12
cancelled, 581.76 refunded + 90 match refund (14); pool 20
"Stress pool: 20 wallets (scripted)" overfund 1,053.51 of 1,000,
claimed exactly 1,000 at zero XLM, 53.51 excess returned pro-rata
to all 20 contributors, repeat excess refund paid 0 (claim tx
`c5ce76be997115c2bad7eea2524652ccbf9f4539296fc1062466c2dc13b9669c`).
These are
scripted stress tests with our own test token, not real users.
Friendsgiving (3 real people, 981 of 690, claimed) is separate and
not counted in any number above. Receipt nickname labels in the
proof are stress-script labels for rendering variety (55 of 79 crowd-pool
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
(2026-12-17, superseded later that day by the CCTP contract above;
the current contract carries the same cover code plus CCTP crediting
and excess refund):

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

Reproduce the original testnet proof (generates fresh testnet keys,
friendbot funded, secrets written to a gitignored local file; note it
overwrites `prep/proof.json` with the fresh run):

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
reads each entry's remaining TTL, bumps anything under 200k ledgers
to 500k (about 29 days) with `ExtendFootprintTtl`, and attempts
`RestoreFootprint` for anything already archived. It is idempotent
(long-lived entries are skipped) and supports `--dry-run`. First
real run 2026-12-18: 85 entries tracked across six generations, 45
bumped (remaining 73k-82k to 500k ledgers), 40 skipped, none
archived, about 191 testnet XLM in rent fees. Run every 48 hours through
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
Run hourly through judging on an external schedule (the repo does
not self-schedule it); most runs send nothing and cost 0. Legacy
pools whose contributor events have aged out of RPC retention, and
cancelled bills with an unlocked match (eligible after organiser
cancellation), currently need a manual trigger until the planner
update is in the running keeper; refunds without a recipient
trustline, and actions beyond the per-run sponsor fee cap, defer
to a later run.

```bash
cd scripts && node refund-keeper.mjs --dry-run
cd scripts && node refund-keeper.mjs
```

## Cross-chain contributions (CCTP, testnet)

A bill created in Circle USDC (testnet) can be paid by a CCTP burn.
The adapter accepts Base Sepolia (domain 6) and Solana devnet
(domain 5) source messages; the proven end-to-end path and the site
burn parameters are Base Sepolia. Solana devnet is adapter-supported,
not yet proven live. The payer burns USDC with `depositForBurnWithHook`:
destination domain 27 (Stellar), mintRecipient and destinationCaller both
set to Circle's CctpForwarder raw id, and hook data naming the Cuota
adapter plus a payload with the pool id, contributor, and fallback
address. Circle attests; anyone (the site relayer does it for you) calls
the adapter's `execute(message, attestation)`, which validates the whole
message on-chain, calls the forwarder, measures the minted delta, and
credits the pool in the same Stellar transaction. If the bill has
closed, the money goes to the fallback address on Stellar instead
(not back to the source chain; the fallback needs a Circle USDC
trustline to receive it). If a mint is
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
- Bank payout. Cuota settles in USDC today; bank payout needs a licensed
  anchor or off-ramp partner and is not claimed anywhere in the product.

## Originality

Built during Stellar Hacks: Full Orbit (started 2026-12-15). The escrow
contract, sponsored zero-XLM claim flow, and frontend are original work for
this event, using the public Soroban SDK, Stellar JS SDK, Next.js, and
Font Awesome under their licences. AI assistance was used during
development; claims above are backed by the testnet transactions in the
`prep/proof*.json` records and re-readable with `scripts/verify.mjs`.

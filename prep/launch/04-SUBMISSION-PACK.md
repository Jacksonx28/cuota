# Step 4: DoraHacks submission pack (paste-ready)

Event: Stellar Hacks: Full Orbit. Deadline 29 Dec 2026, 21:00 WAT.
Target submit: 27 Dec. Jackson signs in, links wallet, ticks terms,
presses submit himself. Muse never does those steps.

## Fields

Title: Cuota
Tagline: Everyone pays their share. Nobody holds the money.
Demo video (public, fixed cut re-uploaded 23 Dec 2026): https://youtu.be/B8S-mBV3d30

Description:
A group bill where the organiser never touches the money, the named
beneficiary claims at zero XLM, and a missed target refunds
contributors automatically via the keeper; if a match unlocks but the bill still misses, the organiser cancels to release the match refund.

Scoreboard (Stellar testnet, honest labels): 3 real people paid the
Friendsgiving bill 981 against a 690 target and the beneficiary
claimed. Separately, 6 scripted crowd pools, 95 stress wallets,
5,751.62 test USDC into escrow, zero failures (scripted stress, not
real users). Overfund proof: beneficiary claimed exactly 690, excess
291 returned pro-rata. CCTP loop closed: 1 Circle USDC burned on Base
Sepolia, credited to Stellar pool 19, target missed, the 1 USDC was
refunded to the contributor on Stellar (not back to Base).

Today the organiser holds the pot in a personal account and refunds
are manual. Cuota removes the holder.

Cuota lets family, friends, classmates, teammates, or any group pool
USDC toward one named bill: rent, school fees, a hospital bill, a trip,
an event levy, a wedding contribution. Anyone with the pool link can
view the bill and pay their share. Funds sit in a Soroban escrow
contract on Stellar, not in the organiser's account. The contract pays
only the beneficiary named at creation; there is no admin, redirect, or
payee-change function. If the target is missed by the deadline, every
contributor is refunded automatically via the keeper. One edge case: if a match unlocks but the bill still misses its target, the organiser cancels to release the match refund.

The beneficiary claims with their account signature plus a claim code
whose hash is stored on-chain. Sponsored reserves create their account
at 0 XLM with a sponsored trustline, and a fee-bump transaction pays the
claim fee, so claiming costs zero XLM, including for existing accounts
without a trustline. A conditional matching tranche unlocks only if the
group reaches a threshold by the match deadline; a match that never
unlocks refunds to the matcher after that deadline, and an unlocked
match on a missed bill is freed by organiser cancel. The organiser
can cancel while the target is unmet, including after a missed
deadline, which refunds contributors and the matcher (pull-based,
keeper-triggered) and pays the organiser nothing. A contributor exit uses a
48-hour withdrawal delay that a majority vote of other contributors can
waive, void if the target is met. A contributor can ask someone to
cover their share through a cover link: the bill credits their line
while refund and withdrawal rights stay with the payer. Cross-chain
USDC contributions via Circle CCTP are proven end to end on testnet:
1 USDC burned on Base Sepolia, Circle attested, pool 19 credited on
Stellar (hashes in proof section). Lost claim codes can be rotated by
the organiser before claim without moving funds or changing the payee.

Global product: the rails are Stellar, amounts are in USDC.
Bank conversion is the beneficiary's own off-ramp step until a
licensed partner exists.

Tech stack: Soroban smart contract (Rust, soroban-sdk), Stellar testnet,
sponsored reserves (CAP-33), fee-bump transactions, Next.js frontend,
Freighter wallet plus labelled demo wallet, contract events and storage reads for
the contributor list, receipts, and My bills, sponsor service for
zero-XLM onboarding.

Links:
- Live app: https://getcuota.vercel.app
- Repo: https://github.com/Jacksonx28/cuota
- How it works: https://getcuota.vercel.app/how-it-works
- Demo video (2:02, refusal first): https://youtu.be/B8S-mBV3d30
- Real pool (Friendsgiving, claimed): https://getcuota.vercel.app/pool/1?c=caeluoya
- Crowd stress pools (scripted, labelled): pool 8 exact fill, pool 9 match+cover, pool 10 missed refunds, pool 11 overfund excess, pool 12 cancelled refunds, pool 20 20-wallet overfund, all ?c=ccd3zv

Verify in 60 seconds, no keys: clone the repo, then
cd scripts && npm install && node verify.mjs
Read-only RPC simulation prints PASS lines for Friendsgiving settled,
excess returned exactly 291, missed and cancelled crowd pools
refunded, CCTP pool credited then auto-refunded, organiser claim
refused (contract error 10). Criteria map and evidence table are at
the top of the repo README: Working product 30, Innovation 25,
Market fit 25 (Friendsgiving real people, stress labelled apart),
Code quality 20.

Contract ID (Stellar testnet):
CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E
CCTP adapter: CALSSBVQM37XP4W6UTOZAZLBYVHA3YOZBS2UKV2JITBFE65VLOC7LXPS
Earlier bills (incl. Friendsgiving on CAELUOYAEI4IQRJQJVIC5XCQED2XDDS6QVFNAYSXKEYSNVZUAKY24V5B)
stay reachable under contract-tagged links under their original terms.
Test token SAC (own testnet issuer, honestly not Circle USDC):
CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK

## Proof tx table (testnet, from repo prep/ records; first five rows are the 2026-12-15 original rehearsal contract CDWXQ67K...KGTHE)

| Proof | Tx |
|---|---|
| Zero-XLM claim, fee-bump, 60 received, XLM 0 before/after | 8d8e584bac69d82c8e46c76f55550e7da7126b2cb90c666e70286211defadf91 |
| Sponsored beneficiary created at 0 XLM | 8975de72885c4d2714268e68019e77fcad6001db3b216cbbd8626993f88a9ad5 |
| Contribution that unlocked match | 21a661abbb592ab4012b37181a805fd81d2b7ab07521b10a7f1616e1ad6ab53b |
| Missed-target refund, repeat pays 0 | 917af44356ffd84afdc5382d3dc6e903883e511d63a8884a7dc4386583cb3176 |
| Match refund on miss | efa803ce31639ff549eba9bc89ca9ea673c7640621df9999ee9ae106654c9fb8 |
| Cover claim incl. covered money + match, on cover contract CBN7XSNO...F5BKCRF (superseded; current contract carries cover plus CCTP and excess refund) | 9a6cf3e71a997b11d573b6efcf107b6160733535cedae26e654ea712f7107e96 |
| Friendsgiving real pool: 312 + 269 + 400 cover = 981 of 690, beneficiary claimed 981 (original terms) | aed071f336b43cb1e3bdaeefc1056861b4ce2406fc767f315513c6f3a979d3de |
| Excess refund proof claim exactly 690 of 981 (current contract) | 9110cf9d0bff274f7eb613fe7aebbe147545b36a1fb23e5b4a2c89fb0fed183e |
| Excess refunds sum exactly 291 pro-rata | dd4d76b5830f1f21c3ca3efe9744b54b086e1f5ca29cc80c7ef0dbbb30c93d24, d8c3e76a4a7a5976a5e184c3fa281040832e69853b9a126758ed9291ef00ba6d, 73fe71334a23fb205860b76097c35b5d2b6fdfb580f03efc95249db34be55a92 |
| Back-test zero-XLM claim exactly target 100 (live APIs, 22/22) | a95edfe3a07620274cd66a70a1ca24b07deb204d75611111cc4cece0be9229da |
| Crowd pool 9 match+cover claim exactly 1,000 at zero XLM (16 scripted wallets) | 7c25d7a17cfdeb1b3b1c18bcd957e5121e82eb33a3f3bfc61c5b3cbae4172e34 |
| Crowd pool 11 overfund claim exactly 700 of 944.45, 244.45 excess pro-rata (15 scripted wallets) | d9a7c64173d63820f59470d9ce30f8f4b6a3117eb8760c8220e6c7f70d8bc155 |
| Crowd pool 12 cancelled, 581.76 + 90 match refunded (14 scripted wallets) | cancel 11b26843940ca511408ae0fc6e8cbdf834e1da72ef2d2ffb63fa6a5030a92612 |

Contract tests 31 Cuota + 2 CCTP adapter. Fresh-wallet proofs:
proof-excess.json 17/17, proof-backtest.json 22/22 through live APIs,
proof-crowd-pools.json + proof-crowd-20.json: 6 scripted crowd
pools, 95 wallets, 5,751.62 test USDC into escrow, zero failures
(scripted stress, not real users; Friendsgiving 3 real people
separate). Latest: pool 20, 20 scripted wallets, 1,053.51 of 1,000,
claimed exactly 1,000 at zero XLM, 53.51 excess returned pro-rata,
claim c5ce76be997115c2bad7eea2524652ccbf9f4539296fc1062466c2dc13b9669c
(sponsor-drain hole found in back-test and capped). Scenario sweep:
prep/SCENARIOS.md in repo.

## Honest not-built section

- Testnet only, no real money moved. Demo bills use test USDC from
  our own issuer, not Circle USDC; Circle USDC appears only in the
  CCTP pool.
- No licensed off-ramp partner yet.
- CCTP cross-chain contributions proven end to end on testnet 2026-12-19: Base Sepolia burn 0xcc72e74f8aefb5a7c068e8ba0de07a4ca89363ded54763874434239059938e56 (1 USDC), Iris attestation complete, relay Stellar tx 979018ea134a80d76457293f67478a877a388b8751cd50394a2138fd3727bd02, pool 19 credited 1 USDC.
- Muxed bill addresses and contribution credit passport deferred.
- Cover-my-share links built and proven 2026-12-17 (prep/proof-cover.json, 13/13 fresh-wallet rows; refund and withdrawal rights follow the payer).
- Sponsor service rate limits are durable (Upstash) in production.
- Unlocked-match edge case: match unlocked but target missed at deadline needs organiser cancel to make the match refund eligible (cancel has no deadline check, then the full match is refundable; currently a manual trigger, anyone can tap it, until the keeper planner update is in the running keeper). No live pool in that state; one-line contract fix post-hackathon to avoid adapter and proof churn before submission.
- Costs: sponsor pays beneficiary reserves and claim fee, beneficiary zero XLM; external refund keeper run hourly through judging (repo does not self-schedule it; legacy pools with aged-out contributor events need a manual trigger, missing recipient trustlines and the per-run sponsor fee cap defer actions to a later run), TTL keeper every 48 hours through judging.
- Jackson's redesign shipped live 2026-12-17 (scroll story, receipt studio, mobile drawer).

## Jackson-only checklist

1. DONE: Freighter pass, Friendsgiving created and paid by Jackson.
2. DONE: real pool claimed, proof hashes above.
3. Launch thread: Jackson posts it himself (posted https://x.com/kingjackson_eth/status/2135638789212999712),
   link added to submission if asked.
4. Demo video recorded, approved, uploaded, link added above.
5. DoraHacks sign-in, wallet link, terms tick, submit: Jackson himself.
6. Screenshot the submitted page, save it, note the time WAT.
7. Funded Stellar mainnet wallet ready in case of a prize claim.

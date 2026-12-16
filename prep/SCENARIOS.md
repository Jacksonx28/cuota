# Cuota scenario stress test round 2 (2026-12-16)

Regression-first, per Jackson: each fixed bug gets a scenario that would have
failed before the fix, then realistic use cases on top. Run against live
https://getcuota.vercel.app APIs + testnet contract
CCU7FMRR5VNOX6Z3PA6UXBHJHH7ISHP3LIMXLBUESY2GSDMZD3UNRFLW with fresh
wallets (18 personas round 1, 11 round 2). Scripts:
scripts/scenarios.mjs, scripts/scenarios-deadlines.mjs.
Proof: prep/proof-scenarios-deadlines.json (round 2 tx hashes below;
round 1 rows passed in-run, script crashed on hospital timing before
writing its proof file, so round 1 hashes are not all recorded here).

## Regression scenarios (fixed bugs)

| ID | Scenario | Result | Friction / notes |
|---|---|---|---|
| R1 | Bad union switch 4: decode Jackson's Freighter create tx 4de31571…c495 confirmation polling | PASS, SUCCESS returnValue 4 | Root cause was SDK 13.3 meta v4; now 17.5 |
| R2 | Claim code lowercase, no dashes, sponsor onboard | PASS, onboard 200 | Normalisation client + server |
| R3 | Amount parsing: 1e3, -5, +5, 1.12345678, 0, empty, abc rejected; 25.5, .5, 60, 0.0000001 exact | PASS 11/11 | |
| R4 | Demo bill maths 265 + 150 match = 415 of 600 | PASS live page | |
| R5 | Invalid address to demo fund | PASS 400 plain words | |
| R6 | Code rotation old dies, new claims | PASS (U9 pool) | |
| R7 | Sponsor abuse: malformed claim | PASS 400 | Unknown pool 404 and wrong code 403 proven in prior sweep |
| R8 | Match unlock at exact threshold | PASS (U1, U8a) | |
| R9 | Idempotent refunds, repeat pays 0 | PASS (U3 pool) | Match refund repeat also 0 (U8b) |

## Use-case scenarios

| ID | Scenario | Result | Friction / notes |
|---|---|---|---|
| U1 | Siblings abroad pool mum rent 300, uncle matcher 60 unlocks at 240, landlord zero-XLM claim | PASS, claimed 300, XLM 0 before/after | Match locked at 190, unlocked at exact 240 |
| U2 | Friends trip, 5 uneven contributors, overfund 220 vs target 200 | PASS, beneficiary received full 220 | Excess goes to beneficiary, no cap or excess refund. UI copy fixed this round to say so (Bill + ContributeForm) |
| U3 | Classmates levy, 6 small contributions 45 vs 120, deadline missed | PASS, all refunded 45, repeat 0 | Refund txs 97e6dc34…, 78bb07e9…, 080e2c37…, c42ad02c…, 5e10c5df…, ef208089… |
| U4 | Wedding 80 met in time, claim after deadline | PASS, claimed 80 | Create d080083b…, claim f9c28450… |
| U5 | Hospital deposit 70, final 30 landed ~20s before deadline | PASS, claimed 70 zero-XLM | Create 7090a519…, last contribution 0cb1f8fa…, claim b3110a80… |
| U6 | Roommates: organiser redirect, leaked code stranger, beneficiary wrong code | PASS, #10 / #10 / #11 | No redirect path exists |
| U7 | Community fundraiser, stranger contributes twice, contributor list from events | PASS, live page 57 of 150 | |
| U8a | Match missed by 1 locked, exact hit unlocks, matcher also contributes | PASS | |
| U8b | Match missed by 1 at deadline, matcher refunded | PASS 40, repeat 0 | 9ffc7e9a…, 5f1cb332… |
| U9 | Code lost, organiser rotates, old fails, new works, non-organiser rotate fails | PASS #16 / #11 / claimed | |
| U10a | Beneficiary funded wallet + trustline, direct claim no sponsor | PASS +40 | |
| U10b | Beneficiary account exists, no trustline | PASS with friction | Claim simulation fails; needs guided trustline add in claim UI. Sponsor onboard only creates new accounts. Weak leg |
| U11a | Double claim, contribute after claim | PASS both #8 | |
| U11b | Double contribute click, identical envelope replay | PASS, total 10 not 20 | Protocol sequence protects |
| U11c | Contribute after deadline | PASS #7 | |
| U12 | Mobile 390px create/pool/claim/receipt screenshots | PASS, clean, no overflow | prep/scenario-*-mobile.png, local build (live headless blocked by proxy) |

## Bugs found this round

1. Overfund excess was silent in UI. Fixed: Bill shows "Target passed,
   X over, beneficiary claims full amount, excess included";
   ContributeForm hint says amounts over target go to beneficiary.
2. Beneficiary with existing account but no trustline has no guided
   path in claim UI (simulation error only). Not fixed this round;
   recommended next: detect trustline in claim flow, offer one-tap
   sponsored trustline sandwich for existing accounts.
3. Scenario script timing: round 1 hospital pool expired before its
   last-minute step because earlier scenarios overran. Test harness
   issue, not product. Rerun controlled, passed.

## Readiness score (honest, Stellar rubric)

- Working product: 26/30. Every core flow proven live with fresh
  wallets, refusals included. Deductions: Freighter path proven once
  by Jackson, not by us end to end; no-trustline beneficiary friction.
- Innovation: 20/25. Zero-XLM beneficiary claim, conditional match,
  code rotation, immutable payee. Deductions: threshold escrow itself
  exists on Stellar; differentiation is the stack, not one primitive.
- Market fit: 18/25. Story and personas are real, behaviour proven
  with testnet people we created. No real group has used it yet;
  that is the biggest remaining lever before Dec 29.
- Code quality: 16/20. 16/16 contract tests, regression + scenario
  scripts in repo, honest README. Deductions: sponsor service is
  single-instance in-memory rate limits; demo token is own issuer.

Total: 80/100. Weak legs in order: real pool with real people,
no-trustline beneficiary guidance, Freighter repeat pass, CCTP stretch
not built, naira off-ramp partner later (never pitched).

## Addendum (2026-12-16, proven 11/11 and shipped)

U10b fix shipped on top of a57c283:
sponsor onboard now accepts the sponsored trustline sandwich for an
existing account (begin / changeTrust / end, beneficiary-signed,
claim-code and immutable-beneficiary gated, idempotent), and the claim
page detects the missing trustline and offers one-tap set up and
claim. Proof scripts/prove-trustline.mjs rows T0 to T10 passed 11/11
on 2026-12-16 with fresh wallets (pool 24 existing-account, pool 25
zero-XLM regression); hashes in prep/proof-trustline.json, detail in
prep/TRUSTLINE_FIX.md.

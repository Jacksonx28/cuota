# Cuota feature audit (Phase 2, 2026-12-15)

Jackson direction: redesign later by Jackson, features first. Audience is
anyone with the link: family, friends, classmates, teammates, community,
any shared bill. Not family-only.

Status key: done / partial / missing. Audited against design v1 + S-rank
stack in ~/workspace/stellar-hacks/HACK.md before Phase 2 work; final
status column updated at end of Phase 2.

| # | Feature | Phase 1 state | Phase 2 final |
|---|---------|---------------|---------------|
| 1 | Soroban escrow, immutable beneficiary, no admin/redirect | done, 15/15 tests, testnet deployed | done |
| 2 | Beneficiary != organizer enforced | done | done |
| 3 | All-or-nothing target + deadline | done | done |
| 4 | Claim = beneficiary auth + claim-code preimage, single-use | done on-chain via script | done, UI + sponsor endpoint |
| 5 | Pull-based idempotent refunds, anyone triggers | done on-chain via script | done, UI triggers |
| 6 | Conditional matching tranche prefund/unlock/refund | done on-chain via script | done, UI prefund + refund |
| 7 | Sponsored zero-XLM beneficiary (account + trustline + fee-bump) | done via script only | done via HTTP endpoints |
| 8 | Storage TTL extension hot paths | done | done |
| 9 | Contract events create/contribute/match/claim/refund | done (emitted, unused by UI) | done, UI reads events |
| 10 | Frontend reads live pool from testnet RPC | done | done |
| 11 | Honest chain-unreachable / not-found states | done | done |
| 12 | Demo bill labelled sample data | done | done |
| 13 | OG/Twitter tags + og image (site-wide) | done | done |
| 14 | Freighter connect (address only) | partial | done, signing bound (extension untested here) |
| 15 | Create pool write from UI | missing (honest not-bound) | done |
| 16 | Contribute write from UI | missing (honest not-bound) | done |
| 17 | Prefund match write from UI | missing | done |
| 18 | Claim write from UI | missing (honest not-bound) | done via sponsor fee-bump |
| 19 | Refund / match-refund trigger from UI | missing | done |
| 20 | Demo signer fallback for judges without Freighter | missing | done, in-browser testnet keypair + HTTP funding |
| 21 | Tx pending/success/failure + explorer link on writes | missing | done |
| 22 | Sponsor HTTP endpoint: onboard beneficiary (0 XLM + trustline), gated by claim link/code | missing | done |
| 23 | Sponsor HTTP endpoint: fee-bump beneficiary-signed claim, refuses non-claim txs | missing | done |
| 24 | Sponsor key from env only, rate-limited | missing | done |
| 25 | Pool share/copy link + QR + WhatsApp share text | missing | done |
| 26 | Claim link for beneficiary | missing | done, code in link fragment |
| 27 | Per-pool OG metadata | missing | done |
| 28 | Contributor list from real chain events on live pools | missing (empty list) | done |
| 29 | Receipt page from real chain state/events | partial (demo + status only) | done, event record on receipt |
| 30 | Audience copy: family, friends, any group with the link | partial (family-leaning) | done |
| 31 | Examples: rent, fees, hospital, trip, event levy, wedding | partial | done |
| 32 | Mobile-first 390px + desktop | done v1 | done, screenshots phase2 |
| 33 | Font Awesome, no emojis, no em dashes | done | done |
| 34 | CCTP cross-chain contributions | missing, stretch | see row 47 |
| 35 | Muxed bill address | missing, optional | optional, not Phase 2 |
| 36 | Contribution credit passport | missing, deferred | deferred |
| 37 | Real pool with real contributors | missing | Jackson recruitment |
| 38 | Public repo + Vercel deploy | missing | awaiting Jackson approval |
| 39 | Naira payout | not built, never pitched without licensed partner | unchanged |
| 40 | Claim-code recovery (browser memory + organiser rotation) | missing | done 2026-12-16, live |
| 41 | No-trustline beneficiary sponsored setup | missing | done 2026-12-16, 11/11 proof |
| 42 | Wallet persistence on refresh + wallet menu disconnect | missing | done 2026-12-16/17, live |
| 43 | Four-page nav, How it works, My bills, mobile sidebar | missing | done 2026-12-16/17, live |
| 44 | Organiser cancel with full refunds | missing | done 2026-12-16, live |
| 45 | Contributor exit: 48h delay + majority vote waiver | missing | done 2026-12-16, live |
| 46 | Cover-my-share links (payer holds refund/withdrawal rights) | designed 2026-12-16 | done 2026-12-17, contract contribute_for + get_cover, 25/25 tests, fresh-wallet proof prep/proof-cover.json |
| 47 | CCTP cross-chain contributions | stretch | done as testnet beta 2026-12-17: adapter CDCBJUL35TMLLIB3IDANLB4MRLODMWY5CBWD2CMREHIKGAJZ4F7UGZF7, relayer endpoint, hook builder UI, Circle-USDC pool creation, sponsored Circle trustline; unit-proven execute/reconcile, live rejection proof 8/8; end-to-end burn unproven (captcha faucets), labelled beta |
| 48 | Pro-rata excess refund (beneficiary claims exactly target) | missing | done 2026-12-18: contract CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E + adapter CALSSBVQM37XP4W6UTOZAZLBYVHA3YOZBS2UKV2JITBFE65VLOC7LXPS, 31/31 tests, fresh-wallet proof 17/17 prep/proof-excess.json (981/690, claim 690, excess 291); old bills keep original terms |
| 49 | Beneficiary claim link organiser-only in ShareBill | missing | done 2026-12-18: donors/disconnected see pool link/QR/WhatsApp/share text only |

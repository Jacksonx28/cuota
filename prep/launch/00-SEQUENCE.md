# Cuota go-to-market sequence (prepared 2026-12-16)

Deadline: Stellar Hacks: Full Orbit submission, 29 Dec 2026, 21:00 WAT.
Nothing here is posted, submitted, or sent. Every step waits for Jackson's tap.

Verified live before writing (2026-12-16): getcuota.vercel.app 200,
/how-it-works 200, /my-bills 200, github.com/Jacksonx28/cuota 200.
Live contract: CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E
(Stellar testnet, excess-refund generation, 2026-12-18). CCTP adapter:
CALSSBVQM37XP4W6UTOZAZLBYVHA3YOZBS2UKV2JITBFE65VLOC7LXPS.
Contract tests 31 Cuota + 2 adapter. Earlier bills stay reachable under
contract-tagged links and keep their original terms.

## The order, and why

0. DONE 2026-12-18: Jackson's Freighter pass in anger. He created
   Friendsgiving, paid 312, found the My bills, settlement-state and
   claim-page bugs live; all fixed same day.
1. DONE 2026-12-18: real-people pool. Friendsgiving, target 690 test
   USDC, three people paid 312 + 269 + 400 covering Tanjiro = 981,
   beneficiary claimed 981 under that bill's original terms.
   https://getcuota.vercel.app/pool/1
   Claim tx aed071f336b43cb1e3bdaeefc1056861b4ce2406fc767f315513c6f3a979d3de
   The overfund exposed the excess gap; new bills now claim exactly
   target and return excess pro-rata (proof-excess.json, 17/17).
   Backend back-test 22/22 fresh-wallet rows live (proof-backtest.json);
   sponsor-drain hole found and capped.
2. Launch thread (02-LAUNCH-THREAD.md). Post only after the real pool
   exists, so the thread can link a bill real people paid into.
3. Demo video (03-DEMO-VIDEO-SCRIPT.md). Record after the real pool so
   the refusal and claim shots can use real names and amounts.
4. Submission pack (04-SUBMISSION-PACK.md). Paste fields, Jackson signs
   in, ticks terms, submits himself. Target submit date: 27 Dec, two
   days of buffer.

Cover-my-share, CCTP testnet, proven end to end, and Jackson's redesign all shipped
live 2026-12-17. Optional extra gate: Jackson's faucet claim (Base
Sepolia USDC + test ETH) to prove the CCTP burn end to end. Until then
CCTP proven end to end 2026-12-19 (pool 19, 1 USDC); testnet, small amounts.

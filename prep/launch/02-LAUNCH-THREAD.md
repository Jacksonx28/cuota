# Step 2: Launch thread (paste-ready, post after real pool exists)

Best time: weekday 19:00 to 21:00 WAT, when Nigerian and diaspora
timelines overlap. Post from @Kingjackson_eth. Real pool artefacts filled in 2026-12-18. Nothing auto-posts.

Post 1 (media: landing screenshot or bill mid-fill)
Everyone pays their share. Nobody holds the money.
Cuota is live on Stellar testnet: family, friends, any group pools for
one named bill. The organiser can never touch the pot, and if the target
is missed, everyone is refunded automatically.
https://getcuota.vercel.app

Post 2 (media: PAID stamp receipt)
The beneficiary needs no funded wallet. They claim with a code at zero
XLM: sponsored account, sponsored trustline, fee-bump pays the fee.
Wrong code or wrong account, the contract refuses. Organiser tries to
redirect, there is no function to call.

Post 3 (media: MATCH UNLOCKED stamp)
A friend can prefund a conditional matching pledge: it unlocks only when
the group reaches a threshold, and refunds to the matcher if they do not.
"I will help if others do" as a contract, not a promise.

Post 4 (media: My bills screenshot)
Commit, with a dignified exit. Organiser can cancel before target and
everyone refunds. A contributor can request withdrawal: 48-hour cooling
window, group vote can waive it, nobody gets trapped after a fallout.

Post 5 (media: cover line on the bill)
Short this month? Ask someone to cover your share. They pay through
your link, the bill credits your line, and refund rights stay with
whoever actually paid. No IOU spreadsheet, no organiser holding cash.
Cross-chain USDC contributions work too: Base Sepolia burn to Stellar pool credit, proven.

Post 6 (media: Friendsgiving paid receipt)
Real people, testnet money, honest about it. Friendsgiving: target 690,
three of us paid 312 + 269 + 400 covering a friend's share = 981.
Beneficiary claimed, organiser never touched it:
https://getcuota.vercel.app/pool/1
Then we fixed what overfunding exposed: new bills pay the beneficiary
exactly the target and return the excess pro-rata to contributors.
Stress-tested separately, honestly labelled: 5 scripted crowd pools,
75 fresh wallets, 4,698.11 test USDC into escrow, zero failures:
exact fill, match+cover, missed refunds, overfund excess, cancelled
refunds. Scripted wallets, not real users; Friendsgiving above is
the real-people pool.

Post 7 (no media, proof links)
Built for Stellar Hacks: Full Orbit.
Live: https://getcuota.vercel.app
Code: https://github.com/Jacksonx28/cuota
Contract (testnet): CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E
31 + 2 contract tests, fresh-wallet proofs in the repo.

Post 8 (reply-bait closer)
Every group chat has one person holding the pot and one fight about where
it went. What is the worst group-money story you have seen?
Cuota exists so that fight cannot happen. Try a bill, tell me what breaks.

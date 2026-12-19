# Step 3: Demo video script (2:30, refusal first)

Record desktop cropped tight or phone width. One take per shot, cut
hard. Captions burned in. No intro logo, first frame is the refusal.
Say "Stellar testnet" out loud in the first 30 seconds. Never say
naira payout. All amounts below are test USDC, say so once.

Pre-open tabs in this order:
1. https://getcuota.vercel.app/pool/1 (Friendsgiving, Paid 981 of 690)
2. https://getcuota.vercel.app/pool/8?c=ccd3zv (crowd pool, 1,345 of 1,345, 16 wallets; pools 9-12 are the other stress scenarios)
3. https://getcuota.vercel.app/pool/0?c=ccd3zv (excess proof, claimed 690, 291 returned)
4. https://getcuota.vercel.app/my-bills (connected organiser wallet)
5. Explorer: Friendsgiving claim tx aed071f3...79d3de

## Shot list, exact screens and voiceover

0:00 Refusal (25s) — Tab 1, Friendsgiving Paid state.
Show organiser wallet connected, no claim path for the organiser.
Cut to claim page settlement state. Wrong wallet plus correct code
was proven rejected, contract error 10 WrongBeneficiary, sponsor
endpoint 403 (scripts/wrong-beneficiary-proof.mjs).
VO: "I organised this collection on Stellar testnet. I cannot take
the money. No button, no admin function, no redirect. The contract
only pays the beneficiary named when the bill was created, and even
the right claim code in the wrong wallet gets refused."

0:25 The real bill (25s) — Tab 1, scroll contributor lines.
312 organiser, 269, 400 cover for Tanjiro's share. Tap a tx hash,
explorer opens. Receipt actions: copy, share, download PNG.
VO: "Three real people paid this Friendsgiving bill, 981 against a
690 target, and the beneficiary claimed it. Every line links to its
transaction. Anyone with the link can pay a share and watch it fill."

0:50 Crowd (20s) — Tab 2, pool 8.
Scroll 16 contributor lines: 13, 15.7, 0.37, 7.77, 99.99 and the
rest, exact fill 1,345 of 1,345.
VO: "Sixteen wallets here, messy decimal amounts, exact fill.
Across five scripted crowd pools: 75 fresh wallets, 4,698 test
USDC into escrow, zero failures, match, cover, refunds, excess
all settled. Scripted stress, labelled as such; Friendsgiving
was the real people. The escrow does not care either way."

1:10 Match and cover (20s) — How it works page, match and cover cards,
or back-test pool. Keep it visual, no live timing dependency.
VO: "A matching pledge unlocks only when the group proves itself.
Short this month? A friend covers your share through your link, the
bill credits your line, refund rights stay with the payer."

1:30 Zero-XLM claim (25s) — Claim flow on a fresh demo bill or
rehearsal capture, labelled on screen if pre-recorded.
Beneficiary balance before: 0 XLM. After claim: full amount, still
0 XLM. Sponsored account, sponsored trustline, fee-bump.
VO: "The beneficiary never bought crypto. Sponsored account,
sponsored trustline, fee-bump pays the fee. They claim with their
account plus the code, at zero XLM."

1:55 Excess refund (20s) — Tab 3, pool 0 settlement.
981 raised against 690, beneficiary claimed exactly 690, excess
92.55 + 79.80 + 118.65 = 291 returned pro-rata.
VO: "Overfund by accident? The beneficiary gets the bill amount.
The rest returns to the people who paid, proportionally, nobody
has to chase anybody."

2:15 Refund, cancel, exit (20s) — Settlement states montage:
missed deadline refunds, CANCELLED stamp, withdrawal countdown.
VO: "Miss the target and everyone refunds. Organiser cancels, same
thing. Want out early? A 48-hour cooling window the group can vote
to waive. Nobody is trapped, nobody can rug."

2:35 Close (15s) — Tab 4 My bills, then landing hero.
VO: "Cuota. Everyone pays their share. Nobody holds the money.
Live on Stellar testnet at getcuota.vercel.app, contract and proof
hashes in the README."

Total 2:50 with cuts; trim match/cover to 10s and crowd scroll to
15s for a strict 2:30. Hard cap 5:00 per rules, target 2:30.

## Recording checklist

- Tabs pre-opened in order above, organiser wallet connected,
  notifications off, zoom set, captions planned.
- Claim code for any live claim shot ready offline, never on screen.
- Say testnet and test USDC once. Never say naira payout.
- CCTP: show pool 19 CCTP credit (1 USDC, Base Sepolia burn hash in proof)
  if the burn proof has landed by recording day; otherwise omit.
- Export 1080p, upload unlisted first, Jackson approves before public.
- Thumbnail: PAID stamp on Friendsgiving, three words max.

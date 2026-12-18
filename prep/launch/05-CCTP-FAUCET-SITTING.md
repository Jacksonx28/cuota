# Step 5: CCTP faucet sitting (Jackson, about 15 minutes plus attestation wait)

Goal: prove the cross-chain burn leg end to end. Base Sepolia USDC
burns, Circle attests, Stellar mints, Cuota pool credits. Everything
testnet, no card anywhere. Verified live 2026-12-18.

Send Shadow only: your EVM wallet address, faucet tx hashes, burn tx
hash. Never send keys or seed phrases.

## Before you start

- EVM wallet (MetaMask or similar) you control.
- A Circle-USDC bill on getcuota.vercel.app (create one, token choice
  Circle USDC; demo-token bills cannot take CCTP). Note its pool link.
- Your Stellar contributor address with Circle USDC trustline added
  (panel warns if missing; needed for fallback refund).

## 1. Base Sepolia ETH for gas (pick one)

Chain: Base Sepolia, chain ID 84532, RPC https://sepolia.base.org

- Alchemy: https://www.alchemy.com/faucets/base-sepolia
  0.1 ETH per 24h, no account. Needs 0.001+ ETH and activity on
  Ethereum mainnet.
- If wallet is mainnet-empty, Coinbase CDP:
  https://portal.cdp.coinbase.com/onchain-tools/faucet
  0.0001 ETH per claim, free account, no card, no mainnet balance.
  One claim likely covers both transactions.

## 2. Test USDC from Circle

https://faucet.circle.com
Pick USDC, network **Base Sepolia** (not Ethereum Sepolia, Cuota
adapter accepts Base Sepolia domain 6 and Solana devnet only).
Paste EVM address, solve captcha. Gives 20 USDC, one request per
2 hours. No account, no card.
Token if balance hides: 0x036CbD53842c5426634e7929541eC2318f3dCF7e

## 3. Copy burn parameters from the bill

Open your Circle-USDC bill, CCTP panel, enter contributor address.
Panel now shows the full copyable burn table (approve + all 8
depositForBurnWithHook args). Values verified byte-exact against
Circle docs 2026-12-18.

## 4. Approve, then burn (two transactions, Base Sepolia)

Use Basescan Sepolia write-contract UI or Remix, wallet connected.

Tx 1, on USDC 0x036CbD53842c5426634e7929541eC2318f3dCF7e:
approve(0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA, amount)
Amount in 6-decimal units: 5 USDC = 5000000. Burn 1 to 5 USDC only.

Tx 2, on TokenMessengerV2 0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA:
depositForBurnWithHook(
  amount,            5000000 for 5 USDC
  destinationDomain, 27
  mintRecipient,     0x3de86ac50b47eaf2840fe23e48179551660fd1072fba6f445d4a6bd7af4ab93e
  burnToken,         0x036CbD53842c5426634e7929541eC2318f3dCF7e
  destinationCaller, 0x3de86ac50b47eaf2840fe23e48179551660fd1072fba6f445d4a6bd7af4ab93e
  maxFee,            0
  minFinalityThreshold, 2000
  hookData,          copied from panel
)
Warning: mintRecipient or destinationCaller wrong means funds stuck
permanently. Copy, do not type. Standard finality is free, attestation
takes about 15 to 19 minutes from Base.

## 5. Relay and verify

Send Shadow the burn tx hash, or paste it into the bill CCTP panel
relay form, domain Base Sepolia. Retryable, already-credited handled.
Shadow verifies: Iris attestation, adapter execute tx, pool credited
exact net amount, contributor line, proof file updated, beta label
removed only if credit lands in pool (fallback refund counts as
honest partial, label stays).

## What remains Jackson-only

Captcha taps, wallet signatures, burn transaction. Shadow cannot and
will not sign from your wallet.

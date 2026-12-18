/**
 * Demo wallet funding (testnet only, clearly labelled in the UI):
 * friendbot XLM for a fresh account, then test USDC from our issuer
 * once the account holds a trustline. Lets judges without Freighter
 * run the whole flow. Rate-limited; tops up only below 100 test USDC.
 */

import * as S from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE } from "@/lib/cuota";
import {
  callerKey,
  horizon,
  isJsonRequest,
  issuerKeypair,
  jsonError,
  rateLimited,
  testAsset,
} from "@/lib/server/stellar";
import {
  badSeqBackoffMs,
  isBadSequenceError,
  withIssuerQueue,
} from "@/lib/server/issuer-queue";

export const dynamic = "force-dynamic";
// Queued top-ups each wait on a ledger close; give a crowd of judges
// room to drain through the issuer queue instead of timing out.
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isJsonRequest(req)) return jsonError("Send JSON.", 415);
  if (rateLimited(callerKey(req, "demo-fund"), 20))
    return jsonError("Too many demo funding requests. Wait a minute.", 429);
  const issuer = issuerKeypair();
  const asset = testAsset();
  if (!issuer || !asset)
    return jsonError("Demo funding is not configured on this server.", 503);

  const body = (await req.json().catch(() => null)) as { address?: unknown } | null;
  const address = typeof body?.address === "string" ? body.address : "";
  if (!S.StrKey.isValidEd25519PublicKey(address))
    return jsonError("Send a valid Stellar account address.", 400);
  if (rateLimited(`demo-fund-addr:${address}`, 6))
    return jsonError("This demo wallet has been topped up enough for now.", 429);

  let account = await horizon.loadAccount(address).catch(() => null);
  if (!account) {
    const fb = await fetch(`https://friendbot.stellar.org/?addr=${address}`, {
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!fb)
      return jsonError("Friendbot could not be reached. Try again shortly.", 502);
    if (!fb.ok)
      return jsonError("Friendbot could not fund that account. Try again shortly.", 502);
    account = await horizon.loadAccount(address).catch(() => null);
    if (!account) return jsonError("Account funded but not readable yet. Try again.", 502);
  }

  const line = account.balances.find(
    (b) => "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === asset.issuer,
  );
  if (!line) {
    return Response.json({
      ok: true,
      needsTrustline: true,
      assetIssuer: asset.issuer,
      address,
    });
  }
  if (Number(line.balance) >= 500) {
    return Response.json({ ok: true, address, balance: line.balance, toppedUp: false });
  }

  // The top-up is signed by the one issuer account, so parallel demo
  // wallets race on its sequence number. Queue per instance, re-check
  // the destination balance inside the queue (a double tap must not
  // top up twice), and retry bad-sequence with backoff for collisions
  // across instances the queue cannot see.
  return withIssuerQueue(async () => {
    const fresh = await horizon.loadAccount(address).catch(() => null);
    const freshLine = fresh?.balances.find(
      (b) => "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === asset.issuer,
    );
    if (!freshLine) {
      return Response.json({
        ok: true,
        needsTrustline: true,
        assetIssuer: asset.issuer,
        address,
      });
    }
    const balance = Number(freshLine.balance);
    if (balance >= 500) {
      return Response.json({ ok: true, address, balance: freshLine.balance, toppedUp: false });
    }
    // Top up to exactly 500, never a flat 500 on top of an existing balance.
    const amount = (500 - balance).toFixed(7);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const issuerAccount = await horizon.loadAccount(issuer.publicKey());
        const tx = new S.TransactionBuilder(issuerAccount, {
          fee: "10000",
          networkPassphrase: NETWORK_PASSPHRASE,
        })
          .addOperation(
            S.Operation.payment({ destination: address, asset, amount }),
          )
          .setTimeout(180)
          .build();
        tx.sign(issuer);
        const res = await horizon.submitTransaction(tx);
        return Response.json({ ok: true, address, txHash: res.hash, toppedUp: true });
      } catch (err) {
        if (isBadSequenceError(err) && attempt < 5) {
          await new Promise((resolve) =>
            setTimeout(resolve, badSeqBackoffMs(attempt)),
          );
          continue;
        }
        return jsonError("Demo funding failed on-chain. Try again shortly.", 502);
      }
    }
    return jsonError("Demo funding failed on-chain. Try again shortly.", 502);
  });
}

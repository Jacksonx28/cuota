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
  rateLimitedDurable,
  rpc,
  testAsset,
} from "@/lib/server/stellar";
import { badSeqBackoffMs, withIssuerQueue } from "@/lib/server/issuer-queue";

export const dynamic = "force-dynamic";
// Queued top-ups each wait on a ledger close; give a crowd of judges
// room to drain through the issuer queue instead of timing out.
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isJsonRequest(req)) return jsonError("Send JSON.", 415);
  if (await rateLimitedDurable(callerKey(req, "demo-fund"), 20))
    return jsonError("Too many demo funding requests. Wait a minute.", 429);
  const issuer = issuerKeypair();
  const asset = testAsset();
  if (!issuer || !asset)
    return jsonError("Demo funding is not configured on this server.", 503);

  const body = (await req.json().catch(() => null)) as { address?: unknown } | null;
  const address = typeof body?.address === "string" ? body.address : "";
  if (!S.StrKey.isValidEd25519PublicKey(address))
    return jsonError("Send a valid Stellar account address.", 400);
  if (await rateLimitedDurable(`demo-fund-addr:${address}`, 6))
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
  // top up twice), and retry with backoff for collisions across
  // instances the queue cannot see.
  //
  // Submission goes through Soroban RPC, not Horizon: a sequence loser
  // submitted to Horizon hangs until a 504 submission timeout, while
  // RPC accepts fast and the losing tx simply never lands, which the
  // poll below detects when the issuer sequence moves past ours.
  return withIssuerQueue(async () => {
    let pendingHash: string | undefined;
    for (let attempt = 0; attempt < 8; attempt++) {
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
        return Response.json({
          ok: true,
          address,
          balance: freshLine.balance,
          toppedUp: pendingHash !== undefined,
          ...(pendingHash ? { txHash: pendingHash } : {}),
        });
      }
      // Top up to exactly 500, never a flat 500 on top of an existing balance.
      const amount = (500 - balance).toFixed(7);
      try {
        const issuerAccount = await rpc.getAccount(issuer.publicKey());
        const txSeq = BigInt(issuerAccount.sequenceNumber()) + 1n;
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
        const send = await rpc.sendTransaction(tx);
        if (send.status === "ERROR" || send.status === "TRY_AGAIN_LATER") {
          throw new Error(`send ${send.status}`);
        }
        pendingHash = send.hash;
        const outcome = await pollPayment(send.hash, issuer.publicKey(), txSeq);
        if (outcome === "success") {
          return Response.json({ ok: true, address, txHash: send.hash, toppedUp: true });
        }
        if (outcome === "failed") {
          return jsonError("Demo funding failed on-chain. Try again shortly.", 502);
        }
        // Lost the sequence race to another instance: back off, then
        // loop re-checks the balance before rebuilding on a fresh
        // sequence, so a tx that did land never pays twice.
      } catch {
        // Send/read hiccup: same retry path, balance re-check first.
      }
      if (attempt < 7) {
        await new Promise((resolve) =>
          setTimeout(resolve, badSeqBackoffMs(attempt)),
        );
      }
    }
    return jsonError("Demo funding failed on-chain. Try again shortly.", 502);
  });
}

/**
 * Poll a submitted issuer payment. "lost" means the issuer sequence
 * moved past our tx without it landing: another instance won the
 * race and our tx was dropped, so retrying on a fresh sequence is
 * safe. Gives up as "lost" after 12s either way; the caller's
 * balance re-check guards against double payment.
 */
async function pollPayment(
  hash: string,
  issuerAddress: string,
  txSeq: bigint,
): Promise<"success" | "failed" | "lost"> {
  const started = Date.now();
  while (Date.now() - started < 12_000) {
    const got = await rpc.getTransaction(hash).catch(() => null);
    if (got?.status === "SUCCESS") return "success";
    if (got?.status === "FAILED") return "failed";
    if (Date.now() - started > 6_000) {
      const issuerNow = await rpc.getAccount(issuerAddress).catch(() => null);
      if (issuerNow && BigInt(issuerNow.sequenceNumber()) >= txSeq) {
        // Sequence consumed by someone else and our hash is still
        // unknown after a ledger close: we lost.
        const recheck = await rpc.getTransaction(hash).catch(() => null);
        if (recheck?.status === "SUCCESS") return "success";
        if (recheck?.status === "FAILED") return "failed";
        return "lost";
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return "lost";
}

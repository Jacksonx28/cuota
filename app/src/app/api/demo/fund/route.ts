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
  issuerKeypair,
  jsonError,
  rateLimited,
  testAsset,
} from "@/lib/server/stellar";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (rateLimited(callerKey(req, "demo-fund"), 20))
    return jsonError("Too many demo funding requests. Wait a minute.", 429);
  const issuer = issuerKeypair();
  const asset = testAsset();
  if (!issuer || !asset)
    return jsonError("Demo funding is not configured on this server.", 503);

  const body = (await req.json().catch(() => null)) as { address?: string } | null;
  const address = body?.address ?? "";
  if (!S.StrKey.isValidEd25519PublicKey(address))
    return jsonError("Send a valid Stellar account address.", 400);
  if (rateLimited(`demo-fund-addr:${address}`, 6))
    return jsonError("This demo wallet has been topped up enough for now.", 429);

  let account = await horizon.loadAccount(address).catch(() => null);
  if (!account) {
    const fb = await fetch(`https://friendbot.stellar.org/?addr=${address}`);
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
  if (Number(line.balance) >= 100) {
    return Response.json({ ok: true, address, balance: line.balance, toppedUp: false });
  }

  const issuerAccount = await horizon.loadAccount(issuer.publicKey());
  const tx = new S.TransactionBuilder(issuerAccount, {
    fee: "10000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      S.Operation.payment({ destination: address, asset, amount: "500" }),
    )
    .setTimeout(180)
    .build();
  tx.sign(issuer);
  try {
    const res = await horizon.submitTransaction(tx);
    return Response.json({ ok: true, address, txHash: res.hash, toppedUp: true });
  } catch (e) {
    const detail = e instanceof Error ? e.message : "Issuer payment failed.";
    return jsonError(`Demo funding failed on-chain: ${detail}`, 502);
  }
}

/**
 * Sponsor onboarding: create the beneficiary account at 0 XLM with a
 * sponsored test-USDC trustline, so claiming needs no XLM at all.
 *
 * GET  -> sponsor address + asset issuer (public info for building the tx)
 * POST -> { poolId, claimCode, signedXdr }
 *   The beneficiary signs the sponsorship sandwich; this endpoint checks
 *   the claim code against the on-chain hash, validates the transaction
 *   is exactly the four sponsorship operations for that beneficiary, then
 *   co-signs as sponsor and submits. Anything else is refused.
 */

import * as S from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE } from "@/lib/cuota";
import {
  callerKey,
  claimCodeMatches,
  horizon,
  issuerKeypair,
  jsonError,
  rateLimited,
  readPool,
  sponsorKeypair,
  testAsset,
} from "@/lib/server/stellar";

export const dynamic = "force-dynamic";

export async function GET() {
  const sponsor = sponsorKeypair();
  const issuer = issuerKeypair();
  if (!sponsor || !issuer)
    return jsonError("The sponsor service is not configured on this server.", 503);
  return Response.json({
    ok: true,
    sponsorAddress: sponsor.publicKey(),
    assetIssuer: issuer.publicKey(),
    assetCode: "USDC",
  });
}

export async function POST(req: Request) {
  if (rateLimited(callerKey(req, "onboard"), 10))
    return jsonError("Too many onboarding attempts. Wait a minute and try again.", 429);
  const sponsor = sponsorKeypair();
  const asset = testAsset();
  if (!sponsor || !asset)
    return jsonError("The sponsor service is not configured on this server.", 503);

  const body = (await req.json().catch(() => null)) as {
    poolId?: number;
    claimCode?: string;
    signedXdr?: string;
  } | null;
  if (!body || typeof body.poolId !== "number" || !body.claimCode || !body.signedXdr)
    return jsonError("Send poolId, claimCode, and the beneficiary-signed transaction.", 400);

  const pool = await readPool(body.poolId).catch(() => null);
  if (!pool) return jsonError("No bill with this id on the contract.", 404);
  if (!claimCodeMatches(pool, body.claimCode))
    return jsonError("That claim code does not match this bill.", 403);

  // Already onboarded? Say so instead of failing on createAccount.
  const existing = await horizon.loadAccount(pool.beneficiary).catch(() => null);
  if (existing) {
    const hasTrustline = existing.balances.some(
      (b) => "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === asset.issuer,
    );
    if (hasTrustline)
      return Response.json({ ok: true, alreadyOnboarded: true, beneficiary: pool.beneficiary });
    return jsonError(
      "The beneficiary account already exists but has no test USDC trustline. Add the trustline from that account, then claim.",
      409,
    );
  }

  let tx: S.Transaction;
  try {
    const parsed = S.TransactionBuilder.fromXDR(body.signedXdr, NETWORK_PASSPHRASE);
    if (parsed instanceof S.FeeBumpTransaction) throw new Error("fee bump");
    tx = parsed;
  } catch {
    return jsonError("That transaction could not be read.", 400);
  }

  const ops = tx.operations;
  const valid =
    tx.source === sponsor.publicKey() &&
    ops.length === 4 &&
    ops[0].type === "beginSponsoringFutureReserves" &&
    (ops[0] as S.Operation.BeginSponsoringFutureReserves).sponsoredId === pool.beneficiary &&
    ops[1].type === "createAccount" &&
    (ops[1] as S.Operation.CreateAccount).destination === pool.beneficiary &&
    Number((ops[1] as S.Operation.CreateAccount).startingBalance) === 0 &&
    ops[2].type === "changeTrust" &&
    ops[2].source === pool.beneficiary &&
    (ops[2] as S.Operation.ChangeTrust).line instanceof S.Asset &&
    ((ops[2] as S.Operation.ChangeTrust).line as S.Asset).code === "USDC" &&
    ((ops[2] as S.Operation.ChangeTrust).line as S.Asset).issuer === asset.issuer &&
    ops[3].type === "endSponsoringFutureReserves" &&
    ops[3].source === pool.beneficiary;
  if (!valid)
    return jsonError(
      "Refused: that is not exactly the sponsored onboarding transaction for this bill's beneficiary.",
      403,
    );

  const beneficiaryKp = S.Keypair.fromPublicKey(pool.beneficiary);
  const beneficiarySigned = tx.signatures.some((sig) =>
    beneficiaryKp.verify(tx.hash(), sig.signature()),
  );
  if (!beneficiarySigned)
    return jsonError("The beneficiary has not signed this transaction.", 403);

  tx.sign(sponsor);
  try {
    const res = await horizon.submitTransaction(tx);
    return Response.json({ ok: true, txHash: res.hash, beneficiary: pool.beneficiary });
  } catch (e) {
    const detail =
      e instanceof Error ? e.message : "Horizon rejected the onboarding transaction.";
    return jsonError(`Onboarding failed on-chain: ${detail}`, 502);
  }
}

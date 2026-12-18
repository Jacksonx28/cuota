/**
 * Sponsor onboarding: get the beneficiary ready to claim at 0 XLM cost
 * to them, with a sponsored test-USDC trustline. Two shapes:
 *
 * - No account yet: create it at 0 XLM inside the sponsorship sandwich
 *   (begin sponsoring / createAccount / changeTrust / end sponsoring).
 * - Account already exists but has no test-USDC trustline: the same
 *   sandwich without createAccount (begin / changeTrust / end), so the
 *   trustline reserve is sponsored too. The beneficiary must sign:
 *   nobody else can add a trustline to their account, sponsor included.
 *
 * GET  -> sponsor address + asset issuer (public info for building the tx)
 * POST -> { poolId, claimCode, signedXdr }
 *   This endpoint checks the claim code against the on-chain hash,
 *   validates the transaction is exactly the sponsorship operations for
 *   that pool's immutable beneficiary, then co-signs as sponsor and
 *   submits. Anything else is refused, so the sponsor is not an open
 *   faucet: sponsoring needs an unclaimed pool, its claim code, and the
 *   beneficiary's own signature. Already having the trustline is a
 *   quiet success, so retries are idempotent.
 */

import * as S from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE } from "@/lib/cuota";
import { isKnownContractId } from "@/lib/cuota";
import {
  callerKey,
  claimCodeMatches,
  horizon,
  isJsonRequest,
  issuerKeypair,
  jsonError,
  rateLimitedDurable,
  readPool,
  assetForPoolToken,
  sponsorKeypair,
  validClaimCode,
  validPoolId,
  validXdr,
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
    circleAssetIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    assetCode: "USDC",
  });
}

export async function POST(req: Request) {
  if (!isJsonRequest(req)) return jsonError("Send JSON.", 415);
  if (await rateLimitedDurable(callerKey(req, "onboard"), 10))
    return jsonError("Too many onboarding attempts. Wait a minute and try again.", 429);
  const sponsor = sponsorKeypair();
  if (!sponsor)
    return jsonError("The sponsor service is not configured on this server.", 503);

  const body = (await req.json().catch(() => null)) as {
    poolId?: number;
    claimCode?: string;
    signedXdr?: string;
    contractId?: string;
  } | null;
  if (!body || !validPoolId(body.poolId) || !validClaimCode(body.claimCode) || !validXdr(body.signedXdr))
    return jsonError("Send poolId, claimCode, and the beneficiary-signed transaction.", 400);
  if (body.contractId !== undefined && (typeof body.contractId !== "string" || !isKnownContractId(body.contractId)))
    return jsonError("Refused: unknown contract.", 403);

  const pool = await readPool(body.poolId, body.contractId).catch(() => null);
  if (!pool) return jsonError("No bill with this id on the contract.", 404);
  const asset = assetForPoolToken(pool.token);
  if (!asset)
    return jsonError("This bill's token is not one Cuota can sponsor a trustline for.", 400);
  if (!claimCodeMatches(pool, body.claimCode))
    return jsonError("That claim code does not match this bill.", 403);
  if (pool.claimed)
    return jsonError("This bill has already been claimed. The claim code is single-use.", 409);
  if (pool.cancelled)
    return jsonError("This bill was cancelled. Contributors can take refunds instead.", 409);
  if (pool.effectiveTotal < pool.target)
    return jsonError("This bill has not reached its target yet. Setup opens once it is claimable.", 409);

  // Already ready? Say so instead of failing on a duplicate trustline.
  const existing = await horizon.loadAccount(pool.beneficiary).catch(() => null);
  const hasTrustline = existing?.balances.some(
    (b) => "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === asset.issuer,
  );
  if (hasTrustline)
    return Response.json({ ok: true, alreadyOnboarded: true, beneficiary: pool.beneficiary });

  let tx: S.Transaction;
  try {
    const parsed = S.TransactionBuilder.fromXDR(body.signedXdr, NETWORK_PASSPHRASE);
    if (parsed instanceof S.FeeBumpTransaction) throw new Error("fee bump");
    tx = parsed;
  } catch {
    return jsonError("That transaction could not be read.", 400);
  }

  const ops = tx.operations;
  type Op = (typeof ops)[number];
  const isBegin = (op: Op) =>
    op.type === "beginSponsoringFutureReserves" &&
    (op as S.Operation.BeginSponsoringFutureReserves).sponsoredId === pool.beneficiary;
  const isTrustline = (op: Op) =>
    op.type === "changeTrust" &&
    op.source === pool.beneficiary &&
    (op as S.Operation.ChangeTrust).line instanceof S.Asset &&
    ((op as S.Operation.ChangeTrust).line as S.Asset).code === "USDC" &&
    ((op as S.Operation.ChangeTrust).line as S.Asset).issuer === asset.issuer;
  const isEnd = (op: Op) =>
    op.type === "endSponsoringFutureReserves" && op.source === pool.beneficiary;

  // New account: 4 ops with createAccount. Existing account: the same
  // sandwich without it. The shape must match the account's real state,
  // so a createAccount cannot be replayed onto an existing account and
  // a trustline-only sandwich cannot skip account creation.
  const validNewAccount =
    !existing &&
    ops.length === 4 &&
    isBegin(ops[0]) &&
    ops[1].type === "createAccount" &&
    (ops[1] as S.Operation.CreateAccount).destination === pool.beneficiary &&
    Number((ops[1] as S.Operation.CreateAccount).startingBalance) === 0 &&
    isTrustline(ops[2]) &&
    isEnd(ops[3]);
  const validExistingAccount =
    Boolean(existing) &&
    ops.length === 3 &&
    isBegin(ops[0]) &&
    isTrustline(ops[1]) &&
    isEnd(ops[2]);
  // Fee cap: tx source is the sponsor, so the declared fee is sponsor
  // money. The client builds 10,000 stroops; anything far above is abuse.
  if (BigInt(tx.fee) > 100_000n)
    return jsonError("Refused: that setup transaction declares an unreasonable network fee.", 403);
  const valid =
    tx.source === sponsor.publicKey() &&
    (!ops[0].source || ops[0].source === sponsor.publicKey()) &&
    (validNewAccount || validExistingAccount);
  if (!valid)
    return jsonError(
      "Refused: that is not exactly the sponsored setup transaction for this bill's beneficiary.",
      403,
    );

  const beneficiaryKp = S.Keypair.fromPublicKey(pool.beneficiary);
  const beneficiarySigned = tx.signatures.some((sig) =>
    beneficiaryKp.verify(tx.hash(), sig.signature),
  );
  if (!beneficiarySigned)
    return jsonError("The beneficiary has not signed this transaction.", 403);

  tx.sign(sponsor);
  try {
    const res = await horizon.submitTransaction(tx);
    return Response.json({ ok: true, txHash: res.hash, beneficiary: pool.beneficiary });
  } catch {
    return jsonError("Onboarding failed on-chain. Check the bill and try again.", 502);
  }
}

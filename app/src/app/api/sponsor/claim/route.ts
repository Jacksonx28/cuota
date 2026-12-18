/**
 * Sponsor fee-bump claim: the beneficiary signs the inner claim
 * transaction (their account may hold 0 XLM), this endpoint wraps it in
 * a fee-bump paid by the sponsor and submits.
 *
 * POST { poolId, claimCode, signedInnerXdr }
 * Refuses anything that is not exactly one Cuota `claim` invocation for
 * this pool, sourced and signed by the pool's immutable beneficiary,
 * carrying the correct claim code. The sponsor never holds pool funds;
 * it only pays the network fee.
 */

import * as S from "@stellar/stellar-sdk";
import { CONTRACT_ID, NETWORK_PASSPHRASE, isKnownContractId, normalizeClaimCode } from "@/lib/cuota";
import {
  callerKey,
  claimCodeMatches,
  horizon,
  isJsonRequest,
  jsonError,
  rateLimitedDurable,
  readPool,
  rpc,
  sponsorKeypair,
  validClaimCode,
  validPoolId,
  validXdr,
} from "@/lib/server/stellar";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isJsonRequest(req)) return jsonError("Send JSON.", 415);
  if (await rateLimitedDurable(callerKey(req, "claim"), 10))
    return jsonError("Too many claim attempts. Wait a minute and try again.", 429);
  const sponsor = sponsorKeypair();
  if (!sponsor)
    return jsonError("The sponsor service is not configured on this server.", 503);

  const body = (await req.json().catch(() => null)) as {
    poolId?: number;
    claimCode?: string;
    signedInnerXdr?: string;
    contractId?: string;
  } | null;
  if (!body || !validPoolId(body.poolId) || !validClaimCode(body.claimCode) || !validXdr(body.signedInnerXdr))
    return jsonError("Send poolId, claimCode, and the beneficiary-signed claim transaction.", 400);
  if (body.contractId !== undefined && typeof body.contractId !== "string")
    return jsonError("Refused: unknown contract.", 403);
  if (body.contractId && !isKnownContractId(body.contractId))
    return jsonError("Refused: unknown contract.", 403);
  const pool = await readPool(body.poolId, body.contractId).catch(() => null);
  if (!pool) return jsonError("No bill with this id on the contract.", 404);
  if (pool.claimed)
    return jsonError("This bill has already been claimed. The claim code is single-use.", 409);
  if (pool.cancelled)
    return jsonError("This bill was cancelled. Contributors can take refunds instead.", 409);
  if (pool.effectiveTotal < pool.target)
    return jsonError("This bill has not reached its target yet, so there is nothing to claim.", 409);
  if (!claimCodeMatches(pool, body.claimCode))
    return jsonError("That claim code does not match this bill.", 403);

  let inner: S.Transaction;
  try {
    const parsed = S.TransactionBuilder.fromXDR(body.signedInnerXdr, NETWORK_PASSPHRASE);
    if (parsed instanceof S.FeeBumpTransaction) throw new Error("fee bump");
    inner = parsed;
  } catch {
    return jsonError("That transaction could not be read.", 400);
  }

  if (inner.source !== pool.beneficiary)
    return jsonError(
      "Refused: only the named beneficiary can claim this bill. Not the organiser, not anyone else.",
      403,
    );
  if (inner.operations.length !== 1 || inner.operations[0].type !== "invokeHostFunction")
    return jsonError("Refused: the sponsor only fee-bumps a single Cuota claim.", 403);

  const op = inner.operations[0] as S.Operation.InvokeHostFunction;
  const fn = op.func;
  if (fn.type !== "hostFunctionTypeInvokeContract")
    return jsonError("Refused: the sponsor only fee-bumps a single Cuota claim.", 403);
  const invoke = fn.invokeContract;
  const contractAddress = S.Address.fromScAddress(invoke.contractAddress).toString();
  const functionName = invoke.functionName.toString();
  const args = invoke.args;
  let argPoolId: unknown = null;
  let argBeneficiary: string | null = null;
  let argCode: string | null = null;
  try {
    if (args.length === 3) {
      argPoolId = S.scValToNative(args[0]);
      argBeneficiary = String(S.scValToNative(args[1]));
      argCode = Buffer.from(S.scValToNative(args[2]) as Uint8Array).toString("utf8");
    }
  } catch {
    return jsonError("Refused: that transaction is not a claim for this bill by its beneficiary.", 403);
  }
  if (
    contractAddress !== (body.contractId ?? CONTRACT_ID) ||
    functionName !== "claim" ||
    Number(argPoolId) !== body.poolId ||
    argBeneficiary !== pool.beneficiary ||
    argCode !== normalizeClaimCode(body.claimCode)
  ) {
    return jsonError(
      "Refused: that transaction is not a claim for this bill by its beneficiary.",
      403,
    );
  }

  const beneficiaryKp = S.Keypair.fromPublicKey(pool.beneficiary);
  const beneficiarySigned = inner.signatures.some((sig) =>
    beneficiaryKp.verify(inner.hash(), sig.signature),
  );
  if (!beneficiarySigned)
    return jsonError("The beneficiary has not signed this claim.", 403);

  // Fee cap: the inner fee is beneficiary-chosen and the sponsor pays
  // the bump, so an uncapped fee would drain the sponsor. The client
  // builds ~1,000,000 stroops plus resource fee; 5,000,000 is headroom.
  const innerFee = BigInt(inner.fee);
  if (innerFee > 5_000_000n)
    return jsonError("Refused: that claim declares an unreasonable network fee.", 403);
  // Simulate before paying: a doomed claim must not cost the sponsor.
  const sim = await rpc.simulateTransaction(inner).catch(() => null);
  if (!sim || S.rpc.Api.isSimulationError(sim))
    return jsonError("That claim would fail on-chain, so the sponsor will not pay for it.", 422);
  const bump = innerFee * 2n;
  const fee = (bump > 2_000_000n ? bump : 2_000_000n).toString();
  const feeBump = S.TransactionBuilder.buildFeeBumpTransaction(
    sponsor.publicKey(),
    fee,
    inner,
    NETWORK_PASSPHRASE,
  );
  feeBump.sign(sponsor);
  try {
    const res = await horizon.submitTransaction(feeBump);
    return Response.json({ ok: true, txHash: res.hash, beneficiary: pool.beneficiary });
  } catch {
    return jsonError("Claim failed on-chain. Check the bill and try again.", 502);
  }
}

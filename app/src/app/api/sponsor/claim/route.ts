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
  jsonError,
  rateLimited,
  readPool,
  sponsorKeypair,
} from "@/lib/server/stellar";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (rateLimited(callerKey(req, "claim"), 10))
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
  if (!body || typeof body.poolId !== "number" || !body.claimCode || !body.signedInnerXdr)
    return jsonError("Send poolId, claimCode, and the beneficiary-signed claim transaction.", 400);

  if (body.contractId && !isKnownContractId(body.contractId))
    return jsonError("Refused: unknown contract.", 403);
  const pool = await readPool(body.poolId, body.contractId).catch(() => null);
  if (!pool) return jsonError("No bill with this id on the contract.", 404);
  if (pool.claimed)
    return jsonError("This bill has already been claimed. The claim code is single-use.", 409);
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
  const argPoolId =
    args.length === 3 ? S.scValToNative(args[0]) : null;
  const argBeneficiary =
    args.length === 3 ? String(S.scValToNative(args[1])) : null;
  const argCode =
    args.length === 3
      ? Buffer.from(S.scValToNative(args[2]) as Uint8Array).toString("utf8")
      : null;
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

  const fee = Math.max(2_000_000, Number(inner.fee) * 2).toString();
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
  } catch (e) {
    const detail = e instanceof Error ? e.message : "Horizon rejected the claim.";
    return jsonError(`Claim failed on-chain: ${detail}`, 502);
  }
}

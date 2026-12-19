"use client";

/**
 * Cuota write paths: build, simulate, sign auth entries, sign, submit,
 * poll. Every result carries the real tx hash or a plain-words failure.
 * Nothing reports success without a SUCCESS status from the RPC, except
 * the fee-bump claim where the sponsor endpoint returns the hash after
 * Horizon accepts it.
 */

import {
  CONTRACT_ID,
  NETWORK_PASSPHRASE,
  RPC_URL,
  TOKEN_ID,
  normalizeClaimCode,
  plainChainError,
  toBaseUnits,
} from "@/lib/cuota";
import { addResourceLeeway } from "@/lib/resource-leeway";
import type { Signer } from "@/lib/wallet";

export interface WriteResult {
  ok: boolean;
  txHash?: string;
  returnValue?: unknown;
  error?: string;
  /** Setup was already done; nothing was signed or sent. */
  alreadyOnboarded?: boolean;
}

type Sdk = typeof import("@stellar/stellar-sdk");
type ScVal = ReturnType<Sdk["nativeToScVal"]>;

async function buildInvoke(
  signer: Signer,
  method: string,
  args: ScVal[],
  contractId: string = CONTRACT_ID,
): Promise<{ S: Sdk; assembledXdr: string; simReturn: unknown }> {
  const S = await import("@stellar/stellar-sdk");
  const server = new S.rpc.Server(RPC_URL);
  const account = await server.getAccount(signer.address);
  // Writes route to the pool's own contract: legacy bills keep their
  // original terms and must never be written to the current contract.
  const contract = new S.Contract(contractId);
  const tx = new S.TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(180)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) {
    throw new Error(plainChainError(sim.error, method));
  }
  // Every contract write funnels through buildInvoke: create, contribute,
  // cover, match, claim, refund, withdrawal, and cancel all get the same
  // resource and fee headroom above simulation.
  const assembled = addResourceLeeway(
    S.rpc.assembleTransaction(tx, sim),
    S.SorobanDataBuilder,
  ).build();
  // Sign any address-credential auth entries belonging to this signer
  // (token transfer sub-invocations). Source-account entries are covered
  // by the transaction signature.
  for (const op of assembled.operations) {
    if (!("auth" in op) || !op.auth) continue;
    for (let i = 0; i < op.auth.length; i++) {
      const entry = op.auth[i];
      const cred = entry.credentials;
      if (cred.type !== "sorobanCredentialsAddress") continue;
      const addr = S.Address.fromScAddress(cred.address.address).toString();
      if (addr !== signer.address) continue;
      const signedXdr = await signer.signAuthEntry(entry.toXDR("base64"));
      op.auth[i] = S.xdr.SorobanAuthorizationEntry.fromXDR(signedXdr, "base64");
    }
  }
  return {
    S,
    assembledXdr: assembled.toXDR(),
    simReturn: sim.result ? S.scValToNative(sim.result.retval) : undefined,
  };
}

async function submitAndPoll(S: Sdk, signedXdr: string): Promise<WriteResult> {
  const server = new S.rpc.Server(RPC_URL);
  const tx = S.TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") {
    return {
      ok: false,
      error: plainChainError(
        `Transaction rejected by the network: ${JSON.stringify(sent.errorResult ?? sent.status)}`,
      ),
    };
  }
  for (let i = 0; i < 40; i++) {
    const got = await server.getTransaction(sent.hash);
    if (got.status === "SUCCESS") {
      return {
        ok: true,
        txHash: sent.hash,
        returnValue: got.returnValue ? S.scValToNative(got.returnValue) : undefined,
      };
    }
    if (got.status === "FAILED") {
      return {
        ok: false,
        txHash: sent.hash,
        error: "The transaction landed but failed on-chain. Open it on the explorer to see why.",
      };
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return {
    ok: false,
    txHash: sent.hash,
    error: "Still waiting for the network to confirm. Check the transaction on the explorer before retrying.",
  };
}

async function invoke(
  signer: Signer,
  method: string,
  args: ScVal[],
  contractId: string = CONTRACT_ID,
): Promise<WriteResult> {
  try {
    const { S, assembledXdr } = await buildInvoke(signer, method, args, contractId);
    const signedXdr = await signer.signTx(assembledXdr);
    return await submitAndPoll(S, signedXdr);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function sha256Bytes(text: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return new Uint8Array(digest);
}

export async function createPool(
  signer: Signer,
  input: { title: string; beneficiary: string; target: string; deadline: number; claimCode: string; tokenId?: string },
): Promise<WriteResult & { poolId?: number }> {
  const S = await import("@stellar/stellar-sdk");
  const hash = await sha256Bytes(input.claimCode);
  const res = await invoke(signer, "create_pool", [
    new S.Address(signer.address).toScVal(),
    new S.Address(input.beneficiary).toScVal(),
    new S.Address(input.tokenId ?? TOKEN_ID).toScVal(),
    S.nativeToScVal(input.title, { type: "string" }),
    S.nativeToScVal(toBaseUnits(input.target), { type: "i128" }),
    S.nativeToScVal(BigInt(input.deadline), { type: "u64" }),
    S.nativeToScVal(Buffer.from(hash), { type: "bytes" }),
  ]);
  return {
    ...res,
    poolId:
      res.returnValue !== undefined ? Number(res.returnValue as bigint) : undefined,
  };
}

export async function contribute(
  signer: Signer,
  poolId: string,
  amount: string,
  contractId?: string,
): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "contribute", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(signer.address).toScVal(),
    S.nativeToScVal(toBaseUnits(amount), { type: "i128" }),
  ], contractId);
}

/** Contract caps cover names at 40 bytes, not chars. */
function truncateUtf8(text: string, maxBytes: number): string {
  const enc = new TextEncoder();
  let out = "";
  for (const ch of text) {
    if (enc.encode(out + ch).length > maxBytes) break;
    out += ch;
  }
  return out;
}

export async function contributeFor(
  signer: Signer,
  poolId: string,
  coveredFor: string,
  coveredName: string,
  amount: string,
  contractId?: string,
): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "contribute_for", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(signer.address).toScVal(),
    new S.Address(coveredFor).toScVal(),
    S.nativeToScVal(truncateUtf8(coveredName.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ""), 40), { type: "string" }),
    S.nativeToScVal(toBaseUnits(amount), { type: "i128" }),
  ], contractId);
}

export async function fundMatch(
  signer: Signer,
  poolId: string,
  amount: string,
  threshold: string,
  matchDeadline: number,
  contractId?: string,
): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "fund_match", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(signer.address).toScVal(),
    S.nativeToScVal(toBaseUnits(amount), { type: "i128" }),
    S.nativeToScVal(toBaseUnits(threshold), { type: "i128" }),
    S.nativeToScVal(BigInt(matchDeadline), { type: "u64" }),
  ], contractId);
}

/** Organiser-only claim-code rotation (lost-code recovery). */
export async function rotateClaimCode(
  signer: Signer,
  poolId: string,
  newClaimCode: string,
  contractId?: string,
): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  const hash = await sha256Bytes(newClaimCode);
  return invoke(signer, "rotate_claim_code", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(signer.address).toScVal(),
    S.nativeToScVal(Buffer.from(hash), { type: "bytes" }),
  ], contractId);
}

/** Organiser-only cancel before target met. Organiser receives nothing;
 *  refunds unlock for every contributor and the matcher. */
export async function cancelPool(
  signer: Signer,
  poolId: string,
  contractId?: string,
): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "cancel_pool", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(signer.address).toScVal(),
  ], contractId);
}

export async function refundContributor(
  signer: Signer,
  poolId: string,
  contributor: string,
  contractId?: string,
): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "refund", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(contributor).toScVal(),
  ], contractId);
}

/** Trigger one source's pro-rata excess refund. Anyone may trigger;
 *  funds go only to that contributor/matcher. Idempotent on-chain. */
export async function refundExcess(
  signer: Signer,
  poolId: string,
  who: string,
  contractId?: string,
): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "excess_refund", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(who).toScVal(),
  ], contractId);
}

export async function refundMatch(signer: Signer, poolId: string, contractId?: string): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "match_refund", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
  ], contractId);
}

/**
 * Claim through the sponsor endpoint: beneficiary signs the inner claim
 * (zero XLM needed), sponsor wraps it in a fee-bump and submits.
 * Simulation runs first, so wrong code / wrong account / target not met
 * fail here in plain words before anything is sent.
 */
export async function claimViaSponsor(
  signer: Signer,
  poolId: string,
  rawClaimCode: string,
  contractId?: string,
): Promise<WriteResult> {
  const claimCode = normalizeClaimCode(rawClaimCode);
  try {
    const S = await import("@stellar/stellar-sdk");
    const { assembledXdr } = await buildInvoke(
      signer,
      "claim",
      [
        S.nativeToScVal(BigInt(poolId), { type: "u64" }),
        new S.Address(signer.address).toScVal(),
        S.nativeToScVal(Buffer.from(claimCode, "utf8"), { type: "bytes" }),
      ],
      contractId,
    );
    const signedInnerXdr = await signer.signTx(assembledXdr);
    const res = await fetch("/api/sponsor/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ poolId: Number(poolId), claimCode, signedInnerXdr, contractId }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      txHash?: string;
      error?: string;
    };
    if (!res.ok || !body.ok) {
      return { ok: false, error: body.error ?? "The sponsor refused this claim." };
    }
    return { ok: true, txHash: body.txHash };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export type BeneficiarySetup = "missing-account" | "needs-trustline" | "ready";

/**
 * Where the beneficiary account stands before claiming: no account yet,
 * an existing account without the test-USDC trustline, or ready.
 * Returns null when the sponsor service or Horizon cannot answer, so
 * the UI can stay quiet instead of guessing.
 */
export async function checkBeneficiarySetup(
  address: string,
  tokenId?: string,
): Promise<{ setup: BeneficiarySetup; assetIssuer: string } | null> {
  try {
    const status = await fetch("/api/sponsor/onboard").then((r) =>
      r.json().catch(() => ({})),
    );
    const { CIRCLE_USDC_SAC } = await import("@/lib/cuota");
    const assetIssuer =
      tokenId === CIRCLE_USDC_SAC
        ? (status as { circleAssetIssuer?: string }).circleAssetIssuer
        : (status as { assetIssuer?: string }).assetIssuer;
    if (!assetIssuer) return null;
    const S = await import("@stellar/stellar-sdk");
    const horizon = new S.Horizon.Server(
      process.env.NEXT_PUBLIC_HORIZON_URL ?? "https://horizon-testnet.stellar.org",
    );
    const account = await horizon.loadAccount(address).catch(() => null);
    if (!account) return { setup: "missing-account", assetIssuer };
    const hasTrustline = account.balances.some(
      (b) =>
        "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === assetIssuer,
    );
    return { setup: hasTrustline ? "ready" : "needs-trustline", assetIssuer };
  } catch {
    return null;
  }
}

/**
 * Ask the sponsor to get the beneficiary ready to claim: create the
 * account at 0 XLM if it does not exist yet, or add the sponsored
 * test-USDC trustline to an existing account. Either way the
 * beneficiary signs the sponsorship sandwich (only they can add a
 * trustline to their own account) and the sponsor co-signs and submits
 * after checking the claim code. Already ready is a quiet success with
 * no signature prompt.
 */
export async function onboardViaSponsor(
  signer: Signer,
  poolId: string,
  rawClaimCode: string,
  assetIssuer: string,
  contractId?: string,
): Promise<WriteResult> {
  const claimCode = normalizeClaimCode(rawClaimCode);
  try {
    const S = await import("@stellar/stellar-sdk");
    const status = await fetch(
      `/api/sponsor/onboard?poolId=${encodeURIComponent(poolId)}`,
    ).then((r) => r.json().catch(() => ({})));
    const sponsorAddress = (status as { sponsorAddress?: string }).sponsorAddress;
    if (!sponsorAddress) return { ok: false, error: "The sponsor service is not configured." };
    const horizon = new S.Horizon.Server(
      process.env.NEXT_PUBLIC_HORIZON_URL ?? "https://horizon-testnet.stellar.org",
    );
    const existing = await horizon.loadAccount(signer.address).catch(() => null);
    if (
      existing?.balances.some(
        (b) =>
          "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === assetIssuer,
      )
    ) {
      return { ok: true, alreadyOnboarded: true };
    }
    const sponsorAccount = await horizon.loadAccount(sponsorAddress);
    const asset = new S.Asset("USDC", assetIssuer);
    const builder = new S.TransactionBuilder(sponsorAccount, {
      fee: "10000",
      networkPassphrase: NETWORK_PASSPHRASE,
    }).addOperation(
      S.Operation.beginSponsoringFutureReserves({ sponsoredId: signer.address }),
    );
    if (!existing) {
      builder.addOperation(
        S.Operation.createAccount({ destination: signer.address, startingBalance: "0" }),
      );
    }
    const tx = builder
      .addOperation(S.Operation.changeTrust({ asset, source: signer.address }))
      .addOperation(S.Operation.endSponsoringFutureReserves({ source: signer.address }))
      .setTimeout(180)
      .build();
    const signedXdr = await signer.signTx(tx.toXDR());
    const res = await fetch("/api/sponsor/onboard", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ poolId: Number(poolId), claimCode, signedXdr, contractId }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      txHash?: string;
      error?: string;
      alreadyOnboarded?: boolean;
    };
    if (!res.ok || !body.ok) {
      return { ok: false, error: body.error ?? "The sponsor refused onboarding." };
    }
    return { ok: true, txHash: body.txHash, alreadyOnboarded: body.alreadyOnboarded };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Demo wallet funding: friendbot XLM, trustline, test USDC from issuer. */
export async function fundDemoWallet(signer: Signer): Promise<WriteResult> {
  try {
    const res = await fetch("/api/demo/fund", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: signer.address }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      assetIssuer?: string;
      needsTrustline?: boolean;
    };
    if (!body.ok) return { ok: false, error: body.error ?? "Demo funding failed." };
    if (body.needsTrustline && body.assetIssuer) {
      const S = await import("@stellar/stellar-sdk");
      const horizon = new S.Horizon.Server(
        process.env.NEXT_PUBLIC_HORIZON_URL ?? "https://horizon-testnet.stellar.org",
      );
      const account = await horizon.loadAccount(signer.address);
      const tx = new S.TransactionBuilder(account, {
        fee: "10000",
        networkPassphrase: NETWORK_PASSPHRASE,
      })
        .addOperation(
          S.Operation.changeTrust({ asset: new S.Asset("USDC", body.assetIssuer) }),
        )
        .setTimeout(180)
        .build();
      const signed = await signer.signTx(tx.toXDR());
      await horizon.submitTransaction(
        S.TransactionBuilder.fromXDR(signed, NETWORK_PASSPHRASE),
      );
      const again = await fetch("/api/demo/fund", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: signer.address }),
      });
      const body2 = (await again.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        txHash?: string;
      };
      if (!body2.ok) return { ok: false, error: body2.error ?? "Demo funding failed." };
      return { ok: true, txHash: body2.txHash };
    }
    return { ok: true, txHash: (body as { txHash?: string }).txHash };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function requestWithdrawal(signer: Signer, poolId: string, contractId?: string): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "request_withdrawal", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(signer.address).toScVal(),
  ], contractId);
}
export async function cancelWithdrawalRequest(signer: Signer, poolId: string, contractId?: string): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "cancel_withdrawal_request", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(signer.address).toScVal(),
  ], contractId);
}
export async function approveWithdrawal(signer: Signer, poolId: string, contributor: string, contractId?: string): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "approve_withdrawal", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(contributor).toScVal(),
    new S.Address(signer.address).toScVal(),
  ], contractId);
}
export async function withdrawShare(signer: Signer, poolId: string, contractId?: string): Promise<WriteResult> {
  const S = await import("@stellar/stellar-sdk");
  return invoke(signer, "withdraw", [
    S.nativeToScVal(BigInt(poolId), { type: "u64" }),
    new S.Address(signer.address).toScVal(),
  ], contractId);
}

/** Read open withdrawal requests + votes for a pool's contributors. */
export async function fetchWithdrawals(
  poolId: string,
  contributors: string[],
  contractId: string = CONTRACT_ID,
): Promise<Record<string, { requestedAt: number; votes: number }>> {
  const S = await import("@stellar/stellar-sdk");
  const { NETWORK_PASSPHRASE, RPC_URL } = await import("@/lib/cuota");
  const server = new S.rpc.Server(RPC_URL);
  const contract = new S.Contract(contractId);
  const source = new S.Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0");
  const out: Record<string, { requestedAt: number; votes: number }> = {};
  for (const who of contributors) {
    const read = async (method: string) => {
      const tx = new S.TransactionBuilder(source, { fee: "100", networkPassphrase: NETWORK_PASSPHRASE })
        .addOperation(contract.call(method, S.nativeToScVal(BigInt(poolId), { type: "u64" }), new S.Address(who).toScVal()))
        .setTimeout(30).build();
      const sim = await server.simulateTransaction(tx);
      if (S.rpc.Api.isSimulationError(sim) || !sim.result) return 0;
      return Number(S.scValToNative(sim.result.retval) ?? 0);
    };
    const requestedAt = await read("get_withdrawal_request").catch(() => 0);
    if (requestedAt > 0) {
      out[who] = { requestedAt, votes: await read("withdrawal_votes").catch(() => 0) };
    }
  }
  return out;
}

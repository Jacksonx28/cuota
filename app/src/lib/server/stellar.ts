/**
 * Server-only Stellar helpers for the sponsor and demo-funding endpoints.
 * Keys come from environment variables only and never leave the server:
 * - SPONSOR_SECRET: pays fees (fee-bump) and sponsors beneficiary reserves.
 * - DEMO_ISSUER_SECRET: issuer of the test USDC-like asset (testnet only).
 */

import { createHash, timingSafeEqual } from "node:crypto";
import * as S from "@stellar/stellar-sdk";
import { CIRCLE_USDC_ISSUER, CIRCLE_USDC_SAC, CONTRACT_ID, NETWORK_PASSPHRASE, RPC_URL, HORIZON_URL, TOKEN_ID, isKnownContractId, normalizeClaimCode } from "@/lib/cuota";

export const rpc = new S.rpc.Server(RPC_URL);
export const horizon = new S.Horizon.Server(HORIZON_URL);

export function sponsorKeypair(): S.Keypair | null {
  const secret = process.env.SPONSOR_SECRET;
  if (!secret) return null;
  try { return S.Keypair.fromSecret(secret); } catch { return null; }
}

export function issuerKeypair(): S.Keypair | null {
  const secret = process.env.DEMO_ISSUER_SECRET;
  if (!secret) return null;
  try { return S.Keypair.fromSecret(secret); } catch { return null; }
}

export function testAsset(): S.Asset | null {
  const issuer = issuerKeypair();
  return issuer ? new S.Asset("USDC", issuer.publicKey()) : null;
}

export interface RawPool {
  organizer: string;
  beneficiary: string;
  token: string;
  claimHashHex: string;
  target: bigint;
  totalContributed: bigint;
  effectiveTotal: bigint;
  claimed: boolean;
  cancelled: boolean;
}

export async function readPool(
  poolId: number,
  contractId?: string,
): Promise<RawPool | null> {
  // Legacy bills claim under their original contract; only known
  // Cuota generations are sponsorable, never an arbitrary contract.
  if (contractId && !isKnownContractId(contractId)) return null;
  const contract = new S.Contract(contractId ?? CONTRACT_ID);
  const source = new S.Account(
    "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    "0",
  );
  const tx = new S.TransactionBuilder(source, {
    fee: "100",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call("get_pool", S.nativeToScVal(poolId, { type: "u64" })))
    .setTimeout(30)
    .build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim) || !sim.result) return null;
  const raw = S.scValToNative(sim.result.retval) as Record<string, unknown>;
  const hash = raw.claim_hash;
  return {
    organizer: String(raw.organizer ?? ""),
    beneficiary: String(raw.beneficiary ?? ""),
    token: String(raw.token ?? ""),
    claimHashHex: Buffer.isBuffer(hash)
      ? hash.toString("hex")
      : Buffer.from(hash as Uint8Array).toString("hex"),
    target: BigInt(raw.target as bigint),
    totalContributed: BigInt(raw.total_contributed as bigint),
    effectiveTotal:
      BigInt(raw.total_contributed as bigint) +
      (raw.match_unlocked === true ? BigInt((raw.match_amount as bigint) ?? 0n) : 0n),
    claimed: raw.claimed === true,
    cancelled: raw.cancelled === true,
  };
}

export function assetForPoolToken(token: string): S.Asset | null {
  if (token === CIRCLE_USDC_SAC) return new S.Asset("USDC", CIRCLE_USDC_ISSUER);
  if (token === TOKEN_ID) return testAsset();
  return null;
}

export function claimCodeMatches(pool: RawPool, claimCode: string): boolean {
  if (typeof claimCode !== "string" || claimCode.length > 64) return false;
  const digest = createHash("sha256").update(normalizeClaimCode(claimCode), "utf8").digest();
  const expected = Buffer.from(pool.claimHashHex, "hex");
  return digest.length === expected.length && timingSafeEqual(digest, expected);
}

/** Shared POST body guards: JSON only, bounded fields, integer pool ids. */
export function isJsonRequest(req: Request): boolean {
  return (req.headers.get("content-type") ?? "").toLowerCase().includes("application/json");
}
export function validPoolId(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1_000_000_000;
}
export function validClaimCode(v: unknown): v is string {
  return typeof v === "string" && v.length >= 1 && v.length <= 64;
}
export function validXdr(v: unknown): v is string {
  return typeof v === "string" && v.length >= 1 && v.length <= 100_000;
}

/** In-memory rate limit, per route + caller. Resets on server restart. */
const buckets = new Map<string, number[]>();
export function rateLimited(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.every((t) => now - t >= windowMs)) buckets.delete(k);
  }
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    buckets.set(key, hits);
    return true;
  }
  hits.push(now);
  buckets.set(key, hits);
  return false;
}

export function callerKey(req: Request, route: string): string {
  const ip =
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip")?.trim() ??
    req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ??
    "local";
  return `${route}:${ip}`;
}

export function jsonError(error: string, status: number): Response {
  const headers = status === 429 ? { "retry-after": "60" } : undefined;
  return Response.json({ ok: false, error }, { status, headers });
}

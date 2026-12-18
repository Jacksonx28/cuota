/**
 * CCTP relayer: given a burn transaction hash on Base Sepolia
 * (domain 6) or Solana devnet (domain 5), ask Circle's Iris sandbox
 * for the attestation and, once complete, submit the adapter's
 * execute(message, attestation) on Stellar testnet, paying the fee
 * from the sponsor account.
 *
 * The relayer cannot redirect anything: pool, contributor, and
 * fallback are inside the attested hook data the payer signed on the
 * source chain, and the adapter validates the whole message on-chain.
 * Anyone could submit the same execute call themselves; this endpoint
 * is convenience, not custody. No person or server holds the money.
 *
 * POST { sourceDomain: 5|6, txHash } ->
 *   { ok, status: "pending" } while Circle attests,
 *   { ok, status: "complete", stellarTxHash } after execute lands,
 *   { ok, status: "already-credited" } if the nonce already settled.
 */

import * as S from "@stellar/stellar-sdk";
import {
  CCTP_ADAPTER_ID,
  NETWORK_PASSPHRASE,
  plainChainError,
} from "@/lib/cuota";
import { addResourceLeeway } from "@/lib/resource-leeway";
import {
  callerKey,
  jsonError,
  rateLimited,
  rpc,
  sponsorKeypair,
} from "@/lib/server/stellar";

export const dynamic = "force-dynamic";

const IRIS = "https://iris-api-sandbox.circle.com";

export async function GET() {
  return Response.json({
    ok: true,
    adapter: CCTP_ADAPTER_ID,
    domains: { baseSepolia: 6, solanaDevnet: 5, stellarTestnet: 27 },
    configured: Boolean(sponsorKeypair()),
  });
}

export async function POST(req: Request) {
  if (rateLimited(callerKey(req, "cctp-relay"), 20))
    return jsonError("Too many relay checks. Wait a minute and try again.", 429);
  const sponsor = sponsorKeypair();
  if (!sponsor)
    return jsonError("The relayer is not configured on this server.", 503);
  const body = (await req.json().catch(() => null)) as {
    sourceDomain?: number;
    txHash?: string;
  } | null;
  if (!body || (body.sourceDomain !== 5 && body.sourceDomain !== 6) || !body.txHash)
    return jsonError("Send sourceDomain (5 Solana devnet, 6 Base Sepolia) and txHash.", 400);
  const txHash = body.txHash.trim();
  const hashOk =
    body.sourceDomain === 6
      ? /^0x[0-9a-fA-F]{64}$/.test(txHash)
      : /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(txHash);
  if (!hashOk)
    return jsonError("That does not look like a transaction hash for that chain.", 400);

  let message: string | undefined;
  let attestation: string | undefined;
  try {
    const res = await fetch(
      `${IRIS}/v2/messages/${body.sourceDomain}?transactionHash=${encodeURIComponent(txHash)}`,
      { headers: { accept: "application/json" } },
    );
    if (res.status === 404)
      return Response.json({ ok: true, status: "pending", detail: "Circle has not seen this burn yet. Keep checking." });
    if (!res.ok)
      return jsonError(`Circle attestation service answered ${res.status}. Try again shortly.`, 502);
    const data = (await res.json()) as {
      messages?: { message?: string; attestation?: string; status?: string }[];
    };
    const first = data.messages?.[0];
    if (!first || first.status !== "complete" || !first.message || !first.attestation)
      return Response.json({
        ok: true,
        status: "pending",
        detail: "Burn seen, attestation still pending. Base standard finality can take 15 to 19 minutes; Solana is usually under a minute.",
      });
    message = first.message;
    attestation = first.attestation;
  } catch {
    return jsonError("Could not reach Circle's attestation service. Try again shortly.", 502);
  }

  const messageBytes = Buffer.from(message.replace(/^0x/, ""), "hex");
  const attestationBytes = Buffer.from(attestation.replace(/^0x/, ""), "hex");
  try {
    const account = await rpc.getAccount(sponsor.publicKey());
    const adapter = new S.Contract(CCTP_ADAPTER_ID);
    const tx = new S.TransactionBuilder(account, {
      fee: "1000000",
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(
        adapter.call(
          "execute",
          S.nativeToScVal(messageBytes, { type: "bytes" }),
          S.nativeToScVal(attestationBytes, { type: "bytes" }),
        ),
      )
      .setTimeout(180)
      .build();
    const sim = await rpc.simulateTransaction(tx);
    if (S.rpc.Api.isSimulationError(sim)) {
      const err = sim.error;
      if (/Error\(Contract, #8\)/.test(err))
        return Response.json({
          ok: true,
          status: "already-credited",
          detail: "This mint already settled into its pool or fallback. It cannot credit twice.",
        });
      return jsonError(
        `The adapter refused this mint: ${plainChainError(err)}`,
        422,
      );
    }
    const assembled = addResourceLeeway(
      S.rpc.assembleTransaction(tx, sim),
      S.SorobanDataBuilder,
    ).build();
    assembled.sign(sponsor);
    const sent = await rpc.sendTransaction(assembled);
    if (sent.status === "ERROR")
      return jsonError("Stellar rejected the relay transaction. Try again.", 502);
    for (let i = 0; i < 30; i++) {
      const got = await rpc.getTransaction(sent.hash);
      if (got.status === "SUCCESS")
        return Response.json({
          ok: true,
          status: "complete",
          stellarTxHash: sent.hash,
          creditedStroops: got.returnValue
            ? String(S.scValToNative(got.returnValue))
            : undefined,
        });
      if (got.status === "FAILED")
        return jsonError("The relay transaction failed on-chain. The mint is still retryable.", 502);
      await new Promise((r) => setTimeout(r, 2000));
    }
    return Response.json({
      ok: true,
      status: "submitted",
      stellarTxHash: sent.hash,
      detail: "Submitted to Stellar, still confirming. Check the pool page.",
    });
  } catch (e) {
    return jsonError(
      e instanceof Error ? e.message : "Relay failed. The mint is still retryable.",
      502,
    );
  }
}

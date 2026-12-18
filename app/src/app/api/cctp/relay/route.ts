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
import { CCTP_ADAPTER_ID, NETWORK_PASSPHRASE } from "@/lib/cuota";

// Adapter error codes are their own namespace; the Cuota contract map
// would mistranslate them (adapter #6 is WrongBurnToken, not amount).
const ADAPTER_ERRORS: Record<number, string> = {
  1: "The adapter is not configured.",
  2: "That CCTP message could not be read.",
  3: "The hook data does not name a Cuota bill.",
  4: "That mint was not addressed to Stellar Cuota.",
  5: "That source chain is not supported.",
  6: "That burn was not Circle USDC.",
  7: "That mint recipient was not the Cuota forwarder.",
  8: "That mint was already credited. It cannot count twice.",
  9: "The minted amount did not match the burn.",
  10: "That nonce has not settled on Stellar yet.",
  11: "The adapter balance is short. Try again shortly.",
  12: "That amount is not valid.",
};
function adapterError(err: string): string {
  const m = err.match(/Error\(Contract, #(\d+)\)/);
  return (m && ADAPTER_ERRORS[Number(m[1])]) || "The adapter refused this mint.";
}
import { addResourceLeeway } from "@/lib/resource-leeway";
import {
  callerKey,
  isJsonRequest,
  jsonError,
  rateLimitedDurable,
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
  if (!isJsonRequest(req)) return jsonError("Send JSON.", 415);
  if (await rateLimitedDurable(callerKey(req, "cctp-relay"), 20))
    return jsonError("Too many relay checks. Wait a minute and try again.", 429);
  const sponsor = sponsorKeypair();
  if (!sponsor)
    return jsonError("The relayer is not configured on this server.", 503);
  const body = (await req.json().catch(() => null)) as {
    sourceDomain?: unknown;
    txHash?: unknown;
  } | null;
  if (!body || (body.sourceDomain !== 5 && body.sourceDomain !== 6) || typeof body.txHash !== "string" || body.txHash.length > 128)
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
      { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) },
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
      return jsonError(adapterError(err), 422);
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
      if (got.status === "SUCCESS") {
        // execute returns the amount either way; the event says
        // whether it credited the pool or fell back to the fallback
        // address because the bill had closed. Say which, honestly.
        const topics = JSON.stringify(got.events ?? {});
        const fellBack = topics.includes("cctp_fallback");
        return Response.json({
          ok: true,
          status: fellBack ? "fallback" : "complete",
          stellarTxHash: sent.hash,
          creditedStroops: got.returnValue
            ? String(S.scValToNative(got.returnValue))
            : undefined,
          detail: fellBack
            ? "The bill had closed, so the mint went to the fallback address in your hook data, not the pool."
            : "Credited on Stellar.",
        });
      }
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
  } catch {
    return jsonError("Relay failed. The mint is still retryable.", 502);
  }
}

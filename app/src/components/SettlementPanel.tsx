"use client";

/**
 * Settlement state for a bill whose contribution window has closed:
 * deadline passed, claimed, or cancelled. No pay-your-share form, no
 * cover ask. What remains is the outcome, the one valid money action
 * (beneficiary claim, or the refund and excess triggers rendered by
 * PoolActions below), and the receipt: view, copy, share, download.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCheck,
  faCopy,
  faDownload,
  faKey,
  faReceipt,
  faShareNodes,
} from "@fortawesome/free-solid-svg-icons";
import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import {
  Pool,
  excessUsdc,
  fmtUsdc,
  loadClaimCode,
  poolHref,
  poolPhase,
  receiptShareText,
  shortAddress,
} from "@/lib/cuota";
import { formatReceiptDateTime, receiptPng, shareableReceipt } from "@/lib/receipt";
import { useWallet } from "@/lib/wallet";

export function SettlementPanel({ pool }: { pool: Pool }) {
  const { signer } = useWallet();
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [downloading, setDownloading] = useState(false);

  useEffect(() => setOrigin(window.location.origin), []);

  const phase = poolPhase(pool);
  const excess = excessUsdc(pool);
  const claimAmount = pool.supportsExcessRefund ? pool.targetUsdc : pool.raisedUsdc;
  const receiptUrl = origin ? `${origin}${poolHref(pool, "/receipt")}` : "";
  const shareText = receiptUrl ? receiptShareText(pool, receiptUrl) : "";
  const isOrganiser = !!signer && signer.address === pool.organizer;
  const claimCode =
    isOrganiser && phase === "claimable"
      ? loadClaimCode(pool.id, pool.contractId)
      : null;

  const heading =
    phase === "claimed"
      ? "Paid. Every share accounted for."
      : phase === "claimable"
        ? "Target reached. Ready to claim."
        : phase === "cancelled"
          ? "Cancelled. Refunds are open."
          : "Target missed. Refunds are open.";

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setNote("Copy failed. Open the receipt page and share from there.");
    }
  }

  async function downloadReceipt() {
    setDownloading(true);
    setNote("");
    try {
      const data = {
        title: pool.title,
        subtitle: "Settlement receipt",
        status:
          phase === "claimed"
            ? "Claimed by beneficiary"
            : phase === "claimable"
              ? "Target reached, claim open"
              : phase === "cancelled"
                ? "Cancelled, refunds open"
                : "Target missed, refunds open",
        demo: false,
        dates: [
          ...(pool.createdAt ? [{ label: "Pool created", value: formatReceiptDateTime(pool.createdAt) }] : []),
          ...(pool.deadline > 0 ? [{ label: "Closed", value: formatReceiptDateTime(pool.deadline) }] : []),
          ...pool.events.filter((e) => e.kind === "claim").map((e) => ({ label: "Claimed by beneficiary", value: formatReceiptDateTime(e.at) })),
        ],
        generatedAt: formatReceiptDateTime(new Date()),
        rows: pool.contributions.map((c) => ({
          name: c.coveredName
            ? `${c.coveredName}'s share, covered by ${shortAddress(c.address)}`
            : c.label || shortAddress(c.address),
          amount: c.amount,
          txHash: c.txHash,
          at: c.txHash ? formatReceiptDateTime(pool.events.find((e) => e.txHash === c.txHash)?.at ?? "") || undefined : undefined,
        })),
      };
      const blob = await receiptPng(shareableReceipt(data, data.rows.map(() => ({ name: false, amount: false }))));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cuota-${pool.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-receipt.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setNote("Receipt downloaded.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not download. Open the receipt page instead.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className="form-card" aria-labelledby="settlement-heading">
      <h2 className="serif" id="settlement-heading" style={{ fontSize: 26, marginBottom: 8 }}>
        {heading}
      </h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Contributions are closed. This bill collected {fmtUsdc(pool.raisedUsdc)} of{" "}
        {fmtUsdc(pool.targetUsdc)} USDC.
      </p>

      {phase === "claimable" && (
        <div>
          <p>
            The beneficiary, <span className="mono">{shortAddress(pool.beneficiary)}</span>,
            claims <strong>{fmtUsdc(claimAmount)} USDC</strong>
            {excess > 0 &&
              (pool.supportsExcessRefund
                ? `, exactly the target. The ${fmtUsdc(excess)} USDC excess returns to contributors pro-rata below.`
                : `, the full amount collected including the ${fmtUsdc(excess)} USDC excess, under this bill's original terms.`)}
            {excess === 0 && "."}{" "}
            Only that account, with the claim code, can claim. The organiser
            cannot touch the money.
          </p>
          <Link href={poolHref(pool, "/claim")} className="btn btn-primary" style={{ width: "100%" }}>
            <FontAwesomeIcon icon={faKey} aria-hidden="true" /> Beneficiary claim
          </Link>
          {claimCode && (
            <p style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() =>
                  copy(
                    "claim",
                    `${origin}${poolHref(pool, "/claim")}#code=${encodeURIComponent(claimCode)}`,
                  )
                }
              >
                <FontAwesomeIcon icon={copied === "claim" ? faCheck : faKey} aria-hidden="true" />
                {copied === "claim" ? "Claim link copied" : "Copy beneficiary claim link (organiser only)"}
              </button>
            </p>
          )}
        </div>
      )}

      {phase === "claimed" && (
        <p>
          The beneficiary <span className="mono">{shortAddress(pool.beneficiary)}</span>{" "}
          claimed {fmtUsdc(claimAmount)} USDC.
          {excess > 0 && pool.supportsExcessRefund
            ? ` The ${fmtUsdc(excess)} USDC excess returns to contributors pro-rata below.`
            : ""}
          {pool.settlementTx && (
            <>
              {" "}
              <a
                href={`https://stellar.expert/explorer/testnet/tx/${pool.settlementTx}`}
                target="_blank"
                rel="noreferrer"
              >
                Claim transaction
              </a>
              .
            </>
          )}
        </p>
      )}

      {(phase === "missed" || phase === "cancelled") && (
        <p>
          {phase === "cancelled"
            ? "The organiser cancelled this bill before the target was met and receives nothing."
            : "The deadline passed below target."}{" "}
          Every contribution returns in full to its sender. Anyone can
          trigger each refund below; the money can only go back to the
          person who sent it.
        </p>
      )}

      <div style={{ borderTop: "1px solid var(--line)", paddingTop: 16, marginTop: 16 }}>
        <h3 className="serif" style={{ fontSize: 20, marginTop: 0, marginBottom: 8 }}>
          <FontAwesomeIcon icon={faReceipt} aria-hidden="true" /> The receipt
        </h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Creation, every share, and settlement, checkable on Stellar.
        </p>
        <p style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: 0 }}>
          <Link href={poolHref(pool, "/receipt")} className="btn btn-primary btn-sm">
            <FontAwesomeIcon icon={faReceipt} aria-hidden="true" /> View receipt
          </Link>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            disabled={!receiptUrl}
            onClick={() => copy("receipt", receiptUrl)}
          >
            <FontAwesomeIcon icon={copied === "receipt" ? faCheck : faCopy} aria-hidden="true" />
            {copied === "receipt" ? "Receipt link copied" : "Copy receipt link"}
          </button>
          <a
            className="btn btn-quiet btn-sm"
            href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
            target="_blank"
            rel="noreferrer"
          >
            <FontAwesomeIcon icon={faWhatsapp} aria-hidden="true" /> Share on WhatsApp
          </a>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            disabled={!shareText}
            onClick={() => copy("text", shareText)}
          >
            <FontAwesomeIcon icon={copied === "text" ? faCheck : faShareNodes} aria-hidden="true" />
            {copied === "text" ? "Share text copied" : "Copy share text"}
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            disabled={downloading}
            onClick={downloadReceipt}
          >
            <FontAwesomeIcon icon={faDownload} aria-hidden="true" />
            {downloading ? "Preparing…" : "Download receipt PNG"}
          </button>
        </p>
        {note && (
          <p className="hint" role="status" style={{ marginTop: 10 }}>
            {note}
          </p>
        )}
      </div>
    </section>
  );
}

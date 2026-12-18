"use client";

/**
 * Transaction receipts from real contract events: creation,
 * contributions, cover payments, match, claim, refunds. Each row
 * links to Stellar Expert. When events aged out of RPC retention the
 * caller shows a storage fallback note instead of inventing hashes.
 */

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowUpRightFromSquare } from "@fortawesome/free-solid-svg-icons";
import {
  EXPLORER_TX,
  Pool,
  PoolEvent,
  fmtUsdc,
  shortAddress,
  shortHash,
} from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";

const LABELS: Record<string, string> = {
  create: "Bill created",
  contribute: "Contribution",
  cover: "Cover payment",
  cctp_contribute: "Cross-chain contribution",
  match_funded: "Matching pledge funded",
  match_unlock: "Match unlocked",
  match_refund: "Match refunded",
  claim: "Beneficiary claim",
  refund: "Refund",
  excess_refund: "Excess refund",
  cancel: "Bill cancelled",
  rotate_code: "Claim code rotated",
  withdraw_request: "Withdrawal requested",
  withdraw_approve: "Withdrawal approved",
  withdraw: "Withdrawal",
  withdraw_cancel: "Withdrawal request cancelled",
};

export function receiptLabel(e: PoolEvent): string {
  const base = LABELS[e.kind] ?? e.kind;
  if (e.kind === "cover" && e.coveredName)
    return `${base} for ${e.coveredName}'s share`;
  if (e.kind === "create") return `${base} (target ${fmtUsdc(e.amountUsdc ?? 0)} USDC)`;
  return base;
}

export function ReceiptList({ events }: { events: PoolEvent[] }) {
  if (events.length === 0) return null;
  return (
    <ul className="line-items" aria-label="Transaction receipts">
      {events.map((e, i) => (
        <li key={`${e.txHash}-${i}`}>
          <span className="who">
            {receiptLabel(e)}
            <span className="when" style={{ display: "block" }}>
              {e.address ? `${shortAddress(e.address)} · ` : ""}
              {new Date(e.at).toLocaleString("en-GB", {
                day: "numeric",
                month: "short",
                hour: "numeric",
                minute: "2-digit",
              })}
            </span>
          </span>
          <span className="leader" aria-hidden="true" />
          {e.amountUsdc !== undefined && e.kind !== "create" && (
            <span className="amt">{fmtUsdc(e.amountUsdc)} USDC</span>
          )}
          <a
            className="amt mono"
            href={`${EXPLORER_TX}/${e.txHash}`}
            target="_blank"
            rel="noreferrer"
            aria-label={`${receiptLabel(e)} transaction on Stellar Expert`}
            style={{ marginLeft: 10 }}
          >
            {shortHash(e.txHash)}{" "}
            <FontAwesomeIcon icon={faArrowUpRightFromSquare} size="xs" aria-hidden="true" />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Connected wallet's own receipts on this bill (pool page). */
export function MyReceipts({ pool }: { pool: Pool }) {
  const { signer } = useWallet();
  if (pool.isDemo || !signer) return null;
  const mine = pool.events.filter((e) => e.address === signer.address);
  const touches =
    pool.organizer === signer.address ||
    pool.beneficiary === signer.address ||
    pool.contributorAddresses?.includes(signer.address) ||
    pool.matching?.matcher === signer.address;
  if (!touches) return null;
  const agedOut =
    pool.events.length === 0 &&
    pool.createdAt !== undefined &&
    Date.now() / 1000 - pool.createdAt > 110_000 * 5.5;
  return (
    <section className="form-card" aria-labelledby="my-receipts-heading">
      <h2 className="serif" id="my-receipts-heading" style={{ fontSize: 26, marginBottom: 8 }}>
        Your receipts on this bill
      </h2>
      {mine.length > 0 ? (
        <ReceiptList events={mine} />
      ) : (
        <p className="muted" style={{ marginTop: 0 }}>
          {agedOut
            ? "Transaction events for this bill have aged out of the RPC window (about 7 days), so hashes cannot be listed here. Amounts above are read from contract storage and remain exact; the transactions themselves are still on Stellar."
            : "No transactions from this wallet on this bill yet."}
        </p>
      )}
    </section>
  );
}

import { Pool } from "@/lib/cuota";
import { ReceiptDate, formatReceiptDateTime } from "@/lib/receipt";
import { ReceiptStudio } from "./ReceiptStudio";

/**
 * Pool timeline for the receipt ticket, all Africa/Lagos (WAT).
 * Created and deadline come from contract storage, so they survive the
 * RPC event window. Funded, claimed and settled are only shown when a
 * contract event proves them; an aged-out event list means no date is
 * invented for them.
 */
function poolDates(pool: Pool): ReceiptDate[] {
  const dates: ReceiptDate[] = [];
  const events = [...pool.events].sort((a, b) => a.at.localeCompare(b.at));
  const created = pool.createdAt
    ? formatReceiptDateTime(pool.createdAt)
    : formatReceiptDateTime(events.find((e) => e.kind === "create")?.at ?? "");
  if (created) dates.push({ label: "Pool created", value: created });
  if (pool.deadline > 0)
    dates.push({
      label: pool.deadline * 1000 > Date.now() ? "Closes" : "Closed",
      value: formatReceiptDateTime(pool.deadline),
    });

  // Funded: the event that first took the running total to the target.
  // Contributions, cover and CCTP add; withdrawals subtract; an unlocked
  // match adds its full amount at the unlock event.
  let running = 0;
  let fundedAt = "";
  for (const e of events) {
    if (e.kind === "contribute" || e.kind === "cover" || e.kind === "cctp_contribute")
      running += e.amountUsdc ?? 0;
    else if (e.kind === "match_unlock" && pool.matching?.unlocked)
      running += pool.matching.amountUsdc;
    else if (e.kind === "withdraw") running -= e.amountUsdc ?? 0;
    else continue;
    if (pool.targetUsdc > 0 && running >= pool.targetUsdc) {
      fundedAt = e.at;
      break;
    }
  }
  if (fundedAt)
    dates.push({ label: "Target reached", value: formatReceiptDateTime(fundedAt) });

  const claim = events.find((e) => e.kind === "claim");
  if (claim)
    dates.push({ label: "Claimed by beneficiary", value: formatReceiptDateTime(claim.at) });

  if (pool.status === "refunded") {
    const refunds = events.filter((e) => e.kind === "refund");
    const last = refunds[refunds.length - 1];
    if (last)
      dates.push({ label: "Refunds settled", value: formatReceiptDateTime(last.at) });
  }
  const cancel = events.find((e) => e.kind === "cancel");
  if (cancel && pool.cancelled)
    dates.push({ label: "Cancelled", value: formatReceiptDateTime(cancel.at) });

  return dates;
}

export function ContributionStatement({ pool }: { pool: Pool }) {
  // Contribution rows carry their event time when the event is still in
  // the RPC window; storage-only rows honestly have no time to show.
  const eventAtByTx = new Map(pool.events.map((e) => [e.txHash, e.at]));
  const rows = pool.contributions.map((c) => ({
    name: c.label,
    amount: c.amount,
    txHash: c.txHash,
    at:
      c.txHash && eventAtByTx.has(c.txHash)
        ? formatReceiptDateTime(eventAtByTx.get(c.txHash) as string)
        : pool.isDemo
          ? c.at && `${c.at} WAT`
          : undefined,
  }));
  if (pool.matching?.unlocked) {
    const unlock = pool.events.find((e) => e.kind === "match_unlock");
    rows.push({
      name: `${pool.matching.matcherLabel || "Matching pledge"} · match`,
      amount: pool.matching.amountUsdc,
      txHash: undefined,
      at: unlock ? formatReceiptDateTime(unlock.at) : undefined,
    });
  }
  return (
    <>
      <p className="statement-note">
        This statement lists recorded contributions and unlocked matching
        funds. It is not the current escrow balance. Check bill details and
        the on-chain record for withdrawals, refunds and settlement. All
        dates and times are Africa/Lagos (WAT).
      </p>
      <ReceiptStudio
        data={{
          title: pool.title,
          subtitle: "Contribution statement",
          status: pool.status,
          demo: !!pool.isDemo,
          dates: poolDates(pool),
          generatedAt: formatReceiptDateTime(new Date()),
          rows,
        }}
      />
    </>
  );
}

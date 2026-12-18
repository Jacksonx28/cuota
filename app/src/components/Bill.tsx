import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faFlask,
  faHandHoldingHeart,
  faArrowUpRightFromSquare,
} from "@fortawesome/free-solid-svg-icons";
import {
  Pool,
  excessUsdc,
  expectedExcessShare,
  fmtUsdc,
  shortAddress,
  shortHash,
  EXPLORER_TX,
  EXPLORER_ACCOUNT,
} from "@/lib/cuota";
import { formatReceiptDateTime } from "@/lib/receipt";

export function Stamp({
  kind,
}: {
  kind: "paid" | "refunded" | "match" | "cancelled";
}) {
  const label =
    kind === "paid"
      ? "Paid"
      : kind === "refunded"
        ? "Refunded"
        : kind === "cancelled"
          ? "Cancelled"
          : "Match unlocked";
  return (
    <span
      className={`stamp stamp-${kind}`}
      aria-label={`Status stamp: ${label}`}
    >
      {label}
    </span>
  );
}

export function Bill({
  pool,
  showStamp = true,
}: {
  pool: Pool;
  showStamp?: boolean;
}) {
  const pct = Math.min(
    100,
    Math.round((pool.raisedUsdc / pool.targetUsdc) * 100),
  );
  const left = Math.max(0, pool.targetUsdc - pool.raisedUsdc);
  const deadline = formatReceiptDateTime(pool.deadline);
  const eventAtByTx = new Map(pool.events.map((e) => [e.txHash, e.at]));

  return (
    <article className="bill" aria-label={`Bill: ${pool.title}`}>
      <div
        className="bill-fill"
        style={{ transform: `scaleY(${pct / 100})` }}
        aria-hidden="true"
      />
      {showStamp && pool.status === "paid" && <Stamp kind="paid" />}
      {showStamp && pool.status === "refunded" && <Stamp kind="refunded" />}
      {showStamp && pool.status === "cancelled" && <Stamp kind="cancelled" />}

      <div className="bill-head">
        <div>
          <h2 className="bill-title">{pool.title}</h2>
          <p className="bill-meta">
            Payable to{" "}
            {pool.beneficiaryLabel ?? (
              <span className="mono">{shortAddress(pool.beneficiary)}</span>
            )}
            {pool.beneficiaryLabel && (
              <>
                {" "}
                <span className="mono">({shortAddress(pool.beneficiary)})</span>
              </>
            )}
            <br />
            {pool.id === "preview" && !pool.deadline
              ? "Choose a deadline"
              : `Closes ${deadline}`}
          </p>
        </div>
        {pool.isDemo && (
          <span className="demo-badge">
            <FontAwesomeIcon icon={faFlask} aria-hidden="true" />
            Demo bill, sample data
          </span>
        )}
      </div>

      <div className="bill-amounts">
        <span className="bill-raised">{fmtUsdc(pool.raisedUsdc)}</span>
        <span className="bill-target">
          of {fmtUsdc(pool.targetUsdc)} USDC collected
        </span>
      </div>

      <div
        className="progress-track"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${pct}% of the target collected`}
      >
        <div
          className="progress-bar"
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
      <p className="progress-note">
        {pool.status === "paid" ? (
          <>
            {pool.supportsExcessRefund ? (
              <>
                Target reached. The beneficiary claimed the target amount
                {excessUsdc(pool) > 0
                  ? `; the ${fmtUsdc(excessUsdc(pool))} USDC excess returns to contributors pro-rata.`
                  : "."}
              </>
            ) : (
              <>Target reached. The beneficiary claimed the full amount collected, excess included, under this bill&apos;s original terms.</>
            )}
          </>
        ) : pool.status === "refunded" ? (
          <>Target missed. Every contribution went back to its sender.</>
        ) : pool.raisedUsdc > pool.targetUsdc ? (
          <>
            <strong>Target passed.</strong>{" "}
            {fmtUsdc(excessUsdc(pool))} USDC over.{" "}
            {pool.supportsExcessRefund
              ? "The beneficiary claims exactly the target; the excess returns to contributors pro-rata once the bill is claimed or the deadline passes."
              : "On this earlier contract the beneficiary claims the full amount, excess included."}
          </>
        ) : (
          <>
            <strong>{pct}% there.</strong> {fmtUsdc(left)} USDC to go. If the
            target is missed by the deadline, refunds can be triggered back to
            each contributor.
          </>
        )}
      </p>

      <ul className="line-items" aria-label="Contributions">
        {pool.contributions.map((c, i) => (
          <li key={`${c.address}-${i}`}>
            <span className="who">
              {c.label}
              {c.coveredFor && (
                <span className="when" style={{ display: "block" }}>
                  Refund rights stay with the payer
                </span>
              )}
              {pool.supportsExcessRefund && excessUsdc(pool) > 0 && (
                <span className="when" style={{ display: "block" }}>
                  Excess back to payer: about{" "}
                  {fmtUsdc(expectedExcessShare(pool, c.amount))} USDC
                </span>
              )}
            </span>
            {(() => {
              const at =
                c.txHash && eventAtByTx.has(c.txHash)
                  ? formatReceiptDateTime(eventAtByTx.get(c.txHash) as string)
                  : pool.isDemo && c.at
                    ? `${c.at} WAT`
                    : "";
              return at ? <span className="when">{at}</span> : null;
            })()}
            <span className="leader" aria-hidden="true" />
            {c.txHash ? (
              <a
                className="amt"
                href={`${EXPLORER_TX}/${c.txHash}`}
                target="_blank"
                rel="noreferrer"
                aria-label={`${fmtUsdc(c.amount)} USDC from ${c.label}, view transaction on Stellar Expert`}
              >
                {fmtUsdc(c.amount)}{" "}
                <FontAwesomeIcon
                  icon={faArrowUpRightFromSquare}
                  aria-hidden="true"
                  size="xs"
                />
              </a>
            ) : (
              <span className="amt">{fmtUsdc(c.amount)}</span>
            )}
          </li>
        ))}
        {pool.matching && (
          <li className="match-row">
            <span className="who">
              <FontAwesomeIcon icon={faHandHoldingHeart} aria-hidden="true" />{" "}
              {pool.matching.matcherLabel ?? "Matcher"}
              {pool.matching.unlocked
                ? ", match unlocked"
                : `, match at ${fmtUsdc(pool.matching.thresholdUsdc)}`}
              {pool.supportsExcessRefund && pool.matching.unlocked && excessUsdc(pool) > 0 && (
                <span className="when" style={{ display: "block" }}>
                  Excess back to matcher: about{" "}
                  {fmtUsdc(expectedExcessShare(pool, pool.matching.amountUsdc))}{" "}
                  USDC
                </span>
              )}
            </span>
            <span className="leader" aria-hidden="true" />
            <span className="amt">+{fmtUsdc(pool.matching.amountUsdc)}</span>
          </li>
        )}
        {pool.contributions.length === 0 && (
          <li>
            <span className="who muted">
              No contributions yet. The first line is yours to write.
            </span>
          </li>
        )}
      </ul>

      <div className="bill-total">
        <span>Total on the bill</span>
        <span className="amt">{fmtUsdc(pool.targetUsdc)} USDC</span>
      </div>

      <p className="bill-foot">
        Beneficiary{" "}
        {pool.id === "preview" || pool.isDemo ? (
          <span className="mono">{shortAddress(pool.beneficiary)}</span>
        ) : (
          <a
            className="mono"
            href={`${EXPLORER_ACCOUNT}/${pool.beneficiary}`}
            target="_blank"
            rel="noreferrer"
          >
            {shortAddress(pool.beneficiary)}
          </a>
        )}{" "}
        is fixed in the contract and cannot be changed by the organiser.
        {pool.settlementTx && (
          <>
            {" "}
            Settlement{" "}
            <a
              className="mono"
              href={`${EXPLORER_TX}/${pool.settlementTx}`}
              target="_blank"
              rel="noreferrer"
            >
              {shortHash(pool.settlementTx)}
            </a>
            .
          </>
        )}
      </p>
    </article>
  );
}

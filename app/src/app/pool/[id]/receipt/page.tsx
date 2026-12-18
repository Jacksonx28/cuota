import Link from "next/link";
import { Bill } from "@/components/Bill";
import { BillNavigation } from "@/components/BillNavigation";
import { ContributionStatement } from "@/components/ContributionStatement";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faPlugCircleXmark,
  faArrowLeft,
} from "@fortawesome/free-solid-svg-icons";

import {
  DEMO_PAID_POOL,
  EXPLORER_TX,
  excessUsdc,
  fetchPool,
  fmtUsdc,
  shortAddress,
  shortHash,
} from "@/lib/cuota";
import { PoolActions } from "@/components/PoolActions";

export const dynamic = "force-dynamic";

export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  if (id === "demo") {
    return (
      <div className="wrap">
        <BillNavigation id={id} current="receipt" />
        <div className="page-head">
          <span className="eyebrow">CLOSED BILL. OPEN RECORD.</span>
          <h1>Every share, accounted for.</h1>
          <p>
            How a finished bill closes: stamped, itemised, and checkable against
            the chain. This one is the demo bill, shown in its paid state with
            sample data.
          </p>
        </div>
        <ContributionStatement pool={DEMO_PAID_POOL} />
        <details className="receipt-bill-details"><summary>Bill details and settlement</summary><Bill pool={DEMO_PAID_POOL} /></details>
        <p style={{ marginTop: 28 }}>
          <Link href="/pool/demo">
            <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> Back to
            the open demo bill
          </Link>
        </p>
      </div>
    );
  }

  const result = await fetchPool(id);
  if (!result.ok) {
    return (
      <div className="narrow" style={{ paddingTop: 56 }}>
        <div className="state-card" role="status">
          <FontAwesomeIcon
            icon={faPlugCircleXmark}
            className="state-icon"
            aria-hidden="true"
          />
          <h2>No receipt to show yet</h2>
          <p>{result.detail}</p>
          <p style={{ marginTop: 20 }}>
            <Link href="/pool/demo/receipt" className="btn btn-primary">
              See a sample receipt
            </Link>
          </p>
        </div>
      </div>
    );
  }

  const pool = result.pool;
  const finished = pool.status === "paid" || pool.status === "refunded";
  return (
    <div className="wrap">
      <BillNavigation id={id} current="receipt" />
      <div className="page-head">
        <span className="eyebrow">THE RECORD / BILL #{id}</span>
        <h1>
          {finished ? "Every share, accounted for." : "The story so far."}
        </h1>
        <p>
          {pool.status === "paid"
            ? "Target reached. The beneficiary claimed the target amount; any excess returns to contributors pro-rata."
            : pool.status === "refunded"
              ? "Target missed. Every contribution was returned to its sender. This bill is closed."
              : "This bill is still open. The final stamp lands when it is paid or refunded."}
        </p>
      </div>
      <div>
        <div>
          <ContributionStatement pool={pool} />
          <details className="receipt-bill-details"><summary>Bill details and settlement</summary><Bill pool={pool} /></details>

          {excessUsdc(pool) > 0 && (
            <section
              className="form-card receipt-record"
              style={{ marginTop: 24 }}
              aria-labelledby="split-heading"
            >
              <h2
                className="serif"
                id="split-heading"
                style={{ fontSize: 24, marginBottom: 8 }}
              >
                How the money splits
              </h2>
              <ul className="line-items" aria-label="Settlement split">
                <li>
                  <span className="who">Beneficiary claims the target</span>
                  <span className="leader" aria-hidden="true" />
                  <span className="amt">{fmtUsdc(pool.targetUsdc)} USDC</span>
                </li>
                <li>
                  <span className="who">
                    Excess returns to contributors pro-rata
                  </span>
                  <span className="leader" aria-hidden="true" />
                  <span className="amt">{fmtUsdc(excessUsdc(pool))} USDC</span>
                </li>
                <li>
                  <span className="who">Excess already returned</span>
                  <span className="leader" aria-hidden="true" />
                  <span className="amt">
                    {fmtUsdc(pool.excessRefundedUsdc ?? 0)} USDC
                  </span>
                </li>
              </ul>
              <p className="muted">
                Each contributor and an unlocked matcher gets back their
                proportional share of the excess. Anyone can trigger the
                refunds from the bill page once the bill is claimed or
                the deadline has passed.
              </p>
            </section>
          )}
          {pool.events.length > 0 && (
            <section
              className="form-card receipt-record"
              style={{ marginTop: 24 }}
              aria-labelledby="events-heading"
            >
              <h2
                className="serif"
                id="events-heading"
                style={{ fontSize: 24, marginBottom: 8 }}
              >
                On-chain record
              </h2>
              <p className="muted" style={{ marginTop: 0 }}>
                Every line below is a contract event. Tap a hash to check it on
                Stellar Expert.
              </p>
              <ul className="line-items" aria-label="Contract events">
                {pool.events.map((e, i) => (
                  <li key={`${e.txHash}-${i}`}>
                    <span className="who">{e.kind.replaceAll("_", " ")}</span>
                    {e.address && (
                      <span className="when mono">
                        {shortAddress(e.address)}
                      </span>
                    )}
                    <span className="leader" aria-hidden="true" />
                    {e.amountUsdc !== undefined && (
                      <span className="amt">{fmtUsdc(e.amountUsdc)} USDC</span>
                    )}
                    <a
                      className="mono"
                      href={`${EXPLORER_TX}/${e.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {shortHash(e.txHash)}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div style={{ marginTop: 24 }}>
            <PoolActions pool={pool} />
          </div>
        </div>

      </div>
      <p style={{ marginTop: 28 }}>
        <Link href={`/pool/${id}`}>
          <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> Back to the
          bill
        </Link>
      </p>
    </div>
  );
}

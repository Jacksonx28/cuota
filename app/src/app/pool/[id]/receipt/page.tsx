import type { Metadata } from "next";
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
  excessUsdc,
  fetchPool,
  fmtUsdc,
  poolHref,
} from "@/lib/cuota";
import { ReceiptList } from "@/components/TxReceipts";
import { PoolActions } from "@/components/PoolActions";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ c?: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { c } = await searchParams;
  const result = id === "demo" ? null : await fetchPool(id, c);
  const title = result?.ok ? `Receipt: ${result.pool.title} | Cuota` : "Cuota receipt";
  const description = result?.ok
    ? `${fmtUsdc(result.pool.raisedUsdc)} of ${fmtUsdc(result.pool.targetUsdc)} USDC. Every share, accounted for on Stellar.`
    : "Every share, accounted for on Stellar.";
  const url = `/pool/${id}/receipt${c ? `?c=${c}` : ""}`;
  return {
    title,
    description,
    openGraph: { type: "website", siteName: "Cuota", title, description, url, images: ["/opengraph-image"] },
    twitter: { card: "summary_large_image", title, description, images: ["/opengraph-image"] },
  };
}

export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ c?: string }>;
}) {
  const { id } = await params;
  const { c } = await searchParams;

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

  const result = await fetchPool(id, c);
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
      <BillNavigation id={id} current="receipt" contractTag={pool.contractTag} />
      <div className="page-head">
        <span className="eyebrow">THE RECORD / BILL #{id}{pool.legacy ? " / EARLIER CONTRACT" : ""}</span>
        <h1>
          {finished ? "Every share, accounted for." : "The story so far."}
        </h1>
        <p>
          {pool.status === "paid"
            ? pool.supportsExcessRefund
              ? "Target reached. The beneficiary claimed the target amount; any excess returns to contributors pro-rata."
              : "Target reached. The beneficiary claimed the full amount collected under this bill's original terms."
            : pool.status === "refunded"
              ? "Target missed. Every contribution was returned to its sender. This bill is closed."
              : "This bill is still open. The final stamp lands when it is paid or refunded."}
        </p>
      </div>
      <div>
        <div>
          <ContributionStatement pool={pool} />
          <details className="receipt-bill-details"><summary>Bill details and settlement</summary><Bill pool={pool} /></details>

          {pool.supportsExcessRefund && excessUsdc(pool) > 0 && (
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
          {!pool.supportsExcessRefund && excessUsdc(pool) > 0 && (
            <p className="muted" style={{ marginTop: 24 }}>
              This bill raised {fmtUsdc(pool.raisedUsdc)} USDC against a{" "}
              {fmtUsdc(pool.targetUsdc)} target on an earlier contract, so
              the beneficiary claims the full amount, excess included.
              New bills return excess to contributors pro-rata.
            </p>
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
                Transaction receipts
              </h2>
              <p className="muted" style={{ marginTop: 0 }}>
                Creation, every contribution, and settlement, straight from
                contract events. Tap a hash to check it on Stellar Expert.
              </p>
              <ReceiptList events={pool.events} />
            </section>
          )}
          {pool.events.length === 0 && (
            <p className="muted" style={{ marginTop: 24 }}>
              Transaction events for this bill have aged out of the RPC
              window (about 7 days), so hashes cannot be listed here.
              Amounts and contributor lines above are read from contract
              storage and remain exact.
            </p>
          )}
          <div style={{ marginTop: 24 }}>
            <PoolActions pool={pool} />
          </div>
        </div>

      </div>
      <p style={{ marginTop: 28 }}>
        <Link href={poolHref(pool)}>
          <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> Back to the
          bill
        </Link>
      </p>
    </div>
  );
}

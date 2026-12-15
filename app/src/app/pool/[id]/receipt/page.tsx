import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPlugCircleXmark, faArrowLeft } from "@fortawesome/free-solid-svg-icons";
import { Bill } from "@/components/Bill";
import { DEMO_PAID_POOL, fetchPool } from "@/lib/cuota";

export const dynamic = "force-dynamic";

export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  if (id === "demo") {
    return (
      <div className="narrow">
        <div className="page-head">
          <h1>Final receipt</h1>
          <p>
            How a finished bill closes: stamped, itemised, and checkable
            against the chain. This one is the demo bill, shown in its paid
            state with sample data.
          </p>
        </div>
        <Bill pool={DEMO_PAID_POOL} />
        <p style={{ marginTop: 28 }}>
          <Link href="/pool/demo">
            <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> Back to the
            open demo bill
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
          <FontAwesomeIcon icon={faPlugCircleXmark} className="state-icon" aria-hidden="true" />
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
    <div className="narrow">
      <div className="page-head">
        <h1>{finished ? "Final receipt" : "Receipt so far"}</h1>
        <p>
          {pool.status === "paid"
            ? "Target reached and paid to the beneficiary. This bill is closed."
            : pool.status === "refunded"
              ? "Target missed. Every contribution was returned to its sender. This bill is closed."
              : "This bill is still open. The final stamp lands when it is paid or refunded."}
        </p>
      </div>
      <Bill pool={pool} />
      <p style={{ marginTop: 28 }}>
        <Link href={`/pool/${id}`}>
          <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> Back to the bill
        </Link>
      </p>
    </div>
  );
}

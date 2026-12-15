import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPlugCircleXmark, faMagnifyingGlass } from "@fortawesome/free-solid-svg-icons";
import { Bill } from "@/components/Bill";
import { Countdown } from "@/components/Countdown";
import { ContributeForm } from "@/components/ContributeForm";
import { DEMO_POOL, fetchPool } from "@/lib/cuota";

export const dynamic = "force-dynamic";

export default async function PoolPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  if (id === "demo") {
    return (
      <div className="wrap">
        <div className="pool-layout">
          <div>
            <p style={{ marginBottom: 18 }}>
              <Countdown deadline={DEMO_POOL.deadline} />
            </p>
            <Bill pool={DEMO_POOL} />
          </div>
          <ContributeForm pool={DEMO_POOL} />
        </div>
      </div>
    );
  }

  const result = await fetchPool(id);

  if (!result.ok) {
    const unreachable = result.reason === "chain-unreachable";
    return (
      <div className="narrow" style={{ paddingTop: 56 }}>
        <div className="state-card" role="status">
          <FontAwesomeIcon
            icon={unreachable ? faPlugCircleXmark : faMagnifyingGlass}
            className="state-icon"
            aria-hidden="true"
          />
          <h2>
            {unreachable
              ? "The chain is not answering"
              : result.reason === "not-configured"
                ? "No live bill to read yet"
                : "No bill with this id"}
          </h2>
          <p>{result.detail}</p>
          <p>
            We would rather show you this than invent numbers. While you
            wait, the demo bill shows exactly how a live bill will look.
          </p>
          <p style={{ marginTop: 20, display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Link href="/pool/demo" className="btn btn-primary">
              See the demo bill
            </Link>
            <Link href={`/pool/${id}`} className="btn btn-quiet">
              Try this bill again
            </Link>
          </p>
        </div>
      </div>
    );
  }

  const pool = result.pool;
  return (
    <div className="wrap">
      <div className="pool-layout">
        <div>
          <p style={{ marginBottom: 18 }}>
            <Countdown deadline={pool.deadline} />
          </p>
          <Bill pool={pool} />
        </div>
        <ContributeForm pool={pool} />
      </div>
    </div>
  );
}

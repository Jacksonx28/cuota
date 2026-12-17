import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowLeft } from "@fortawesome/free-solid-svg-icons";
export function BillNavigation({
  id,
  current = "bill",
}: {
  id: string;
  current?: "bill" | "claim" | "receipt";
}) {
  return (
    <div className="pool-topbar">
      <Link href="/my-bills">
        <FontAwesomeIcon icon={faArrowLeft} /> All bills
      </Link>
      <nav className="pool-subnav" aria-label="Bill pages">
        <Link
          href={`/pool/${id}`}
          aria-current={current === "bill" ? "page" : undefined}
        >
          Overview
        </Link>
        <Link
          href={`/pool/${id}/claim`}
          aria-current={current === "claim" ? "page" : undefined}
        >
          Claim
        </Link>
        <Link
          href={`/pool/${id}/receipt`}
          aria-current={current === "receipt" ? "page" : undefined}
        >
          Receipt
        </Link>
      </nav>
    </div>
  );
}

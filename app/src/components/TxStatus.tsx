"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowUpRightFromSquare,
  faCircleCheck,
  faCircleXmark,
  faSpinner,
} from "@fortawesome/free-solid-svg-icons";
import { EXPLORER_TX, shortHash } from "@/lib/cuota";
import type { WriteResult } from "@/lib/tx";

export type TxState =
  | { phase: "idle" }
  | { phase: "pending"; label: string }
  | { phase: "done"; label: string; result: WriteResult };

export function TxStatus({ state }: { state: TxState }) {
  if (state.phase === "idle") return null;
  if (state.phase === "pending") {
    return (
      <p className="tx-status" role="status">
        <FontAwesomeIcon icon={faSpinner} spin aria-hidden="true" /> {state.label}
      </p>
    );
  }
  const { result, label } = state;
  return (
    <div
      className={result.ok ? "tx-status tx-ok" : "tx-status tx-fail"}
      role={result.ok ? "status" : "alert"}
    >
      <FontAwesomeIcon
        icon={result.ok ? faCircleCheck : faCircleXmark}
        aria-hidden="true"
      />{" "}
      {result.ok ? label : (result.error ?? "Something went wrong.")}
      {result.txHash && (
        <>
          {" "}
          <a
            className="mono"
            href={`${EXPLORER_TX}/${result.txHash}`}
            target="_blank"
            rel="noreferrer"
          >
            {shortHash(result.txHash)}{" "}
            <FontAwesomeIcon icon={faArrowUpRightFromSquare} aria-hidden="true" size="xs" />
          </a>
        </>
      )}
    </div>
  );
}

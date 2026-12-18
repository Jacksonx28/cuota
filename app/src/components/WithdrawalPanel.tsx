"use client";

/**
 * Contributor exit: request withdrawal, 48 hour delay, majority of
 * other contributors can vote to waive it. Exit auto-voids if the
 * target is met. A hostile group cannot trap a contributor past 48h.
 */

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faDoorOpen, faCheck } from "@fortawesome/free-solid-svg-icons";
import { Pool, fmtUsdc, shortAddress } from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";
import {
  requestWithdrawal,
  cancelWithdrawalRequest,
  approveWithdrawal,
  withdrawShare,
  fetchWithdrawals,
} from "@/lib/tx";
import { TxStatus, TxState } from "@/components/TxStatus";

const DELAY = 48 * 3600;

function countdown(requestedAt: number): string {
  const left = requestedAt + DELAY - Math.floor(Date.now() / 1000);
  if (left <= 0) return "delay complete, withdrawal open";
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  return `${h}h ${m}m left of the 48 hour delay`;
}

export function WithdrawalPanel({ pool }: { pool: Pool }) {
  const { signer } = useWallet();
  const [open, setOpen] = useState<Record<string, { requestedAt: number; votes: number }>>({});
  const [txState, setTxState] = useState<TxState>({ phase: "idle" });
  const busy = txState.phase === "pending";
  const contributors = [...new Set(pool.contributions.map((c) => c.address))];
  const mine = signer ? pool.contributions.filter((c) => c.address === signer.address) : [];
  const myAmount = mine.reduce((a, c) => a + c.amount, 0);
  const targetMet = pool.raisedUsdc >= pool.targetUsdc;

  useEffect(() => {
    if (pool.isDemo || contributors.length === 0) return;
    fetchWithdrawals(pool.id, contributors, pool.contractId).then(setOpen).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool.id]);

  if (pool.isDemo || !pool.supportsCancelExit || pool.claimed || pool.cancelled) return null;
  // Exit is a pre-deadline, pre-target right. After the deadline the
  // refund path replaces it; once the target is met exits are void.
  if (Math.floor(Date.now() / 1000) > pool.deadline || targetMet) return null;
  if (!signer) return null;
  const myRequest = open[signer.address];
  const othersOpen = Object.entries(open).filter(([who]) => who !== signer.address);
  if (myAmount <= 0 && othersOpen.length === 0) return null;

  async function act(label: string, fn: () => Promise<{ ok: boolean }>) {
    setTxState({ phase: "pending", label });
    const result = await fn();
    setTxState({ phase: "done", label: result.ok ? "Done. Refreshing the bill…" : "", result: result as never });
    if (result.ok) setTimeout(() => window.location.reload(), 1600);
  }

  return (
    <section className="form-card" aria-labelledby="exit-heading">
      <h2 className="serif" id="exit-heading" style={{ fontSize: 26, marginBottom: 8 }}>
        <FontAwesomeIcon icon={faDoorOpen} aria-hidden="true" /> Contributor exit
      </h2>
      {targetMet ? (
        <p className="muted" style={{ marginTop: 0 }}>
          The target is met, so exits are void. The money now belongs to
          the beneficiary claim path.
        </p>
      ) : (
        <>
          {myAmount > 0 && !myRequest && (
            <>
              <p className="muted" style={{ marginTop: 0 }}>
                You contributed {fmtUsdc(myAmount)} USDC. You can request
                to withdraw your exact share. It opens after 48 hours, or
                sooner if a majority of the other contributors approve.
                Nobody can trap you past the delay.
              </p>
              <button type="button" className="btn btn-quiet" disabled={busy}
                onClick={() => act("Requesting withdrawal…", () => requestWithdrawal(signer, pool.id, pool.contractId))}
                style={{ width: "100%" }}>
                Request withdrawal of {fmtUsdc(myAmount)} USDC
              </button>
            </>
          )}
          {myRequest && (
            <>
              <p className="muted" style={{ marginTop: 0 }}>
                Your exit is open: {countdown(myRequest.requestedAt)}.{" "}
                {myRequest.votes} approval vote{myRequest.votes === 1 ? "" : "s"} from
                other contributors so far.
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button type="button" className="btn btn-primary" disabled={busy}
                  onClick={() => act("Withdrawing your share…", () => withdrawShare(signer, pool.id, pool.contractId))}>
                  Withdraw {fmtUsdc(myAmount)} USDC
                </button>
                <button type="button" className="btn btn-quiet" disabled={busy}
                  onClick={() => act("Cancelling your exit request…", () => cancelWithdrawalRequest(signer, pool.id, pool.contractId))}>
                  Stay in the bill
                </button>
              </div>
            </>
          )}
          {othersOpen.map(([who, req]) => (
            <div key={who} style={{ marginTop: 16 }}>
              <p className="muted" style={{ margin: "0 0 8px" }}>
                <span className="mono">{shortAddress(who)}</span> asked to
                leave: {countdown(req.requestedAt)},{" "}
                {req.votes} approval vote{req.votes === 1 ? "" : "s"}.
              </p>
              {myAmount > 0 && (
                <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
                  onClick={() => act("Approving their exit…", () => approveWithdrawal(signer, pool.id, who, pool.contractId))}>
                  <FontAwesomeIcon icon={faCheck} aria-hidden="true" /> Approve their exit now
                </button>
              )}
            </div>
          ))}
        </>
      )}
      <TxStatus state={txState} />
    </section>
  );
}

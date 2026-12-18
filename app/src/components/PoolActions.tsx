"use client";

/**
 * Match prefund and refund triggers for a live pool.
 * - Anyone can prefund a conditional matching tranche (once per pool).
 * - After a missed deadline, anyone can trigger each contributor refund
 *   and the match refund; funds only ever go back to their senders.
 * - Once an overfunded bill's total is final, anyone can trigger each
 *   source's pro-rata excess refund. Shares and done state come from
 *   contract storage when fetchPool read them, with the local estimate
 *   and excess_refund events as fallback.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faHandHoldingHeart, faRotateLeft } from "@fortawesome/free-solid-svg-icons";
import {
  Pool,
  excessRefundedAddresses,
  excessSources,
  excessUsdc,
  fmtUsdc,
  isValidAmount,
  refundedAddresses,
  shortAddress,
} from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";
import { fundMatch, refundContributor, refundExcess, refundMatch } from "@/lib/tx";
import { WalletPicker } from "@/components/WalletPicker";
import { TxStatus, TxState } from "@/components/TxStatus";

export function PoolActions({ pool }: { pool: Pool }) {
  const { signer } = useWallet();
  const router = useRouter();
  const [matchAmount, setMatchAmount] = useState("");
  const [matchThreshold, setMatchThreshold] = useState("");
  const [txState, setTxState] = useState<TxState>({ phase: "idle" });
  const busy = txState.phase === "pending";
  const now = Math.floor(Date.now() / 1000);
  const missed = !pool.claimed && (pool.cancelled === true || (pool.raisedUsdc < pool.targetUsdc && now > pool.deadline));
  const refunded = refundedAddresses(pool.events);
  const contributors = [...new Set(pool.contributions.map((c) => c.address))];
  const showMatchForm =
    !pool.matching &&
    !pool.claimed &&
    !pool.cancelled &&
    pool.raisedUsdc < pool.targetUsdc &&
    now <= pool.deadline;
  const showRefunds = missed && (contributors.length > 0 || pool.matching);
  // Excess opens once the total is final: claimed, or deadline passed
  // with the target met. Before that the bill copy explains the rule.
  // The storage excess_total wins when fetchPool read it; legacy pools
  // and failed reads fall back to raised minus target.
  const excess = pool.excessTotalUsdc ?? excessUsdc(pool);
  const showExcess =
    pool.supportsExcessRefund &&
    excess > 0 &&
    !pool.cancelled &&
    (pool.claimed || now > pool.deadline);
  const excessDone = excessRefundedAddresses(pool.events);
  const sources = showExcess ? excessSources(pool) : [];

  if (pool.isDemo || (!showMatchForm && !showRefunds && !showExcess)) return null;

  async function run(label: string, doneLabel: string, fn: () => Promise<import("@/lib/tx").WriteResult>) {
    if (!signer) {
      setTxState({
        phase: "done",
        label: "",
        result: { ok: false, error: "Connect Freighter or pick the demo wallet first." },
      });
      return;
    }
    setTxState({ phase: "pending", label });
    const result = await fn();
    setTxState({ phase: "done", label: doneLabel, result });
    if (result.ok) router.refresh();
  }

  return (
    <section className="form-card" aria-labelledby="pool-actions-heading">
      <h2 className="serif" id="pool-actions-heading" style={{ fontSize: 26, marginBottom: 8 }}>
        {showExcess ? "Excess refunds" : showRefunds ? "Refunds" : "Matching pledge"}
      </h2>
      <WalletPicker
        secondary={showMatchForm}
        role={showExcess ? "Triggering excess refunds" : showRefunds ? "Triggering refunds" : "Matching"}
      />

      {showMatchForm && (
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            run(
              "Prefunding the matching tranche…",
              "Matching pledge is in escrow. It unlocks when the group reaches the threshold.",
              () =>
                fundMatch(signer as NonNullable<typeof signer>, pool.id,
                  matchAmount,
                  matchThreshold,
                  pool.deadline,
                  pool.contractId,
                ),
            );
          }}
          noValidate
        >
          <p className="muted" style={{ marginTop: 0 }}>
            Add your amount only if the group gets serious: it unlocks when
            contributions reach your threshold, and refunds to you if they
            do not. Good for the friend who says show me first.
          </p>
          <div className="field">
            <label htmlFor="pool-match-amount">Matching amount (USDC)</label>
            <input
              id="pool-match-amount"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={matchAmount}
              onChange={(e) => setMatchAmount(e.target.value)}
              placeholder="50"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="pool-match-threshold">
              Unlocks when collected reaches (USDC)
            </label>
            <input
              id="pool-match-threshold"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={matchThreshold}
              onChange={(e) => setMatchThreshold(e.target.value)}
              placeholder={String(Math.ceil(pool.targetUsdc / 2))}
              required
            />
          </div>
          <button type="submit" className="btn btn-quiet" disabled={busy} style={{ width: "100%" }}>
            <FontAwesomeIcon icon={faHandHoldingHeart} aria-hidden="true" />
            {busy ? "Prefunding…" : "Prefund the match"}
          </button>
        </form>
      )}

      {showRefunds && (
        <div>
          <p className="muted" style={{ marginTop: 0 }}>
            The target was missed, so every contribution goes back to its
            sender. Anyone can trigger a refund; the money can only return
            to the person who sent it.
          </p>
          <ul className="line-items" aria-label="Refunds">
            {contributors.map((address) => {
              const total = pool.contributions
                .filter((c) => c.address === address)
                .reduce((sum, c) => sum + c.amount, 0);
              const done = refunded.has(address);
              return (
                <li key={address}>
                  <span className="who mono">{shortAddress(address)}</span>
                  <span className="leader" aria-hidden="true" />
                  <span className="amt">{fmtUsdc(total)} USDC</span>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    disabled={busy || done}
                    onClick={() =>
                      run(
                        "Triggering refund…",
                        `Refund sent back to ${shortAddress(address)}.`,
                        () =>
                          refundContributor(
                            signer as NonNullable<typeof signer>,
                            pool.id,
                            address,
                            pool.contractId,
                          ),
                      )
                    }
                  >
                    <FontAwesomeIcon icon={faRotateLeft} aria-hidden="true" />
                    {done ? "Refunded" : "Refund"}
                  </button>
                </li>
              );
            })}
            {pool.matching && (pool.cancelled || !pool.matching.unlocked) && (
              <li>
                <span className="who">
                  Matcher <span className="mono">{shortAddress(pool.matching.matcher)}</span>
                </span>
                <span className="leader" aria-hidden="true" />
                <span className="amt">{fmtUsdc(pool.matching.amountUsdc)} USDC</span>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={busy || pool.matching.refunded}
                  onClick={() =>
                    run(
                      "Triggering match refund…",
                      "Matching pledge returned to the matcher.",
                      () => refundMatch(signer as NonNullable<typeof signer>, pool.id, pool.contractId),
                    )
                  }
                >
                  <FontAwesomeIcon icon={faRotateLeft} aria-hidden="true" />
                  {pool.matching.refunded ? "Refunded" : "Refund match"}
                </button>
              </li>
            )}
          </ul>
        </div>
      )}

      {showExcess && (
        <div>
          <p className="muted" style={{ marginTop: 0 }}>
            This bill raised {fmtUsdc(pool.raisedUsdc)} USDC against a{" "}
            {fmtUsdc(pool.targetUsdc)} target. The beneficiary claims
            exactly the target; the {fmtUsdc(excess)} USDC excess returns
            pro-rata to everyone who funded the bill, matcher included.
            Anyone can trigger each refund; the money can only return to
            its sender. Amounts are proportional shares, and the last
            refund triggered sweeps any rounding remainder.
          </p>
          <ul className="line-items" aria-label="Excess refunds">
            {sources.map(({ address, expectedUsdc, claimed }) => {
              // Storage claimed state wins; excess_refund events are
              // only the fallback when the storage read is absent
              // (they age out of RPC retention, storage does not).
              const done = claimed ?? excessDone.has(address);
              return (
                <li key={address}>
                  <span className="who mono">{shortAddress(address)}</span>
                  <span className="leader" aria-hidden="true" />
                  <span className="amt">about {fmtUsdc(expectedUsdc)} USDC</span>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    disabled={busy || done}
                    onClick={() =>
                      run(
                        "Triggering excess refund…",
                        `Excess share sent back to ${shortAddress(address)}.`,
                        () =>
                          refundExcess(
                            signer as NonNullable<typeof signer>,
                            pool.id,
                            address,
                            pool.contractId,
                          ),
                      )
                    }
                  >
                    <FontAwesomeIcon icon={faRotateLeft} aria-hidden="true" />
                    {done ? "Returned" : "Return excess"}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <TxStatus state={txState} />
    </section>
  );
}

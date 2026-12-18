"use client";

/**
 * Organiser-only claim-code recovery. Visible only when the connected
 * wallet is this pool's organiser. Shows the code saved in this browser
 * at creation, and can rotate to a fresh code on-chain if it was lost.
 * Rotation cannot move funds or change the beneficiary.
 */

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCopy, faCheck, faKey, faBan } from "@fortawesome/free-solid-svg-icons";
import { Pool, generateClaimCode, loadClaimCode, saveClaimCode } from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";
import { rotateClaimCode, cancelPool } from "@/lib/tx";
import { TxStatus, TxState } from "@/components/TxStatus";

export function OrganizerPanel({ pool }: { pool: Pool }) {
  const { signer } = useWallet();
  const [savedCode, setSavedCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [txState, setTxState] = useState<TxState>({ phase: "idle" });
  const [confirmCancel, setConfirmCancel] = useState(false);
  const busy = txState.phase === "pending";

  useEffect(() => {
    setSavedCode(loadClaimCode(pool.id, pool.contractId));
  }, [pool.id, pool.contractId]);

  if (pool.isDemo || pool.claimed || pool.cancelled) return null;
  // Deadline passed below target: refunds are the path, there is no
  // claim left to issue a code for.
  if (Math.floor(Date.now() / 1000) > pool.deadline && pool.raisedUsdc < pool.targetUsdc)
    return null;
  if (!signer || signer.address !== pool.organizer) return null;

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function rotate() {
    if (!signer) return;
    const fresh = generateClaimCode();
    setTxState({ phase: "pending", label: "Rotating the claim code…" });
    const result = await rotateClaimCode(signer, pool.id, fresh, pool.contractId);
    if (result.ok) {
      saveClaimCode(pool.id, fresh, pool.contractId);
      setSavedCode(fresh);
    }
    setTxState({
      phase: "done",
      label: result.ok
        ? "New claim code is live. The old code no longer works. Give the new code to the beneficiary privately."
        : "",
      result,
    });
  }

  async function cancel() {
    if (!signer) return;
    setTxState({ phase: "pending", label: "Cancelling this bill…" });
    const result = await cancelPool(signer, pool.id, pool.contractId);
    setTxState({
      phase: "done",
      label: result.ok
        ? "Bill cancelled. Every contributor and the matcher can now refund in full. You receive nothing."
        : "",
      result,
    });
    if (result.ok) setTimeout(() => window.location.reload(), 1600);
  }

  const canCancel =
    pool.supportsCancelExit &&
    pool.raisedUsdc < pool.targetUsdc &&
    Math.floor(Date.now() / 1000) <= pool.deadline;

  return (
    <section className="form-card" aria-labelledby="organiser-heading">
      <h2 className="serif" id="organiser-heading" style={{ fontSize: 26, marginBottom: 8 }}>
        <FontAwesomeIcon icon={faKey} aria-hidden="true" /> Organiser claim code
      </h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Only you see this, because your wallet organised this bill. The
        beneficiary needs this code plus their account to claim.
      </p>
      {savedCode ? (
        <div className="claim-code-box">
          <span className="code">{savedCode}</span>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => copy(savedCode)}>
            <FontAwesomeIcon icon={copied ? faCheck : faCopy} aria-hidden="true" />
            {copied ? "Copied" : "Copy code"}
          </button>
        </div>
      ) : (
        <p className="muted">
          No code saved in this browser. If you lost it, rotate to a fresh
          code below. Rotation cannot move the money or change who gets
          paid, it only reissues the code.
        </p>
      )}
      {pool.supportsRotate && (
      <button
        type="button"
        className="btn btn-quiet"
        disabled={busy}
        onClick={rotate}
        style={{ width: "100%", marginTop: 12 }}
      >
        {busy ? "Rotating…" : savedCode ? "Rotate to a new code" : "Issue a new code"}
      </button>
      )}
      {canCancel && (
        <div style={{ marginTop: 20, borderTop: "1px solid var(--line)", paddingTop: 16 }}>
          <h3 style={{ marginTop: 0 }}>Cancel this bill</h3>
          <p className="muted">
            Cancelling stops contributions and claiming. Every contributor
            and the matcher refunds in full, and you, the organiser,
            receive nothing. This cannot be undone, and it is only
            possible before the target is met.
          </p>
          {!confirmCancel ? (
            <button type="button" className="btn btn-quiet" disabled={busy}
              onClick={() => setConfirmCancel(true)} style={{ width: "100%" }}>
              <FontAwesomeIcon icon={faBan} aria-hidden="true" /> Cancel bill
            </button>
          ) : (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={cancel}>
                {busy ? "Cancelling…" : "Yes, cancel and refund everyone"}
              </button>
              <button type="button" className="btn btn-quiet" disabled={busy}
                onClick={() => setConfirmCancel(false)}>
                Keep the bill open
              </button>
            </div>
          )}
        </div>
      )}
      <TxStatus state={txState} />
    </section>
  );
}

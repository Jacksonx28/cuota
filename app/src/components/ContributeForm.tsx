"use client";

import { useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faHandHoldingHeart, faKey, faReceipt } from "@fortawesome/free-solid-svg-icons";
import { Pool, fmtUsdc, writeNotReady } from "@/lib/cuota";

export function ContributeForm({ pool }: { pool: Pool }) {
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const closed = pool.status !== "open";
  const left = Math.max(0, pool.targetUsdc - pool.raisedUsdc);

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    setError(null);
    const n = Number(amount);
    if (!amount || Number.isNaN(n) || n <= 0) {
      setFieldErr("Enter an amount above zero, in USDC.");
      return;
    }
    setFieldErr(null);
    setBusy(true);
    // TODO(binding): contribute(pool_id, from, amount) signed via Freighter.
    const res = await writeNotReady("this contribution");
    setBusy(false);
    if (!res.ok) setError(res.error ?? "Something went wrong.");
  }

  return (
    <div className="form-card">
      <h2 className="serif" style={{ fontSize: 26, marginBottom: 8 }}>
        Pay your share
      </h2>
      {pool.isDemo && (
        <p className="muted" style={{ marginTop: 0 }}>
          This is the demo bill with sample data. The form shows the real
          flow, but no money moves here.
        </p>
      )}
      {closed ? (
        <p>
          This bill is {pool.status}. Contributions are closed.{" "}
          <Link href={`/pool/${pool.id}/receipt`}>See the final receipt</Link>.
        </p>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <div className="quick-amounts" role="group" aria-label="Quick amounts">
            {[10, 25, 50, 100].map((q) => (
              <button
                key={q}
                type="button"
                aria-pressed={amount === String(q)}
                onClick={() => setAmount(String(q))}
              >
                {q}
              </button>
            ))}
            {left > 0 && (
              <button
                type="button"
                aria-pressed={amount === String(left)}
                onClick={() => setAmount(String(left))}
              >
                Finish it: {fmtUsdc(left)}
              </button>
            )}
          </div>
          <div className="field">
            <label htmlFor="amount">Amount (USDC)</label>
            <p className="hint" id="amount-hint">
              Goes to the escrow, not to the organiser. Refunded in full if
              the target is missed.
            </p>
            <input
              id="amount"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="25"
              aria-describedby={`amount-hint${fieldErr ? " amount-error" : ""}`}
              aria-invalid={Boolean(fieldErr)}
              required
            />
            {fieldErr && (
              <p className="field-error" id="amount-error" role="alert">
                {fieldErr}
              </p>
            )}
          </div>
          <button type="submit" className="btn btn-marigold" disabled={busy} style={{ width: "100%" }}>
            <FontAwesomeIcon icon={faHandHoldingHeart} aria-hidden="true" />
            {busy ? "Sending…" : "Contribute with Freighter"}
          </button>
        </form>
      )}
      <p style={{ marginTop: 20, display: "flex", gap: 18, flexWrap: "wrap" }}>
        <Link href={`/pool/${pool.id}/claim`}>
          <FontAwesomeIcon icon={faKey} aria-hidden="true" /> Beneficiary claim
        </Link>
        <Link href={`/pool/${pool.id}/receipt`}>
          <FontAwesomeIcon icon={faReceipt} aria-hidden="true" /> Final receipt
        </Link>
      </p>
    </div>
  );
}

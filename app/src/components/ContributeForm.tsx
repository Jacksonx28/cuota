"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faHandHoldingHeart, faKey, faReceipt } from "@fortawesome/free-solid-svg-icons";
import { Pool, fmtUsdc, isValidAmount } from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";
import { contribute } from "@/lib/tx";
import { WalletPicker } from "@/components/WalletPicker";
import { TxStatus, TxState } from "@/components/TxStatus";

export function ContributeForm({ pool }: { pool: Pool }) {
  const { signer } = useWallet();
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [txState, setTxState] = useState<TxState>({ phase: "idle" });
  const closed = pool.status !== "open" && pool.status !== "funded";
  const left = Math.max(0, pool.targetUsdc - pool.raisedUsdc);
  const busy = txState.phase === "pending";

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    const n = Number(amount);
    if (!isValidAmount(amount)) {
      setFieldErr("Enter an amount above zero, in USDC, up to 7 decimal places.");
      return;
    }
    if (!signer) {
      setFieldErr("Connect Freighter or pick the demo wallet first.");
      return;
    }
    setFieldErr(null);
    setTxState({ phase: "pending", label: "Sending your share to the escrow…" });
    const result = await contribute(signer, pool.id, amount);
    setTxState({
      phase: "done",
      label: `Your ${fmtUsdc(n)} USDC is on the bill.`,
      result,
    });
    if (result.ok) router.refresh();
  }

  return (
    <div className="form-card">
      <h2 className="serif" style={{ fontSize: 26, marginBottom: 8 }}>
        Pay your share
      </h2>
      {pool.isDemo ? (
        <p className="muted" style={{ marginTop: 0 }}>
          This is the demo bill with sample data. The form shows the real
          flow, but no money moves here. Start a bill to try it live on
          testnet.
        </p>
      ) : closed ? (
        <p>
          This bill is {pool.status}. Contributions are closed.{" "}
          <Link href={`/pool/${pool.id}/receipt`}>See the final receipt</Link>.
        </p>
      ) : (
        <>
          <WalletPicker />
          <form onSubmit={onSubmit} noValidate>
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
                Goes to the escrow, not to the organiser. Refunded in full
                if the target is missed. Anyone with this link can pay a
                share. Amounts over the target go to the beneficiary too.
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
            <button
              type="submit"
              className="btn btn-marigold"
              disabled={busy}
              style={{ width: "100%" }}
            >
              <FontAwesomeIcon icon={faHandHoldingHeart} aria-hidden="true" />
              {busy ? "Sending…" : "Contribute"}
            </button>
          </form>
          <TxStatus state={txState} />
        </>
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

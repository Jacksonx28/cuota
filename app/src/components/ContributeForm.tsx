"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faHandHoldingHeart,
  faHandHoldingHand,
  faKey,
  faReceipt,
  faCopy,
  faCheck,
} from "@fortawesome/free-solid-svg-icons";
import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import { ReceiptStudio } from "./ReceiptStudio";
import { formatReceiptDateTime, type ReceiptData } from "@/lib/receipt";
import { Pool, contributionsOpen, coverShareText, fmtUsdc, isValidAmount, poolHref, poolPhase, shortAddress } from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";
import { contribute, contributeFor } from "@/lib/tx";
import { WalletPicker } from "@/components/WalletPicker";
import { TxStatus, TxState } from "@/components/TxStatus";

export interface CoverRequest {
  forAddress: string;
  name: string;
  amount?: string;
}

export function ContributeForm({
  pool,
  cover,
}: {
  pool: Pool;
  cover?: CoverRequest;
}) {
  const { signer } = useWallet();
  const router = useRouter();
  const [amount, setAmount] = useState(cover?.amount ?? "");
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [txState, setTxState] = useState<TxState>({ phase: "idle" });
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [displayName, setDisplayName] = useState("");
  const receiptRef = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  useEffect(() => { if (receipt) receiptRef.current?.focus(); }, [receipt]);
  const closed = !pool.isDemo && !contributionsOpen(pool);
  const fundedOpen = !pool.isDemo && poolPhase(pool) === "funded-open";
  const left = Math.max(0, pool.targetUsdc - pool.raisedUsdc);
  const busy = txState.phase === "pending";

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    if (sending.current) return;
    const n = Number(amount);
    if (!isValidAmount(amount)) {
      setFieldErr(
        "Enter an amount above zero, in USDC, up to 7 decimal places.",
      );
      return;
    }
    if (!signer) {
      setFieldErr("Connect Freighter or pick the demo wallet first.");
      return;
    }
    setFieldErr(null);
    setTxState({
      phase: "pending",
      label: "Sending to the escrow…",
    });
    sending.current = true;
    let result;
    try { result = cover && pool.supportsCover ? await contributeFor(signer, pool.id, cover.forAddress, cover.name, amount, pool.contractId) : await contribute(signer, pool.id, amount, pool.contractId); }
    catch { result = { ok: false, error: "Contribution could not be confirmed. Check your wallet before retrying." }; }
    finally { sending.current = false; }
    setTxState({
      phase: "done",
      label: cover ? `${fmtUsdc(n)} USDC is on the bill as ${cover.name}'s share, covered by you.` : `Your ${fmtUsdc(n)} USDC is on the bill.`,
      result,
    });
    if (result.ok) {
      const now=formatReceiptDateTime(new Date());
      setReceipt({title: pool.title, subtitle: "Your contribution", status: "Contribution confirmed", demo: false, dates: [...(pool.createdAt?[{label:"Pool created",value:formatReceiptDateTime(pool.createdAt)}]:[]), ...(pool.deadline>0?[{label:"Closes",value:formatReceiptDateTime(pool.deadline)}]:[])], generatedAt: now, rows: [{name: displayName.trim() || shortAddress(signer.address), amount: n, txHash: result.txHash, at: now}]});
      setAmount("");
      router.refresh();
    }
  }

  return (
    <div className="form-card">
      <h2 className="serif" style={{ fontSize: 26, marginBottom: 8 }}>
        {cover ? `Cover ${cover.name}'s share` : "Pay your share"}
      </h2>
      {fundedOpen && !cover && (
        <p className="hint" role="note">
          Target already reached: {fmtUsdc(pool.raisedUsdc)} of{" "}
          {fmtUsdc(pool.targetUsdc)} USDC. You can still add a share before
          the deadline.{" "}
          {pool.supportsExcessRefund
            ? "The beneficiary claims exactly the target, and everything above it returns to contributors pro-rata."
            : "On this earlier contract the beneficiary claims the full amount, excess included."}{" "}
          Or go straight to the{" "}
          <Link href={poolHref(pool, "/claim")}>beneficiary claim</Link>.
        </p>
      )}
      {cover && !pool.isDemo && !closed && (
        <p className="hint" role="note">
          You are covering {cover.name} ({shortAddress(cover.forAddress)}).
          The bill will show this as {cover.name}&apos;s share, covered by
          you. Plainly: refund and withdrawal rights stay with you, the
          payer. If the target is missed or the bill is cancelled, the
          money returns to your wallet, never to {cover.name}.
        </p>
      )}
      {pool.isDemo ? (
        <div>
          <p className="muted" style={{ marginTop: 0 }}>
            This is the demo bill with sample data. The form shows the real
            flow, but no money moves here. Start a bill to try it live on
            testnet.
          </p>
          <div className="demo-pay-preview">
            <span className="eyebrow">TRY CHOOSING A SHARE</span>
            <div
              className="quick-amounts"
              role="group"
              aria-label="Demo contribution amounts"
            >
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
            </div>
            <div className="demo-amount">
              {amount || "25"} <small>test USDC</small>
            </div>
            <p>
              Preview only. Start a testnet bill to contribute with a wallet.
            </p>
            <button type="button" className="btn btn-quiet" onClick={() => setReceipt({title: pool.title, subtitle: "Your contribution", status: "Sample contribution", demo: true, rows: [{name: "Ada", amount: Number(amount || 25)}]})}>Preview a sample receipt</button>
            <Link href="/create" className="btn btn-primary">
              Start a testnet bill
            </Link>
          </div>
        </div>
      ) : closed ? (
        <p>
          This bill is {pool.status}. Contributions are closed.{" "}
          <Link href={poolHref(pool, "/receipt")}>See the final receipt</Link>.
        </p>
      ) : (
        <>
          <WalletPicker role={cover ? "Covering" : "Paying"} />
          <form onSubmit={onSubmit} noValidate>
            <div className="field"><label htmlFor="contributor-display-name">Receipt name (optional)</label><input id="contributor-display-name" type="text" autoComplete="nickname" value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={70} placeholder="Your name or a nickname" disabled={busy}/><p className="hint">For your receipt only. You can hide it before sharing.</p></div>
            <div
              className="quick-amounts"
              role="group"
              aria-label="Quick amounts"
            >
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
                {cover
                  ? `Pay part or all of ${cover.name}'s share. It counts toward the target and any matching threshold. Refunds return to you, the payer.`
                  : pool.supportsExcessRefund
                    ? "Goes to the escrow, not to the organiser. Refunded in full if the target is missed. Anyone with this link can pay a share. If the group overfunds, the beneficiary claims exactly the target and the excess returns to contributors pro-rata."
                    : "Goes to the escrow, not to the organiser. Refunded in full if the target is missed. Anyone with this link can pay a share. This bill runs on an earlier contract: if the group overfunds, the beneficiary claims the full amount, excess included."}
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
              {busy ? "Sending…" : cover ? `Cover ${cover.name}` : "Contribute"}
            </button>
          </form>
          <TxStatus state={txState} />
        </>
      )}
      {receipt && <div ref={receiptRef} tabIndex={-1} className="contribution-receipt"><h3>{receipt.demo ? "Your sample receipt" : "Your contribution is confirmed"}</h3><ReceiptStudio key={`${receipt.generatedAt}-${receipt.rows[0].amount}`} data={receipt} compact /></div>}
      {!pool.isDemo && !closed && !fundedOpen && !cover && pool.supportsCover && <AskToCover pool={pool} />}
      <p style={{ marginTop: 20, display: "flex", gap: 18, flexWrap: "wrap" }}>
        <Link href={poolHref(pool, "/claim")}>
          <FontAwesomeIcon icon={faKey} aria-hidden="true" /> Beneficiary claim
        </Link>
        <Link href={poolHref(pool, "/receipt")}>
          <FontAwesomeIcon icon={faReceipt} aria-hidden="true" /> Final receipt
        </Link>
      </p>
    </div>
  );
}

/** Ask someone to cover my share: builds a link carrying my address,
 *  display name, and share amount. Whoever pays through it is credited
 *  on my line, and refund rights stay with them, the payer. */
function AskToCover({ pool }: { pool: Pool }) {
  const { signer } = useWallet();
  const [name, setName] = useState("");
  const [share, setShare] = useState("");
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const left = Math.max(0, pool.targetUsdc - pool.raisedUsdc);

  function coverUrl(): string | null {
    if (!signer) {
      setErr("Connect your wallet first, so the link knows whose share it is.");
      return null;
    }
    if (!name.trim()) {
      setErr("Add your name, so the bill line says whose share it is.");
      return null;
    }
    if (!isValidAmount(share)) {
      setErr("Enter your share amount in USDC.");
      return null;
    }
    setErr(null);
    const q = new URLSearchParams({
      coverFor: signer.address,
      coverName: name.trim().slice(0, 40),
      coverAmount: share,
    });
    q.set("c", pool.contractTag);
    return `${window.location.origin}/pool/${pool.id}?${q.toString()}`;
  }

  async function copyLink() {
    const url = coverUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErr("Copy failed. Long-press the WhatsApp button to share instead.");
    }
  }

  function whatsapp() {
    const url = coverUrl();
    if (!url) return;
    const text = coverShareText(pool, url, name.trim(), share);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noreferrer");
  }

  return (
    <div style={{ marginTop: 24, borderTop: "1px solid var(--line, #e5ddd2)", paddingTop: 18 }}>
      <h3 className="serif" style={{ fontSize: 20, marginBottom: 6 }}>
        <FontAwesomeIcon icon={faHandHoldingHand} aria-hidden="true" /> Ask
        someone to cover me
      </h3>
      <p className="hint" style={{ marginTop: 0 }}>
        Salary delayed, friend fronting you? Send a cover link. They pay
        part or all of your share, the bill credits your line, and if the
        bill refunds, the money goes back to them, not you.
        {left > 0 ? ` ${fmtUsdc(left)} USDC still to go on this bill.` : ""}
      </p>
      <div className="field">
        <label htmlFor="cover-name">Your name on the bill</label>
        <input
          id="cover-name"
          type="text"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Jackson"
        />
      </div>
      <div className="field">
        <label htmlFor="cover-share">Your share (USDC)</label>
        <input
          id="cover-share"
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={share}
          onChange={(e) => setShare(e.target.value)}
          placeholder="40"
        />
      </div>
      {err && (
        <p className="field-error" role="alert">
          {err}
        </p>
      )}
      <p style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: 0 }}>
        <button type="button" className="btn btn-quiet btn-sm" onClick={copyLink}>
          <FontAwesomeIcon icon={copied ? faCheck : faCopy} aria-hidden="true" />
          {copied ? "Cover link copied" : "Copy cover link"}
        </button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={whatsapp}>
          <FontAwesomeIcon icon={faWhatsapp} aria-hidden="true" /> Ask on WhatsApp
        </button>
      </p>
    </div>
  );
}

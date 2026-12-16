"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faReceipt, faWallet } from "@fortawesome/free-solid-svg-icons";
import {
  fetchMyBills,
  fmtUsdc,
  loadClaimCode,
  type MyBill,
} from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";

const STAMP: Record<string, { label: string; cls: string }> = {
  paid: { label: "PAID", cls: "stamp-paid" },
  refunded: { label: "REFUNDED", cls: "stamp-refunded" },
  funded: { label: "TARGET MET", cls: "stamp-match" },
  expired: { label: "DEADLINE PASSED", cls: "stamp-refunded" },
  open: { label: "OPEN", cls: "stamp-match" },
  cancelled: { label: "CANCELLED", cls: "stamp-cancelled" },
};

export default function MyBills() {
  const { signer, connectFreighter, useDemoWallet, busy } = useWallet();
  const [bills, setBills] = useState<MyBill[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!signer) {
      setBills(null);
      return;
    }
    let cancelled = false;
    setError(null);
    fetchMyBills(signer.address)
      .then((rows) => {
        if (!cancelled) setBills(rows);
      })
      .catch(() => {
        if (!cancelled)
          setError(
            "The Stellar testnet RPC is not answering right now. Your bills are safe on chain; try again in a minute.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [signer]);

  return (
    <div className="wrap">
      <section className="section" aria-labelledby="my-bills-title">
        <h1 id="my-bills-title">My bills</h1>
        <p className="lede">
          Every bill your connected wallet organises, contributes to,
          matches, or is named to receive, read straight from contract
          events.
        </p>

        {!signer && (
          <div style={{ maxWidth: "56ch" }}>
            <p>
              Connect a wallet to see your bills. Freighter if you have
              one, or the labelled demo wallet for a one-tap look.
            </p>
            <p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={connectFreighter}
                disabled={busy}
              >
                <FontAwesomeIcon icon={faWallet} aria-hidden="true" />{" "}
                Connect Freighter
              </button>{" "}
              <button
                type="button"
                className="btn btn-quiet"
                onClick={useDemoWallet}
                disabled={busy}
              >
                Use demo wallet
              </button>
            </p>
          </div>
        )}

        {signer && error && <p role="status">{error}</p>}
        {signer && !error && bills === null && (
          <p role="status">Reading your bills from the chain…</p>
        )}
        {signer && bills !== null && bills.length === 0 && (
          <div style={{ maxWidth: "56ch" }}>
            <p>
              No bills for this wallet yet. Start one and share the link,
              or open a bill link someone sent you and pay your line.
            </p>
            <p>
              <Link href="/create" className="btn btn-primary">
                Start a bill
              </Link>{" "}
              <Link href="/pool/demo" className="btn btn-quiet">
                See a demo bill
              </Link>
            </p>
          </div>
        )}

        {bills?.map(({ pool, roles }) => {
          const stamp = STAMP[pool.status] ?? STAMP.open;
          const code =
            roles.includes("Organiser") && typeof window !== "undefined"
              ? loadClaimCode(pool.id)
              : null;
          return (
            <article
              key={pool.id}
              className="bill"
              style={{ marginBottom: 18, maxWidth: 640 }}
            >
              <div className="bill-head">
                <div>
                  <div className="bill-title">{pool.title}</div>
                  <div className="bill-meta">
                    Bill #{pool.id} · {roles.join(" · ")}
                  </div>
                </div>
                <span className={`stamp ${stamp.cls}`}>{stamp.label}</span>
              </div>
              <p className="bill-amounts">
                <span className="bill-raised num">{fmtUsdc(pool.raisedUsdc)}</span>{" "}
                <span className="bill-target">
                  of {fmtUsdc(pool.targetUsdc)} USDC
                </span>
              </p>
              {code && (
                <p className="bill-meta">
                  Claim code saved in this browser:{" "}
                  <span className="mono">{code}</span>
                </p>
              )}
              <p style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <Link href={`/pool/${pool.id}`} className="btn btn-quiet btn-sm">
                  <FontAwesomeIcon icon={faReceipt} aria-hidden="true" /> Open bill
                </Link>
                {roles.includes("Beneficiary") && !pool.claimed && (
                  <Link href={`/pool/${pool.id}/claim`} className="btn btn-marigold btn-sm">
                    Claim
                  </Link>
                )}
                <Link href={`/pool/${pool.id}/receipt`} className="btn btn-quiet btn-sm">
                  Receipt
                </Link>
              </p>
            </article>
          );
        })}
      </section>
    </div>
  );
}

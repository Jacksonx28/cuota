"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faReceipt,
  faWallet,
  faArrowRight,
} from "@fortawesome/free-solid-svg-icons";
import { fetchMyBills, fmtUsdc, loadClaimCode, type MyBill } from "@/lib/cuota";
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
  const { signer, connectFreighter, useDemoWallet, busy, note } = useWallet();
  const [bills, setBills] = useState<MyBill[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("All bills");
  const [search, setSearch] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!signer) {
      setBills(null);
      return;
    }
    let cancelled = false;
    setError(null);
    setBills(null);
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
  }, [signer, retry]);

  const visibleBills = bills?.filter(({ pool, roles }) => {
    const matches =
      filter === "All bills" ||
      (filter === "Organising" && roles.includes("Organiser")) ||
      (filter === "Contributing" && roles.includes("Contributor")) ||
      (filter === "Receiving" && roles.includes("Beneficiary"));
    return (
      matches &&
      (pool.title + " " + pool.id).toLowerCase().includes(search.toLowerCase())
    );
  });

  return (
    <div className="wrap">
      <section aria-labelledby="my-bills-title">
        <div className="dashboard-intro workspace-head">
          <div>
            <span className="eyebrow">YOUR SHARED GOALS, IN ONE PLACE</span>
            <h1 id="my-bills-title">My bills</h1>
            <p className="lede">
              Every bill your connected wallet organises, contributes to,
              matches, or is named to receive, read straight from contract
              events.
            </p>
          </div>
          <Link href="/create" className="btn btn-primary">
            Start a bill <FontAwesomeIcon icon={faArrowRight} />
          </Link>
        </div>

        {!signer && (
          <div className="empty-bills">
            <div className="empty-content">
              <h2>
                Your people.
                <br />
                Your bills. All here.
              </h2>
              <p>
                Connect a wallet to see your bills. Freighter if you have one,
                or the labelled demo wallet for a one-tap look.
              </p>
              <p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={connectFreighter}
                  disabled={busy}
                >
                  <FontAwesomeIcon icon={faWallet} aria-hidden="true" /> Connect
                  Freighter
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
              {note && <p role="status">{note}</p>}
              <Link href="/pool/demo" className="text-link">
                Take a look at a demo <FontAwesomeIcon icon={faArrowRight} />
              </Link>
            </div>
            <div className="empty-art" aria-hidden="true">
              <div className="empty-art-ticket">
                <FontAwesomeIcon icon={faReceipt} />
                <b>A little together goes a long way.</b>
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>
        )}

        {signer && error && (
          <div className="state-card" role="status">
            <h2>A moment to reconnect.</h2>
            <p>{error}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setRetry((n) => n + 1)}
            >
              Try again
            </button>
          </div>
        )}
        {signer && !error && bills === null && (
          <div role="status">
            <p>Reading your bills from the chain…</p>
            <div className="loading-skeleton" aria-hidden="true" />
          </div>
        )}
        {signer && bills !== null && bills.length === 0 && (
          <div className="state-card">
            <h2>Your first shared goal starts here.</h2>
            <p>
              No bills for this wallet yet. Start one and share the link, or
              open a bill link someone sent you and pay your line.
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

        {signer && bills && bills.length > 0 && (
          <div className="dashboard-tools">
            <div className="bill-filters" aria-label="Filter bills">
              {["All bills", "Organising", "Contributing", "Receiving"].map(
                (f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={filter === f}
                    onClick={() => setFilter(f)}
                  >
                    {f}
                  </button>
                ),
              )}
            </div>
            <input
              className="search-input"
              type="search"
              aria-label="Search your bills"
              placeholder="Find a bill by name or number"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
        {signer && bills && bills.length > 0 && visibleBills?.length === 0 && (
          <div className="state-card">
            <h2>No bills match that search.</h2>
            <p>Try another name, or reset the filters.</p>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                setSearch("");
                setFilter("All bills");
              }}
            >
              Show all bills
            </button>
          </div>
        )}
        <div className="bills-grid">
          {visibleBills?.map(({ pool, roles }) => {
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
                  <span className="bill-raised num">
                    {fmtUsdc(pool.raisedUsdc)}
                  </span>{" "}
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
                  <Link
                    href={`/pool/${pool.id}`}
                    className="btn btn-quiet btn-sm"
                  >
                    <FontAwesomeIcon icon={faReceipt} aria-hidden="true" /> Open
                    bill
                  </Link>
                  {roles.includes("Beneficiary") && !pool.claimed && (
                    <Link
                      href={`/pool/${pool.id}/claim`}
                      className="btn btn-marigold btn-sm"
                    >
                      Claim
                    </Link>
                  )}
                  <Link
                    href={`/pool/${pool.id}/receipt`}
                    className="btn btn-quiet btn-sm"
                  >
                    Receipt
                  </Link>
                </p>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faReceipt,
  faWallet,
  faArrowRight,
  faPlugCircleXmark,
  faMagnifyingGlass,
  faRotateRight,
} from "@fortawesome/free-solid-svg-icons";
import { fetchMyBills, fmtUsdc, loadClaimCode, poolHref, type MyBill } from "@/lib/cuota";
import { ReceiptList } from "@/components/TxReceipts";
import { useWallet } from "@/lib/wallet";

const STAMP: Record<string, { label: string; cls: string }> = {
  paid: { label: "PAID", cls: "stamp-paid" },
  refunded: { label: "REFUNDED", cls: "stamp-refunded" },
  funded: { label: "TARGET MET", cls: "stamp-match" },
  expired: { label: "DEADLINE PASSED", cls: "stamp-refunded" },
  open: { label: "OPEN", cls: "stamp-match" },
  cancelled: { label: "CANCELLED", cls: "stamp-cancelled" },
};

const CACHE_PREFIX = "cuota-my-bills-cache-v2-";

/** Last good read for this wallet, so a flaky RPC never blanks the page.
 *  Shown only while refreshing or after retries fail, always labelled. */
function loadCachedBills(address: string): MyBill[] | null {
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + address);
    return raw ? (JSON.parse(raw) as MyBill[]) : null;
  } catch {
    return null;
  }
}
function saveCachedBills(address: string, bills: MyBill[]) {
  try {
    window.localStorage.setItem(CACHE_PREFIX + address, JSON.stringify(bills));
  } catch {}
}

export default function MyBills() {
  const { signer, connectFreighter, useDemoWallet, busy, note } = useWallet();
  const [bills, setBills] = useState<MyBill[] | null>(null);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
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
    const cached = loadCachedBills(signer.address);
    if (cached) {
      setBills(cached);
      setStale(true);
    } else {
      setBills(null);
      setStale(false);
    }
    setRefreshing(true);
    fetchMyBills(signer.address)
      .then((rows) => {
        if (cancelled) return;
        setBills(rows);
        setStale(false);
        saveCachedBills(signer.address, rows);
      })
      .catch((err) => {
        console.warn("[cuota] My bills read failed after retries:", err);
        if (cancelled) return;
        // Only a real failure with nothing cached earns the error card.
        if (!cached)
          setError(
            "We retried the Stellar testnet a few times and it still is not answering. Your bills are safe on chain; nothing here can move money.",
          );
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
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
              matches, or is named to receive, read straight from the
              contract.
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
              <p className="empty-actions">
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
          <div className="state-card state-card-art" role="status">
            <div className="state-copy">
              <span className="state-medallion" aria-hidden="true">
                <FontAwesomeIcon icon={faPlugCircleXmark} />
              </span>
              <span className="eyebrow">CONNECTION PAUSED</span>
              <h2>A moment to reconnect.</h2>
              <p>{error}</p>
              <p className="state-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setRetry((n) => n + 1)}
                >
                  <FontAwesomeIcon icon={faRotateRight} aria-hidden="true" />
                  Try again
                </button>
                <Link href="/pool/demo" className="btn btn-quiet">
                  See a demo bill
                </Link>
              </p>
            </div>
            <div className="empty-art" aria-hidden="true">
              <div className="empty-art-ticket">
                <FontAwesomeIcon icon={faReceipt} />
                <b>Your bills are safe on chain.</b>
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>
        )}
        {signer && !error && bills === null && (
          <div role="status" aria-label="Reading your bills from the chain">
            <p className="bills-status-line">
              Reading your bills from the chain…
            </p>
            <div className="bills-skeleton" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="bill-skeleton-card">
                  <span className="sk sk-title" />
                  <span className="sk sk-meta" />
                  <span className="sk sk-amount" />
                  <span className="sk sk-bar" />
                </div>
              ))}
            </div>
          </div>
        )}
        {signer && bills !== null && (refreshing || stale) && (
          <p className="bills-status-line" role="status">
            {refreshing
              ? "Refreshing from the chain…"
              : "Showing your last saved read. The chain did not answer just now."}
          </p>
        )}
        {signer && bills !== null && bills.length === 0 && (
          <div className="state-card state-card-art">
            <div className="state-copy">
              <span className="state-medallion" aria-hidden="true">
                <FontAwesomeIcon icon={faReceipt} />
              </span>
              <span className="eyebrow">NO BILLS YET</span>
              <h2>Your first shared goal starts here.</h2>
            <p>
              No bills for this wallet yet. Start one and share the link, or
              open a bill link someone sent you and pay your line.
            </p>
            <p className="state-actions">
              <Link href="/create" className="btn btn-primary">
                Start a bill
              </Link>
              <Link href="/pool/demo" className="btn btn-quiet">
                See a demo bill
              </Link>
            </p>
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
            <span className="state-medallion" aria-hidden="true">
              <FontAwesomeIcon icon={faMagnifyingGlass} />
            </span>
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
          {visibleBills?.map(({ pool, roles, myContributionUsdc, receipts, receiptsAgedOut }) => {
            const stamp = STAMP[pool.status] ?? STAMP.open;
            const code =
              roles.includes("Organiser") && typeof window !== "undefined"
                ? loadClaimCode(pool.id, pool.contractId)
                : null;
            return (
              <article
                key={`${pool.contractId}:${pool.id}`}
                className="bill"
                style={{ marginBottom: 18, maxWidth: 640 }}
              >
                <div className="bill-head">
                  <div>
                    <div className="bill-title">{pool.title}</div>
                    <div className="bill-meta">
                      Bill #{pool.id} · {roles.join(" · ")}
                      {pool.legacy ? ` · Earlier contract (${pool.contractTag})` : ""}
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
                {myContributionUsdc !== undefined && myContributionUsdc > 0 && (
                  <p className="bill-meta">
                    You contributed {fmtUsdc(myContributionUsdc)} USDC
                  </p>
                )}
                {receipts.length > 0 && (
                  <div style={{ margin: "12px 0" }}>
                    <p className="bill-meta" style={{ marginBottom: 6 }}>
                      Your transaction receipts
                    </p>
                    <ReceiptList events={receipts} />
                  </div>
                )}
                {receipts.length === 0 && receiptsAgedOut && (
                  <p className="bill-meta">
                    Receipt hashes aged out of the RPC window (about 7
                    days); amounts above are read from contract storage.
                  </p>
                )}
                {code && (
                  <p className="bill-meta">
                    Claim code saved in this browser:{" "}
                    <span className="mono">{code}</span>
                  </p>
                )}
                <p style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <Link
                    href={poolHref(pool)}
                    className="btn btn-quiet btn-sm"
                  >
                    <FontAwesomeIcon icon={faReceipt} aria-hidden="true" /> Open
                    bill
                  </Link>
                  {roles.includes("Beneficiary") && !pool.claimed && (
                    <Link
                      href={poolHref(pool, "/claim")}
                      className="btn btn-marigold btn-sm"
                    >
                      Claim
                    </Link>
                  )}
                  <Link
                    href={poolHref(pool, "/receipt")}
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

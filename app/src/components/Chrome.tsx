"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faReceipt, faWallet } from "@fortawesome/free-solid-svg-icons";
import { shortAddress } from "@/lib/cuota";

export function WalletButton() {
  const [address, setAddress] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function connect() {
    setBusy(true);
    setNote(null);
    try {
      const freighter = await import("@stellar/freighter-api");
      const allowed = await freighter.isAllowed();
      if (!allowed.isAllowed) {
        const access = await freighter.requestAccess();
        if (access.error || !access.address) {
          setNote("Freighter did not grant access. You can still read every bill without a wallet.");
          return;
        }
        setAddress(access.address);
        return;
      }
      const res = await freighter.getAddress();
      if (res.error || !res.address) {
        setNote("Freighter is installed but no account came back. Unlock it and try again.");
        return;
      }
      setAddress(res.address);
    } catch {
      setNote("Freighter was not found in this browser. Install the Freighter extension to contribute, or just read along.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 4 }}>
      <button
        type="button"
        className="btn btn-quiet btn-sm"
        onClick={connect}
        disabled={busy}
        aria-live="polite"
      >
        <FontAwesomeIcon icon={faWallet} aria-hidden="true" />
        {busy
          ? "Connecting…"
          : address
            ? shortAddress(address)
            : "Connect Freighter"}
      </button>
      {note && (
        <span role="status" style={{ fontSize: 13.5, color: "var(--text-muted)", maxWidth: 300 }}>
          {note}
        </span>
      )}
    </span>
  );
}

export function Header() {
  const pathname = usePathname();
  const current = (href: string) =>
    pathname === href ? ("page" as const) : undefined;
  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" className="wordmark" aria-label="Cuota home">
          <span className="mark" aria-hidden="true">
            <FontAwesomeIcon icon={faReceipt} />
          </span>
          Cuota
        </Link>
        <nav className="site-nav" aria-label="Main">
          <Link href="/" aria-current={current("/")}>
            Home
          </Link>
          <Link href="/create" aria-current={current("/create")}>
            Start a bill
          </Link>
          <Link href="/pool/demo" aria-current={current("/pool/demo")}>
            Demo bill
          </Link>
          <WalletButton />
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <p style={{ margin: 0, maxWidth: "52ch" }}>
          Cuota runs on Stellar testnet. Testnet USDC has no cash value, and
          nothing here moves real money yet.
        </p>
        <p style={{ margin: 0 }}>
          Everyone pays their share. Nobody holds the money.
        </p>
      </div>
    </footer>
  );
}

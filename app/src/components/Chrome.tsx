"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faWallet } from "@fortawesome/free-solid-svg-icons";
import { CuotaMark } from "./Logo";
import { shortAddress } from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";

export function WalletButton() {
  const { signer, note, busy, connectFreighter, disconnect } = useWallet();
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 4 }}>
      <button
        type="button"
        className="btn btn-quiet btn-sm"
        onClick={signer ? undefined : connectFreighter}
        disabled={busy}
        aria-live="polite"
      >
        <FontAwesomeIcon icon={faWallet} aria-hidden="true" />
        {busy
          ? "Connecting…"
          : signer
            ? `${signer.mode === "demo" ? "Demo " : ""}${shortAddress(signer.address)}`
            : "Connect Freighter"}
      </button>
      {signer && (
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={disconnect}
        >
          Disconnect
        </button>
      )}
      {note && !signer && (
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
          <CuotaMark size={32} />
          Cuota
        </Link>
        <nav className="site-nav" aria-label="Main">
          <Link href="/" aria-current={current("/")}>
            Home
          </Link>
          <Link href="/create" aria-current={current("/create")}>
            Start a bill
          </Link>
          <Link href="/how-it-works" aria-current={current("/how-it-works")}>
            How it works
          </Link>
          <Link href="/my-bills" aria-current={current("/my-bills")}>
            My bills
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

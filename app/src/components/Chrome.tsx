"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBars,
  faChevronDown,
  faCircleQuestion,
  faCopy,
  faHouse,
  faListUl,
  faMoon,
  faSun,
  faReceipt,
  faRightFromBracket,
  faWallet,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { CuotaMark } from "./Logo";
import { shortAddress } from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";

export function WalletButton() {
  const { signer, note, busy, connectFreighter, disconnect } = useWallet();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);

  // Close the wallet menu on click outside or Escape.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        chipRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // A disconnect (or a fresh connect) always starts with the menu closed.
  useEffect(() => {
    setOpen(false);
    setCopied(false);
  }, [signer?.address]);

  if (!signer) {
    return (
      <span style={{ display: "inline-flex", flexDirection: "column", gap: 4 }}>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={connectFreighter}
          disabled={busy}
          aria-live="polite"
        >
          <FontAwesomeIcon icon={faWallet} aria-hidden="true" />
          {busy ? "Connecting…" : "Connect Freighter"}
        </button>
        {note && (
          <span
            role="status"
            style={{
              fontSize: 13.5,
              color: "var(--text-muted)",
              maxWidth: 300,
            }}
          >
            {note}
          </span>
        )}
      </span>
    );
  }

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(signer.address);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <span className="wallet-menu-root" ref={rootRef}>
      <button
        type="button"
        ref={chipRef}
        className="btn btn-quiet btn-sm"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Wallet ${signer.mode === "demo" ? "demo " : ""}${shortAddress(signer.address)}, open wallet menu`}
      >
        <FontAwesomeIcon icon={faWallet} aria-hidden="true" />
        {`${signer.mode === "demo" ? "Demo " : ""}${shortAddress(signer.address)}`}
        <FontAwesomeIcon
          icon={faChevronDown}
          aria-hidden="true"
          className="wallet-menu-chevron"
        />
      </button>
      {open && (
        <span className="wallet-menu" role="menu" aria-label="Wallet">
          <span className="wallet-menu-address mono" title={signer.address}>
            {signer.address}
          </span>
          <button
            type="button"
            role="menuitem"
            className="wallet-menu-item"
            onClick={copyAddress}
          >
            <FontAwesomeIcon icon={faCopy} aria-hidden="true" />
            {copied ? "Copied" : "Copy address"}
          </button>
          <button
            type="button"
            role="menuitem"
            className="wallet-menu-item wallet-menu-disconnect"
            onClick={() => {
              setOpen(false);
              disconnect();
            }}
          >
            <FontAwesomeIcon icon={faRightFromBracket} aria-hidden="true" />
            Disconnect
          </button>
        </span>
      )}
    </span>
  );
}


export function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    setTheme(current === "dark" ? "dark" : "light");
    const observer = new MutationObserver(() => {
      setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  const flip = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    try { localStorage.setItem("cuota-theme", next); } catch {}
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute("content", next === "dark" ? "#0d1730" : "#294fdb");
    });
    setTheme(next);
  };
  return (
    <button
      type="button"
      className={`theme-toggle ${className}`}
      onClick={flip}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      aria-pressed={theme === "dark"}
      title={theme === "dark" ? "Light mode" : "Dark mode"}
    >
      <FontAwesomeIcon icon={theme === "dark" ? faSun : faMoon} aria-hidden="true" />
      {(className.includes("theme-toggle-sidebar") ||
        className.includes("theme-toggle-footer")) && (
        <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
      )}
    </button>
  );
}

const NAV_LINKS = [
  { href: "/", label: "Home", icon: faHouse },
  { href: "/create", label: "Start a bill", icon: faReceipt },
  { href: "/how-it-works", label: "How it works", icon: faCircleQuestion },
  { href: "/my-bills", label: "My bills", icon: faListUl },
];

export function Header() {
  const pathname = usePathname();
  const current = (href: string) =>
    pathname === href ? ("page" as const) : undefined;
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const closeSidebar = (restoreFocus = true) => {
    setSidebarOpen(false);
    if (restoreFocus) toggleRef.current?.focus();
  };

  // Navigating (or resizing up to desktop) always closes the sidebar.
  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!sidebarOpen) return;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const background = Array.from(document.querySelectorAll<HTMLElement>(".site-header, main, .site-footer"));
    const previousInert = background.map((element) => element.inert);
    background.forEach((element) => { element.inert = true; });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSidebar();
      if (event.key === "Tab") {
        const items = document.querySelectorAll<HTMLElement>(
          "#mobile-sidebar a, #mobile-sidebar button",
        );
        const first = items[0],
          last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    const onResize = () => {
      if (window.innerWidth > 768) setSidebarOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      background.forEach((element, index) => { element.inert = previousInert[index]; });
      toggleRef.current?.focus();
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidebarOpen]);

  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" className="wordmark" aria-label="Cuota home">
          <CuotaMark size={32} />
          Cuota
        </Link>
        <nav className="site-nav" aria-label="Main">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={current(link.href)}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <span className="header-wallet">
          <WalletButton />
        </span>
        <button
          type="button"
          ref={toggleRef}
          className="nav-toggle"
          onClick={() => setSidebarOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={sidebarOpen}
          aria-controls="mobile-sidebar"
          aria-label="Open menu"
        >
          <FontAwesomeIcon icon={faBars} aria-hidden="true" />
        </button>
      </div>
      {sidebarOpen && createPortal(
        <>
          <div
            className="sidebar-overlay"
            aria-hidden="true"
            onClick={() => closeSidebar()}
          />
          <div
            id="mobile-sidebar"
            className="mobile-sidebar"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
          >
            <div className="sidebar-head">
              <span className="sidebar-brand">
                <CuotaMark size={28} />
                Cuota
              </span>
              <button
                type="button"
                ref={closeRef}
                className="sidebar-close"
                onClick={() => closeSidebar()}
                aria-label="Close menu"
              >
                <FontAwesomeIcon icon={faXmark} aria-hidden="true" />
              </button>
            </div>
            <nav className="sidebar-nav" aria-label="Main">
              {NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={current(link.href)}
                  className={
                    pathname === link.href ? "sidebar-link-active" : undefined
                  }
                  onClick={() => setSidebarOpen(false)}
                >
                  <FontAwesomeIcon icon={link.icon} aria-hidden="true" />
                  {link.label}
                </Link>
              ))}
            </nav>
            <ThemeToggle className="theme-toggle-sidebar" />
            <div className="sidebar-bottom">
              <span className="eyebrow">YOUR PEOPLE. ONE PURPOSE.</span>
              <p>One bill. Every share accounted for.</p>
              <Link href="/pool/demo" className="btn btn-primary" onClick={() => setSidebarOpen(false)}>Explore a demo bill</Link>
              <small>Stellar testnet · No real money</small>
            </div>
          </div>
        </>, document.body
      )}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="wrap footer-main">
        <div className="footer-brand">
          <Link href="/" className="wordmark">
            <CuotaMark size={28} />
            Cuota
          </Link>
          <p>
            Everyone pays their share.
            <br />
            Nobody holds the money.
          </p>
        </div>
        <div className="footer-links">
          <div>
            <span>MAKE IT HAPPEN</span>
            <Link href="/create">Start a bill</Link>
            <Link href="/my-bills">My bills</Link>
            <Link href="/pool/demo">Explore the demo</Link>
          </div>
          <div>
            <span>GET TO KNOW CUOTA</span>
            <Link href="/how-it-works">How it works</Link>
            <Link href="/how-it-works#faq-title">Common questions</Link>
            <Link href="/pool/demo/receipt">A sample receipt</Link>
          </div>
        </div>
      </div>
      <div className="wrap footer-bottom">
        <p>
          Built on Stellar testnet. Test tokens have no cash value. Cuota
          settles in USDC on Stellar, not directly into a bank account.
        </p>
        <span>One purpose. Every share accounted for.</span>
        <ThemeToggle className="theme-toggle-footer" />
      </div>
    </footer>
  );
}

"use client";

/**
 * The ONE wallet connection for the whole site. Wallet state is global
 * (WalletProvider in the layout, persisted, silent reconnect), so every
 * feature reads the same signer. Only the primary picker on a page shows
 * connect buttons; secondary pickers just name the connected wallet and
 * role, so nobody is asked to connect per feature.
 */

import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faFlask, faWallet, faCoins } from "@fortawesome/free-solid-svg-icons";
import { shortAddress } from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";
import { fundDemoWallet } from "@/lib/tx";
import { TxStatus, TxState } from "@/components/TxStatus";

export function WalletPicker({ role, secondary }: { role?: string; secondary?: boolean } = {}) {
  const { signer, note, busy, connectFreighter, useDemoWallet } = useWallet();
  const [fundState, setFundState] = useState<TxState>({ phase: "idle" });

  async function fund() {
    if (!signer) return;
    setFundState({ phase: "pending", label: "Funding demo wallet with test USDC…" });
    const result = await fundDemoWallet(signer);
    setFundState({
      phase: "done",
      label: "Demo wallet funded. It now holds test USDC.",
      result,
    });
  }

  if (secondary) {
    return (
      <div className="wallet-picker">
        <p className="wallet-line">
          <FontAwesomeIcon icon={faWallet} aria-hidden="true" />{" "}
          {signer ? (
            <>
              {role ?? "Acting"} as {signer.mode === "demo" ? "demo wallet" : "Freighter"}{" "}
              <span className="mono">{shortAddress(signer.address)}</span>
              <span className="muted">Same connected wallet, no second connect needed.</span>
            </>
          ) : (
            <span className="muted">
              One wallet works for every feature on this bill. Connect once
              in Pay your share above and it covers this too.
            </span>
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="wallet-picker">
      {signer ? (
        <p className="wallet-line">
          <FontAwesomeIcon
            icon={signer.mode === "demo" ? faFlask : faWallet}
            aria-hidden="true"
          />{" "}
          {role ? `${role} as ` : ""}{signer.mode === "demo" ? "demo wallet" : "Freighter"}{" "}
          <span className="mono">{shortAddress(signer.address)}</span>
          {signer.mode === "demo" && (
            <>
              {" "}
              <button type="button" className="btn btn-quiet btn-sm" onClick={fund}>
                <FontAwesomeIcon icon={faCoins} aria-hidden="true" /> Fund with test USDC
              </button>
            </>
          )}
        </p>
      ) : (
        <div className="wallet-actions">
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={connectFreighter}
            disabled={busy}
          >
            <FontAwesomeIcon icon={faWallet} aria-hidden="true" /> Connect Freighter
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={useDemoWallet}
            disabled={busy}
          >
            <FontAwesomeIcon icon={faFlask} aria-hidden="true" /> Use a demo wallet
          </button>
          <span className="muted" style={{ fontSize: 14 }}>
            No wallet? The demo wallet is a testnet account made in this
            browser. Anyone with the link can join in.
          </span>
        </div>
      )}
      {note && (
        <p className="muted" role="status" style={{ fontSize: 14.5 }}>
          {note}
        </p>
      )}
      <TxStatus state={fundState} />
    </div>
  );
}

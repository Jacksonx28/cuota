"use client";

/**
 * Signer chooser shown on every write form: Freighter if you have it,
 * one-tap demo wallet if you do not. Anyone with the link can take part.
 */

import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faFlask, faWallet, faCoins } from "@fortawesome/free-solid-svg-icons";
import { shortAddress } from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";
import { fundDemoWallet } from "@/lib/tx";
import { TxStatus, TxState } from "@/components/TxStatus";

export function WalletPicker() {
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

  return (
    <div className="wallet-picker">
      {signer ? (
        <p className="wallet-line">
          <FontAwesomeIcon
            icon={signer.mode === "demo" ? faFlask : faWallet}
            aria-hidden="true"
          />{" "}
          {signer.mode === "demo" ? "Demo wallet" : "Freighter"}{" "}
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

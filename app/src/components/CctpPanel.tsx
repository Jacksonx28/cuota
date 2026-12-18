"use client";

/**
 * Cross-chain contributions via Circle CCTP (testnet beta).
 *
 * The payer burns USDC on Base Sepolia or Solana devnet with hook data
 * naming this pool; Circle attests; the adapter mints and credits the
 * pool in one Stellar transaction. This panel builds the exact burn
 * parameters, then relays the attestation. Honest state: adapter and
 * relayer are deployed and unit-proven, but an end-to-end testnet burn
 * has not landed yet, so the panel says beta and small amounts only.
 */

import { useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBridgeCircleCheck,
  faCheck,
  faCopy,
  faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons";
import {
  CCTP_ADAPTER_ID,
  CCTP_FORWARDER_RAW_HEX,
  CIRCLE_USDC_SAC,
  Pool,
  buildCctpHookHex,
} from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";

export function CctpPanel({ pool }: { pool: Pool }) {
  const { signer } = useWallet();
  const [contributor, setContributor] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [domain, setDomain] = useState<5 | 6>(6);
  const [burnHash, setBurnHash] = useState("");
  const [relayState, setRelayState] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (pool.isDemo) return null;
  const isCirclePool = pool.tokenId === CIRCLE_USDC_SAC;
  const who = contributor.trim() || signer?.address || "";
  const whoValid = /^G[A-Z2-7]{55}$/.test(who);
  const hookHex = whoValid ? buildCctpHookHex(pool.id, who, who) : "";

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  async function relay() {
    setBusy(true);
    setRelayState("Asking Circle for the attestation…");
    try {
      const res = await fetch("/api/cctp/relay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sourceDomain: domain, txHash: burnHash.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: string;
        detail?: string;
        error?: string;
        stellarTxHash?: string;
      };
      if (!res.ok || !body.ok) {
        setRelayState(body.error ?? "Relay failed. The mint is still retryable.");
      } else if (body.status === "fallback") {
        setRelayState(
          `The bill had closed, so the mint went to your fallback address, not the pool. Transaction ${body.stellarTxHash}.`,
        );
      } else if (body.status === "complete") {
        setRelayState(
          `Credited on Stellar. Transaction ${body.stellarTxHash}. Refresh the bill to see your line.`,
        );
      } else {
        setRelayState(body.detail ?? `Status: ${body.status}. Check again shortly.`);
      }
    } catch {
      setRelayState("Could not reach the relayer. Try again shortly.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="form-card" aria-labelledby="cctp-heading">
      <h2 className="serif" id="cctp-heading" style={{ fontSize: 26, marginBottom: 8 }}>
        <FontAwesomeIcon icon={faBridgeCircleCheck} aria-hidden="true" /> Pay from
        another chain
      </h2>
      {!isCirclePool ? (
        <p className="muted" style={{ marginTop: 0 }}>
          Cross-chain contributions settle in Circle USDC, and this bill
          uses the demo token, so CCTP cannot credit it.{" "}
          <Link href="/create">Start a Circle USDC bill</Link> to accept
          Base Sepolia and Solana devnet contributions.
        </p>
      ) : (
        <>
          <p className="hint" role="note" style={{ marginTop: 0 }}>
            <FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true" />{" "}
            Testnet beta. The adapter and relayer are deployed and
            unit-proven; an end-to-end testnet burn has not landed yet.
            Small test amounts only. No person or server holds the money:
            Circle mints, the adapter credits this bill in the same
            Stellar transaction, or refunds your fallback address if the
            bill has closed.
          </p>
          <div className="field">
            <label htmlFor="cctp-contributor">Your Stellar address (credited + refund fallback)</label>
            <input
              id="cctp-contributor"
              type="text"
              value={contributor}
              onChange={(e) => setContributor(e.target.value)}
              placeholder={signer?.address ?? "G…"}
              autoComplete="off"
              spellCheck={false}
            />
            <p className="hint">
              Refund and withdrawal rights follow this address. It needs a
              Circle USDC trustline to receive a fallback refund.
            </p>
          </div>
          {whoValid ? (
            <>
              <p className="hint">
                Burn USDC on Base Sepolia or Solana devnet with{" "}
                <code>depositForBurnWithHook</code>: destinationDomain{" "}
                <strong>27</strong>, mintRecipient and destinationCaller
                both the forwarder raw id below (either one wrong strands
                the funds permanently), and this hook data.
              </p>
              <div className="share-actions">
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => copy("hook", `0x${hookHex}`)}>
                  <FontAwesomeIcon icon={copied === "hook" ? faCheck : faCopy} aria-hidden="true" />
                  {copied === "hook" ? "Hook data copied" : "Copy hook data"}
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => copy("fwd", `0x${CCTP_FORWARDER_RAW_HEX}`)}>
                  <FontAwesomeIcon icon={copied === "fwd" ? faCheck : faCopy} aria-hidden="true" />
                  {copied === "fwd" ? "Forwarder id copied" : "Copy forwarder raw id"}
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => copy("adapter", CCTP_ADAPTER_ID)}>
                  <FontAwesomeIcon icon={copied === "adapter" ? faCheck : faCopy} aria-hidden="true" />
                  {copied === "adapter" ? "Adapter copied" : "Copy adapter address"}
                </button>
              </div>
              <p className="hint">
                Need testnet USDC?{" "}
                <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">
                  Circle faucet
                </a>{" "}
                (20 USDC per request). Base Sepolia also needs test ETH for
                gas. Standard finality is free; Base attestation can take
                15 to 19 minutes, Solana under a minute.
              </p>
              <div className="field">
                <label htmlFor="cctp-domain">Burn chain</label>
                <select
                  id="cctp-domain"
                  value={domain}
                  onChange={(e) => setDomain(Number(e.target.value) as 5 | 6)}
                >
                  <option value={6}>Base Sepolia</option>
                  <option value={5}>Solana devnet</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="cctp-hash">Burn transaction hash</label>
                <input
                  id="cctp-hash"
                  type="text"
                  value={burnHash}
                  onChange={(e) => setBurnHash(e.target.value)}
                  placeholder={domain === 6 ? "0x…" : "Solana signature"}
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <button
                type="button"
                className="btn btn-marigold"
                disabled={busy || !burnHash.trim()}
                onClick={relay}
                style={{ width: "100%" }}
              >
                {busy ? "Checking…" : "Relay my mint into this bill"}
              </button>
              {relayState && (
                <p className="hint" role="status" style={{ marginTop: 12 }}>
                  {relayState}
                </p>
              )}
            </>
          ) : (
            <p className="hint">
              Connect your wallet or paste your Stellar address to get the
              exact burn parameters for this bill.
            </p>
          )}
        </>
      )}
    </section>
  );
}

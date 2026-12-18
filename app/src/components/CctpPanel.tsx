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
  faArrowUpRightFromSquare,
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

/** Base Sepolia CCTP V2 contracts. The burn is two calls there:
 *  approve on the USDC token, then depositForBurnWithHook on
 *  TokenMessengerV2. Base USDC has 6 decimals (Stellar USDC has 7),
 *  so 1 USDC is 1000000 in both amount fields below. */
const BASE_SEPOLIA_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const BASE_SEPOLIA_TOKEN_MESSENGER_V2 =
  "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA";
const BASESCAN_WRITE = (address: string) =>
  `https://sepolia.basescan.org/address/${address}#writeContract`;

/** "1.5" USDC -> "1500000" (6-decimal units), or null if not a
 *  positive amount with at most 6 decimal places. */
function usdcToBaseUnits(value: string): string | null {
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(value.trim());
  if (!match) return null;
  const units =
    BigInt(match[1]) * 1_000_000n +
    BigInt((match[2] ?? "").padEnd(6, "0") || "0");
  return units > 0n ? units.toString() : null;
}

type BurnRow = { label: string; value: string; note?: string };

function BurnTable({
  rows,
  copied,
  onCopy,
}: {
  rows: BurnRow[];
  copied: string | null;
  onCopy: (label: string, text: string) => void;
}) {
  return (
    <div
      style={{
        border: "1.5px solid var(--line-strong)",
        borderRadius: "var(--radius-sm)",
        overflow: "hidden",
        marginBottom: 16,
      }}
    >
      {rows.map((row, i) => (
        <div
          key={row.label}
          style={{
            padding: "10px 12px",
            borderTop: i === 0 ? undefined : "1px solid var(--line-strong)",
            background: "var(--bg)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <code style={{ fontWeight: 700, fontSize: 14.5, overflowWrap: "anywhere" }}>
              {i + 1}. {row.label}
            </code>
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              style={{ flex: "none", minHeight: 40, padding: "6px 12px" }}
              aria-label={`Copy ${row.label}`}
              onClick={() => onCopy(row.label, row.value)}
            >
              <FontAwesomeIcon
                icon={copied === row.label ? faCheck : faCopy}
                aria-hidden="true"
              />
              {copied === row.label ? "Copied" : "Copy"}
            </button>
          </div>
          <code
            style={{
              display: "block",
              marginTop: 4,
              fontSize: 13.5,
              overflowWrap: "anywhere",
              wordBreak: "break-all",
            }}
          >
            {row.value}
          </code>
          {row.note && (
            <p className="hint" style={{ margin: "4px 0 0", fontSize: 13.5 }}>
              {row.note}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

export function CctpPanel({ pool }: { pool: Pool }) {
  const { signer } = useWallet();
  const [contributor, setContributor] = useState("");
  const [amount, setAmount] = useState("1");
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

  const amountUnits = usdcToBaseUnits(amount);
  const forwarderBytes32 = `0x${CCTP_FORWARDER_RAW_HEX}`;
  const approveRows: BurnRow[] = [
    {
      label: "spender",
      value: BASE_SEPOLIA_TOKEN_MESSENGER_V2,
      note: "TokenMessengerV2 on Base Sepolia. Approve lets it pull the USDC you burn.",
    },
    {
      label: "amount",
      value: amountUnits ?? "Enter a valid amount above",
      note: "6-decimal units: 1 USDC = 1000000. Same value in both calls.",
    },
  ];
  const burnRows: BurnRow[] = [
    {
      label: "amount (uint256)",
      value: amountUnits ?? "Enter a valid amount above",
      note: "6-decimal units: 1 USDC = 1000000. Not Stellar 7-decimal units, do not add a zero.",
    },
    {
      label: "destinationDomain (uint32)",
      value: "27",
      note: "27 is Stellar testnet.",
    },
    {
      label: "mintRecipient (bytes32)",
      value: forwarderBytes32,
      note: "The CCTP forwarder raw id. Wrong value strands the funds permanently.",
    },
    {
      label: "burnToken (address)",
      value: BASE_SEPOLIA_USDC,
      note: "USDC token on Base Sepolia, the same contract you approved on.",
    },
    {
      label: "destinationCaller (bytes32)",
      value: forwarderBytes32,
      note: "Same forwarder raw id as mintRecipient. Wrong value strands the funds permanently.",
    },
    {
      label: "maxFee (uint256)",
      value: "0",
      note: "Standard finality is free, so no fee is authorised.",
    },
    {
      label: "minFinalityThreshold (uint32)",
      value: "2000",
      note: "2000 is standard finality. Base attestation can take 15 to 19 minutes.",
    },
    {
      label: "hookData (bytes)",
      value: `0x${hookHex}`,
      note: `Names this bill, your credited address, and adapter ${CCTP_ADAPTER_ID}.`,
    },
  ];
  const copyAllText = [
    `Cuota CCTP burn, Base Sepolia, bill ${pool.id}`,
    ``,
    `Step 1: approve on USDC token ${BASE_SEPOLIA_USDC}`,
    `Write contract: ${BASESCAN_WRITE(BASE_SEPOLIA_USDC)}`,
    ...approveRows.map((r, i) => `${i + 1}. ${r.label} = ${r.value}`),
    ``,
    `Step 2: depositForBurnWithHook on TokenMessengerV2 ${BASE_SEPOLIA_TOKEN_MESSENGER_V2}`,
    `Write contract: ${BASESCAN_WRITE(BASE_SEPOLIA_TOKEN_MESSENGER_V2)}`,
    ...burnRows.map((r, i) => `${i + 1}. ${r.label} = ${r.value}`),
    ``,
    `Warning: mintRecipient and destinationCaller must both be the forwarder raw id above. Either one wrong strands the funds permanently.`,
  ].join("\n");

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
              <div className="field">
                <label htmlFor="cctp-amount">Amount to burn (USDC)</label>
                <input
                  id="cctp-amount"
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="1"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={amountUnits === null}
                />
                <p className="hint">
                  {amountUnits
                    ? `Base USDC has 6 decimals, so this is ${amountUnits} in both amount fields below.`
                    : "Enter a positive amount with at most 6 decimal places, for example 1 or 1.5."}
                </p>
              </div>
              <p className="hint" role="note">
                <FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true" />{" "}
                The table below is the complete Base Sepolia burn, in
                argument order. <code>mintRecipient</code> and{" "}
                <code>destinationCaller</code> must both be the forwarder
                raw id: either one wrong strands the funds permanently.
                Copy each value exactly, do not retype it.
              </p>
              <h3 style={{ fontSize: 17, margin: "18px 0 6px" }}>
                Step 1: approve on the USDC token
              </h3>
              <p className="hint" style={{ overflowWrap: "anywhere" }}>
                Contract <code>{BASE_SEPOLIA_USDC}</code>.{" "}
                <a
                  href={BASESCAN_WRITE(BASE_SEPOLIA_USDC)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open Basescan write contract{" "}
                  <FontAwesomeIcon icon={faArrowUpRightFromSquare} aria-hidden="true" />
                </a>
                , connect your Base Sepolia wallet, and call{" "}
                <code>approve</code> with:
              </p>
              <BurnTable rows={approveRows} copied={copied} onCopy={copy} />
              <h3 style={{ fontSize: 17, margin: "18px 0 6px" }}>
                Step 2: depositForBurnWithHook on TokenMessengerV2
              </h3>
              <p className="hint" style={{ overflowWrap: "anywhere" }}>
                Contract <code>{BASE_SEPOLIA_TOKEN_MESSENGER_V2}</code>.{" "}
                <a
                  href={BASESCAN_WRITE(BASE_SEPOLIA_TOKEN_MESSENGER_V2)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open Basescan write contract{" "}
                  <FontAwesomeIcon icon={faArrowUpRightFromSquare} aria-hidden="true" />
                </a>
                , wait for the approve to confirm, then call{" "}
                <code>depositForBurnWithHook</code> with these arguments
                in this order:
              </p>
              <BurnTable rows={burnRows} copied={copied} onCopy={copy} />
              <div className="share-actions" style={{ marginBottom: 16 }}>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={!amountUnits}
                  onClick={() => copy("all", copyAllText)}
                >
                  <FontAwesomeIcon icon={copied === "all" ? faCheck : faCopy} aria-hidden="true" />
                  {copied === "all" ? "All burn parameters copied" : "Copy all burn parameters"}
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => copy("adapter", CCTP_ADAPTER_ID)}>
                  <FontAwesomeIcon icon={copied === "adapter" ? faCheck : faCopy} aria-hidden="true" />
                  {copied === "adapter" ? "Adapter copied" : "Copy adapter address"}
                </button>
              </div>
              <p className="hint">
                Burning from Solana devnet instead? destinationDomain,
                mintRecipient, destinationCaller and hookData above are
                the same; only the source-chain call differs. Pick Solana
                devnet below when you relay.
              </p>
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

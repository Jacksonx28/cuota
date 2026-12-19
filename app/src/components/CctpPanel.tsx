"use client";

/**
 * Cross-chain contributions via Circle CCTP (testnet).
 *
 * Compact step accordion: 1 approve, 2 burn, 3 relay. The payer burns
 * USDC on Base Sepolia or Solana devnet with hook data naming this
 * pool; Circle attests; the adapter mints and credits the pool in one
 * Stellar transaction. Honest state: adapter and relayer are deployed
 * and unit-proven, but an end-to-end testnet burn has not landed yet,
 * testnet, small amounts only.
 */

import { useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowUpRightFromSquare,
  faBridgeCircleCheck,
  faCheck,
  faChevronDown,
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

/** Base Sepolia CCTP V2 contracts. Base USDC has 6 decimals (Stellar
 *  USDC has 7), so 1 USDC is 1000000 in both amount fields. */
const BASE_SEPOLIA_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const BASE_SEPOLIA_TOKEN_MESSENGER_V2 =
  "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA";
const BASESCAN_WRITE = (address: string) =>
  `https://sepolia.basescan.org/address/${address}#writeContract`;

/** "1.5" USDC -> "1500000" (6-decimal units), or null if invalid. */
function usdcToBaseUnits(value: string): string | null {
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(value.trim());
  if (!match) return null;
  const units =
    BigInt(match[1]) * 1_000_000n +
    BigInt((match[2] ?? "").padEnd(6, "0") || "0");
  return units > 0n ? units.toString() : null;
}

type BurnRow = { label: string; value: string; note?: string };

function BurnRows({
  rows,
  copied,
  onCopy,
}: {
  rows: BurnRow[];
  copied: string | null;
  onCopy: (label: string, text: string) => void;
}) {
  return (
    <div className="cctp-rows">
      {rows.map((row, i) => (
        <div className="cctp-row" key={row.label}>
          <div className="cctp-row-head">
            <code>
              {i + 1}. {row.label}
            </code>
            <button
              type="button"
              className="cctp-copy"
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
          <code className="cctp-value">{row.value}</code>
          {row.note && <p className="cctp-note">{row.note}</p>}
        </div>
      ))}
    </div>
  );
}

function Step({
  n,
  title,
  open,
  onToggle,
  children,
}: {
  n: number;
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="cctp-step">
      <button
        type="button"
        className="cctp-step-head"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="cctp-step-num" aria-hidden="true">
          {n}
        </span>
        <span>{title}</span>
        <FontAwesomeIcon
          icon={faChevronDown}
          aria-hidden="true"
          className={open ? "cctp-chev cctp-chev-open" : "cctp-chev"}
        />
      </button>
      {open && <div className="cctp-step-body">{children}</div>}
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
  const [openStep, setOpenStep] = useState<number>(1);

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
    { label: "spender", value: BASE_SEPOLIA_TOKEN_MESSENGER_V2, note: "TokenMessengerV2. Lets it pull the USDC you burn." },
    {
      label: "amount",
      value: amountUnits ?? "Enter a valid amount above",
      note: "6-decimal units: 1 USDC = 1000000. Same in both calls.",
    },
  ];
  const burnRows: BurnRow[] = [
    {
      label: "amount (uint256)",
      value: amountUnits ?? "Enter a valid amount above",
      note: "6-decimal units. Do not add a zero for Stellar's 7.",
    },
    { label: "destinationDomain (uint32)", value: "27", note: "Stellar testnet." },
    {
      label: "mintRecipient (bytes32)",
      value: forwarderBytes32,
      note: "Forwarder raw id. Wrong value strands funds permanently.",
    },
    { label: "burnToken (address)", value: BASE_SEPOLIA_USDC, note: "Base Sepolia USDC, same contract as approve." },
    {
      label: "destinationCaller (bytes32)",
      value: forwarderBytes32,
      note: "Same forwarder raw id. Wrong value strands funds permanently.",
    },
    { label: "maxFee (uint256)", value: "0", note: "Standard finality is free." },
    {
      label: "minFinalityThreshold (uint32)",
      value: "2000",
      note: "Standard finality. Base attestation: 15 to 19 minutes.",
    },
    {
      label: "hookData (bytes)",
      value: `0x${hookHex}`,
      note: `Names this bill, your address, adapter ${CCTP_ADAPTER_ID}.`,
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
    <section className="form-card cctp-card" aria-labelledby="cctp-heading">
      <h2 className="serif" id="cctp-heading">
        <FontAwesomeIcon icon={faBridgeCircleCheck} aria-hidden="true" /> Pay from
        another chain
      </h2>
      {!isCirclePool ? (
        <p className="muted cctp-intro">
          CCTP settles in Circle USDC; this bill uses the demo token.{" "}
          <Link href="/create">Start a Circle USDC bill</Link> to accept
          Base Sepolia and Solana devnet contributions.
        </p>
      ) : (
        <>
          <p className="cctp-warning" role="note">
            <FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true" />{" "}
            <strong>Testnet, small amounts only.</strong> Proven end to end: Base Sepolia burn, Circle attestation, pool credited. Copy values
            exactly, never retype: a wrong <code>mintRecipient</code> or{" "}
            <code>destinationCaller</code> strands funds permanently.
            Nobody holds the money; Circle mints and the adapter credits
            this bill, or refunds your fallback if it has closed.
          </p>
          <div className="cctp-inputs">
            <div className="field">
              <label htmlFor="cctp-contributor">Your Stellar address</label>
              <input
                id="cctp-contributor"
                type="text"
                value={contributor}
                onChange={(e) => setContributor(e.target.value)}
                placeholder={signer?.address ?? "G…"}
                autoComplete="off"
                spellCheck={false}
              />
              <p className="hint">Credited + refund fallback. Needs a Circle USDC trustline for refunds.</p>
            </div>
            <div className="field">
              <label htmlFor="cctp-amount">Amount (USDC)</label>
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
                  ? `= ${amountUnits} in both amount fields (6 decimals).`
                  : "Positive amount, max 6 decimals, e.g. 1.5."}
              </p>
            </div>
          </div>
          {whoValid ? (
            <>
              <div className="cctp-actions">
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={!amountUnits}
                  onClick={() => copy("all", copyAllText)}
                >
                  <FontAwesomeIcon icon={copied === "all" ? faCheck : faCopy} aria-hidden="true" />
                  {copied === "all" ? "All parameters copied" : "Copy all parameters"}
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => copy("adapter", CCTP_ADAPTER_ID)}>
                  <FontAwesomeIcon icon={copied === "adapter" ? faCheck : faCopy} aria-hidden="true" />
                  {copied === "adapter" ? "Adapter copied" : "Copy adapter"}
                </button>
              </div>
              <div className="cctp-steps">
                <Step
                  n={1}
                  title="Approve on the USDC token"
                  open={openStep === 1}
                  onToggle={() => setOpenStep(openStep === 1 ? 0 : 1)}
                >
                  <p className="cctp-note">
                    <a href={BASESCAN_WRITE(BASE_SEPOLIA_USDC)} target="_blank" rel="noreferrer">
                      Basescan write contract{" "}
                      <FontAwesomeIcon icon={faArrowUpRightFromSquare} aria-hidden="true" />
                    </a>{" "}
                    · <code>{BASE_SEPOLIA_USDC}</code> · call <code>approve</code>:
                  </p>
                  <BurnRows rows={approveRows} copied={copied} onCopy={copy} />
                </Step>
                <Step
                  n={2}
                  title="Burn: depositForBurnWithHook"
                  open={openStep === 2}
                  onToggle={() => setOpenStep(openStep === 2 ? 0 : 2)}
                >
                  <p className="cctp-note">
                    After approve confirms:{" "}
                    <a href={BASESCAN_WRITE(BASE_SEPOLIA_TOKEN_MESSENGER_V2)} target="_blank" rel="noreferrer">
                      TokenMessengerV2 write contract{" "}
                      <FontAwesomeIcon icon={faArrowUpRightFromSquare} aria-hidden="true" />
                    </a>
                    , arguments in this order. Solana devnet: same domain,
                    recipient, caller and hookData; only the source call differs.
                  </p>
                  <BurnRows rows={burnRows} copied={copied} onCopy={copy} />
                </Step>
                <Step
                  n={3}
                  title="Relay the mint into this bill"
                  open={openStep === 3}
                  onToggle={() => setOpenStep(openStep === 3 ? 0 : 3)}
                >
                  <div className="cctp-inputs">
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
                    <p className="hint" role="status" style={{ marginTop: 10 }}>
                      {relayState}
                    </p>
                  )}
                  <p className="cctp-note">
                    Need test USDC?{" "}
                    <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">
                      Circle faucet
                    </a>{" "}
                    (20 per request) + Base Sepolia test ETH for gas.
                  </p>
                </Step>
              </div>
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

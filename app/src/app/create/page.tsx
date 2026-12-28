"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCopy,
  faCheck,
  faPenToSquare,
  faHandHoldingHeart,
} from "@fortawesome/free-solid-svg-icons";
import Link from "next/link";
import {
  CIRCLE_USDC_SAC,
  CONTRACT_ID,
  KNOWN_CONTRACTS,
  Pool,
  TOKEN_ID,
  poolHref,
  generateClaimCode,
  isValidAmount,
  saveClaimCode,
} from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";
import { createPool, fundMatch } from "@/lib/tx";
import { Bill } from "@/components/Bill";
import { faLock } from "@fortawesome/free-solid-svg-icons";
import { WalletPicker } from "@/components/WalletPicker";
import { ShareBill } from "@/components/ShareBill";
import { TxStatus, TxState } from "@/components/TxStatus";

interface Errors {
  title?: string;
  beneficiary?: string;
  target?: string;
  deadline?: string;
  matchAmount?: string;
  matchThreshold?: string;
}

export default function CreatePage() {
  const [title, setTitle] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [claimCode, setClaimCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [useMatch, setUseMatch] = useState(false);
  const [tokenChoice, setTokenChoice] = useState<"demo" | "circle">("demo");
  const [matchAmount, setMatchAmount] = useState("");
  const [matchThreshold, setMatchThreshold] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [txState, setTxState] = useState<TxState>({ phase: "idle" });
  const [created, setCreated] = useState<Pool | null>(null);
  const { signer } = useWallet();
  const busy = txState.phase === "pending";

  useEffect(() => {
    setClaimCode(generateClaimCode());
  }, []);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(claimCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  function validate(): Errors {
    const e: Errors = {};
    if (title.trim().length < 4)
      e.title =
        "Give the bill a clear name, like “Rent for the Surulere flat”.";
    if (!/^G[A-Z2-7]{55}$/.test(beneficiary.trim()))
      e.beneficiary =
        "That does not look like a Stellar account address. It starts with G and is 56 characters long.";
    const t = Number(target);
    if (!isValidAmount(target))
      e.target = "Set a target above zero, in USDC, up to 7 decimal places.";
    if (!deadline || new Date(deadline).getTime() <= Date.now())
      e.deadline =
        "Pick a deadline in the future. Miss the target and contributors refund via the keeper; an unlocked match on a missed bill needs the organiser to cancel to release the match refund.";
    if (useMatch) {
      const ma = Number(matchAmount);
      const mt = Number(matchThreshold);
      if (!isValidAmount(matchAmount))
        e.matchAmount = "Set the matching amount in USDC, or untick matching.";
      if (!isValidAmount(matchThreshold) || (t > 0 && mt > t))
        e.matchThreshold =
          "The match should unlock at or below the target, so it can actually help.";
    }
    return e;
  }

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    setFormError(null);
    if (Object.keys(e).length > 0) {
      const first = Object.keys(e)[0];
      const ids: Record<string, string> = {
        matchAmount: "match-amount",
        matchThreshold: "match-threshold",
      };
      document.getElementById(ids[first] || first)?.focus();
      return;
    }
    if (!signer) {
      setFormError(
        "Connect Freighter or pick the demo wallet first. The organiser signs the bill into existence, then can never touch the money.",
      );
      return;
    }
    if (beneficiary.trim() === signer.address) {
      setErrors({
        beneficiary:
          "The beneficiary cannot be you. The organiser can never receive the pot; name the person or account the bill pays.",
      });
      return;
    }
    const deadlineSec = Math.floor(new Date(deadline).getTime() / 1000);
    setTxState({
      phase: "pending",
      label: "Writing the bill to the contract…",
    });
    const res = await createPool(signer, {
      title: title.trim(),
      beneficiary: beneficiary.trim(),
      target,
      deadline: deadlineSec,
      claimCode,
      tokenId: tokenChoice === "circle" ? CIRCLE_USDC_SAC : TOKEN_ID,
    });
    if (!res.ok || res.poolId === undefined) {
      setTxState({ phase: "done", label: "", result: res });
      return;
    }
    saveClaimCode(String(res.poolId), claimCode);
    const pool: Pool = {
      id: String(res.poolId),
      contractId: CONTRACT_ID,
      contractTag: KNOWN_CONTRACTS[0].tag,
      contractLabel: KNOWN_CONTRACTS[0].label,
      legacy: false,
      supportsCover: true,
      supportsCancelExit: true,
      supportsRotate: true,
      supportsExcessRefund: true,
      supportsCctp: true,
      title: title.trim(),
      organizer: signer.address,
      beneficiary: beneficiary.trim(),
      tokenId: tokenChoice === "circle" ? CIRCLE_USDC_SAC : TOKEN_ID,
      targetUsdc: Number(target),
      contributedUsdc: 0,
      raisedUsdc: 0,
      deadline: deadlineSec,
      status: "open",
      claimed: false,
      contributions: [],
      events: [],
    };
    if (useMatch) {
      setTxState({
        phase: "pending",
        label: "Bill created. Prefunding your matching pledge…",
      });
      const match = await fundMatch(
        signer,
        pool.id,
        matchAmount,
        matchThreshold,
        deadlineSec,
      );
      if (!match.ok) {
        setCreated(pool);
        setTxState({
          phase: "done",
          label: "",
          result: {
            ok: false,
            txHash: res.txHash,
            error: `The bill is live (pool ${pool.id}), but the matching pledge failed: ${match.error}`,
          },
        });
        return;
      }
      pool.matching = {
        amountUsdc: Number(matchAmount),
        thresholdUsdc: Number(matchThreshold),
        unlocked: false,
        refunded: false,
        matcher: signer.address,
        deadline: deadlineSec,
      };
      setCreated(pool);
      setTxState({
        phase: "done",
        label: "Bill created and matching pledge prefunded.",
        result: match,
      });
      return;
    }
    setCreated(pool);
    setTxState({
      phase: "done",
      label: "Bill created on testnet.",
      result: res,
    });
  }

  const fieldError = (id: string, msg?: string) =>
    msg ? (
      <p className="field-error" id={`${id}-error`} role="alert">
        {msg}
      </p>
    ) : null;

  return (
    <div className="wrap">
      <div className="page-head">
        <span className="eyebrow">ONE PURPOSE. EVERYONE TOGETHER.</span>
        <h1>Let’s make it happen.</h1>
        <p>
          Start a bill, name the beneficiary, and bring your people together.
          The destination is fixed from the moment you create it.
        </p>
      </div>

      <div className="workspace-grid">
        <div className="workspace-main">
          <form className="form-card" onSubmit={onSubmit} noValidate>
            {formError && (
              <div className="form-error" role="alert">
                {formError}
              </div>
            )}

            <h2 className="form-section-title">
              <span>01</span> The purpose & the person
            </h2>
            <div className="field">
              <label htmlFor="title">Bill title</label>
              <p className="hint" id="title-hint">
                What the money is for, in plain words. Contributors see this
                first.
              </p>
              <input
                id="title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, 80))}
                maxLength={80}
                placeholder="School fees for Ada, second term"
                aria-describedby={`title-hint${errors.title ? " title-error" : ""}`}
                aria-invalid={Boolean(errors.title)}
                required
              />
              {fieldError("title", errors.title)}
            </div>

            <div className="field">
              <label htmlFor="beneficiary">Beneficiary Stellar address</label>
              <p className="hint" id="beneficiary-hint">
                The only account this bill can ever pay. Check it twice, it is
                locked into the contract.
              </p>
              <input
                id="beneficiary"
                type="text"
                value={beneficiary}
                onChange={(e) => setBeneficiary(e.target.value)}
                placeholder="G…"
                autoComplete="off"
                spellCheck={false}
                aria-describedby={`beneficiary-hint${errors.beneficiary ? " beneficiary-error" : ""}`}
                aria-invalid={Boolean(errors.beneficiary)}
                required
              />
              {fieldError("beneficiary", errors.beneficiary)}
            </div>

            <h2 className="form-section-title">
              <span>02</span> The goal & the deadline
            </h2>
            <div className="field">
              <label htmlFor="target">Target (USDC)</label>
              <p className="hint" id="target-hint">
                All or nothing. Reach it by the deadline or contributors
                refund automatically via the keeper. One edge case: if a
                match unlocks but the bill still misses, the organiser
                cancels to release the match refund. The beneficiary claims
                exactly this target; if
                the group overfunds, the excess returns to contributors
                pro-rata.
              </p>
              <input
                id="target"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="600"
                aria-describedby={`target-hint${errors.target ? " target-error" : ""}`}
                aria-invalid={Boolean(errors.target)}
                required
              />
              {fieldError("target", errors.target)}
            </div>

            <div className="field">
              <label htmlFor="deadline">Deadline</label>
              <p className="hint" id="deadline-hint">
                After this moment, refunds can be triggered if the target is
                missed.
              </p>
              <input
                id="deadline"
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                aria-describedby={`deadline-hint${errors.deadline ? " deadline-error" : ""}`}
                aria-invalid={Boolean(errors.deadline)}
                required
              />
              {fieldError("deadline", errors.deadline)}
            </div>

            <h2 className="form-section-title">
              <span>03</span> The key to getting paid
            </h2>
            <div className="field">
              <label id="claim-code-label">
                Claim code for the beneficiary
              </label>
              <p className="hint">
                Generated for you. Give it to the beneficiary through a channel
                you trust. They will type it to claim, and claiming costs them
                zero XLM.
              </p>
              <div
                className="claim-code-box"
                aria-labelledby="claim-code-label"
              >
                <span className="code">{claimCode || "Generating…"}</span>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={copyCode}
                >
                  <FontAwesomeIcon
                    icon={copied ? faCheck : faCopy}
                    aria-hidden="true"
                  />
                  {copied ? "Copied" : "Copy code"}
                </button>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => setClaimCode(generateClaimCode())}
                >
                  New code
                </button>
              </div>
            </div>

                    <div className="field">
          <label htmlFor="token-choice">Bill currency</label>
          <p className="hint" id="token-hint">
            Demo USDC is funded free in one click, best for trying Cuota.
            Circle USDC (testnet) also accepts cross-chain contributions
            from Base Sepolia and Solana devnet via CCTP, but contributors
            need real testnet Circle USDC and the beneficiary needs a
            Circle USDC trustline to claim.
          </p>
          <select
            id="token-choice"
            value={tokenChoice}
            onChange={(e) => setTokenChoice(e.target.value as "demo" | "circle")}
            aria-describedby="token-hint"
          >
            <option value="demo">Demo USDC (free test funds)</option>
            <option value="circle">Circle USDC testnet (CCTP-ready)</option>
          </select>
        </div>

<div className="field">
              <div className="check-row">
                <input
                  id="use-match"
                  type="checkbox"
                  checked={useMatch}
                  onChange={(e) => setUseMatch(e.target.checked)}
                />
                <label htmlFor="use-match">
                  <FontAwesomeIcon
                    icon={faHandHoldingHeart}
                    aria-hidden="true"
                  />{" "}
                  Add a conditional matching pledge
                </label>
              </div>
              <p className="hint" style={{ marginTop: 8 }}>
                A matcher adds their amount only when the group reaches a
                threshold. Good for the friend who says “show me you are serious
                first”.
              </p>
            </div>

            {useMatch && (
              <>
                <div className="field">
                  <label htmlFor="match-amount">Matching amount (USDC)</label>
                  <input
                    id="match-amount"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={matchAmount}
                    onChange={(e) => setMatchAmount(e.target.value)}
                    placeholder="150"
                    aria-describedby={
                      errors.matchAmount ? "match-amount-error" : undefined
                    }
                    aria-invalid={Boolean(errors.matchAmount)}
                  />
                  {fieldError("match-amount", errors.matchAmount)}
                </div>
                <div className="field">
                  <label htmlFor="match-threshold">
                    Unlocks when collected reaches (USDC)
                  </label>
                  <input
                    id="match-threshold"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={matchThreshold}
                    onChange={(e) => setMatchThreshold(e.target.value)}
                    placeholder="400"
                    aria-describedby={
                      errors.matchThreshold
                        ? "match-threshold-error"
                        : undefined
                    }
                    aria-invalid={Boolean(errors.matchThreshold)}
                  />
                  {fieldError("match-threshold", errors.matchThreshold)}
                </div>
              </>
            )}

            <WalletPicker />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || Boolean(created)}
              style={{ width: "100%" }}
            >
              <FontAwesomeIcon icon={faPenToSquare} aria-hidden="true" />
              {created
                ? "Bill created"
                : busy
                  ? "Writing the bill…"
                  : "Create this bill on testnet"}
            </button>
            <p className="muted" style={{ marginTop: 14, fontSize: 14.5 }}>
              You sign once to create the bill. Creating it never gives you
              custody of the money that follows. Share the pool link with
              family, friends, or any group; anyone with it can pay a share.
            </p>
            <TxStatus state={txState} />
          </form>
          {created && (
            <>
              <div className="form-card" style={{ marginTop: 24 }}>
                <h2 className="serif" style={{ fontSize: 26, marginBottom: 8 }}>
                  Your bill is live
                </h2>
                <p style={{ marginTop: 0 }}>
                  Pool {created.id}. Send the pool link to everyone chipping in,
                  and the claim link to the beneficiary privately.
                </p>
                <Link href={poolHref(created)} className="btn btn-primary">
                  Open the bill
                </Link>
              </div>
              <ShareBill pool={created} claimCode={claimCode} />
            </>
          )}
        </div>
        <aside className="workspace-aside" aria-label="Bill preview">
          <div className="preview-card">
            <div className="eyebrow">
              <span>YOUR BILL, TAKING SHAPE</span>
              <span>PREVIEW</span>
            </div>
            <Bill
              showStamp={false}
              pool={{
                id: "preview",
                contractId: CONTRACT_ID,
                contractTag: KNOWN_CONTRACTS[0].tag,
                contractLabel: KNOWN_CONTRACTS[0].label,
                legacy: false,
                supportsCover: true,
                supportsCancelExit: true,
                supportsRotate: true,
                supportsExcessRefund: true,
                supportsCctp: true,
                title: title || "Something worth coming together for.",
                beneficiary: beneficiary || "G…",
                beneficiaryLabel: beneficiary
                  ? undefined
                  : "Your chosen beneficiary",
                organizer: "",
                tokenId: tokenChoice === "circle" ? CIRCLE_USDC_SAC : TOKEN_ID,
                targetUsdc: Number(target) > 0 ? Number(target) : 600,
                raisedUsdc: 0,
                contributedUsdc: 0,
                deadline: deadline
                  ? Math.floor(new Date(deadline).getTime() / 1000)
                  : 0,
                status: "open",
                claimed: false,
                contributions: [],
                events: [],
              }}
            />
            <p className="preview-foot">
              <FontAwesomeIcon icon={faLock} />
              This is a preview. Your bill goes on chain only after you create
              it and sign.
            </p>
          </div>
          <div className="aside-note">
            <h3>A little clarity goes a long way.</h3>
            <ul>
              <li>Use a name everyone recognises.</li>
              <li>Check the beneficiary address carefully.</li>
              <li>Share the claim code privately.</li>
              <li>Keep the goal achievable.</li>
            </ul>
            <p>Testnet only. These tokens have no cash value.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}

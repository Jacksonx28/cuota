"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCopy,
  faCheck,
  faPenToSquare,
  faHandHoldingHeart,
} from "@fortawesome/free-solid-svg-icons";
import { generateClaimCode, writeNotReady } from "@/lib/cuota";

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
  const [matchAmount, setMatchAmount] = useState("");
  const [matchThreshold, setMatchThreshold] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      e.title = "Give the bill a clear name, like “Rent for the Surulere flat”.";
    if (!/^G[A-Z2-7]{55}$/.test(beneficiary.trim()))
      e.beneficiary =
        "That does not look like a Stellar account address. It starts with G and is 56 characters long.";
    const t = Number(target);
    if (!target || Number.isNaN(t) || t <= 0)
      e.target = "Set a target above zero, in USDC.";
    if (!deadline || new Date(deadline).getTime() <= Date.now())
      e.deadline = "Pick a deadline in the future. Miss it and everyone is refunded.";
    if (useMatch) {
      const ma = Number(matchAmount);
      const mt = Number(matchThreshold);
      if (!matchAmount || Number.isNaN(ma) || ma <= 0)
        e.matchAmount = "Set the matching amount in USDC, or untick matching.";
      if (!matchThreshold || Number.isNaN(mt) || mt <= 0 || (t > 0 && mt > t))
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
    if (Object.keys(e).length > 0) return;
    setBusy(true);
    // TODO(binding): call create_pool on the contract with the claim code
    // hash once the deployed interface is confirmed. Until then this
    // reports the honest state instead of pretending a bill exists.
    const res = await writeNotReady("creating this bill");
    setBusy(false);
    if (!res.ok) setFormError(res.error ?? "Something went wrong.");
  }

  const fieldError = (id: string, msg?: string) =>
    msg ? (
      <p className="field-error" id={`${id}-error`} role="alert">
        {msg}
      </p>
    ) : null;

  return (
    <div className="narrow">
      <div className="page-head">
        <h1>Start a bill</h1>
        <p>
          Name the bill, name who gets paid, set the target. Once created,
          the beneficiary cannot be changed, including by you. That is the
          point.
        </p>
      </div>

      <form className="form-card" onSubmit={onSubmit} noValidate>
        {formError && (
          <div className="form-error" role="alert">
            {formError}
          </div>
        )}

        <div className="field">
          <label htmlFor="title">Bill title</label>
          <p className="hint" id="title-hint">
            What the money is for, in plain words. Contributors see this first.
          </p>
          <input
            id="title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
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

        <div className="field">
          <label htmlFor="target">Target (USDC)</label>
          <p className="hint" id="target-hint">
            All or nothing. Reach it by the deadline or everyone is refunded.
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
            After this moment an unmet target triggers automatic refunds.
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

        <div className="field">
          <label id="claim-code-label">Claim code for the beneficiary</label>
          <p className="hint">
            Generated for you. Give it to the beneficiary through a channel
            you trust. They will type it to claim, and claiming costs them
            zero XLM.
          </p>
          <div className="claim-code-box" aria-labelledby="claim-code-label">
            <span className="code">{claimCode || "Generating…"}</span>
            <button type="button" className="btn btn-quiet btn-sm" onClick={copyCode}>
              <FontAwesomeIcon icon={copied ? faCheck : faCopy} aria-hidden="true" />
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
          <div className="check-row">
            <input
              id="use-match"
              type="checkbox"
              checked={useMatch}
              onChange={(e) => setUseMatch(e.target.checked)}
            />
            <label htmlFor="use-match">
              <FontAwesomeIcon icon={faHandHoldingHeart} aria-hidden="true" /> Add a
              conditional matching pledge
            </label>
          </div>
          <p className="hint" style={{ marginTop: 8 }}>
            A matcher adds their amount only when the group reaches a
            threshold. Good for the uncle who says “show me you are serious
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
                aria-describedby={errors.matchAmount ? "match-amount-error" : undefined}
                aria-invalid={Boolean(errors.matchAmount)}
              />
              {fieldError("match-amount", errors.matchAmount)}
            </div>
            <div className="field">
              <label htmlFor="match-threshold">Unlocks when collected reaches (USDC)</label>
              <input
                id="match-threshold"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={matchThreshold}
                onChange={(e) => setMatchThreshold(e.target.value)}
                placeholder="400"
                aria-describedby={errors.matchThreshold ? "match-threshold-error" : undefined}
                aria-invalid={Boolean(errors.matchThreshold)}
              />
              {fieldError("match-threshold", errors.matchThreshold)}
            </div>
          </>
        )}

        <button type="submit" className="btn btn-primary" disabled={busy} style={{ width: "100%" }}>
          <FontAwesomeIcon icon={faPenToSquare} aria-hidden="true" />
          {busy ? "Writing the bill…" : "Create this bill on testnet"}
        </button>
        <p className="muted" style={{ marginTop: 14, fontSize: 14.5 }}>
          You will sign with Freighter. Creating a bill never gives you
          custody of the money that follows.
        </p>
      </form>
    </div>
  );
}

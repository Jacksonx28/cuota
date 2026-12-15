"use client";

import { use, useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faKey, faCoins, faShieldHalved } from "@fortawesome/free-solid-svg-icons";
import { writeNotReady } from "@/lib/cuota";

export default function ClaimPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const isDemo = id === "demo";
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    setError(null);
    if (code.replace(/[^A-Z0-9]/gi, "").length < 8) {
      setFieldErr("Type the full claim code the organiser gave you. It looks like ABCD-EFGH-JKLM.");
      return;
    }
    setFieldErr(null);
    setBusy(true);
    // TODO(binding): claim(pool_id, code) submitted through the sponsor
    // service as a fee-bump transaction, so the beneficiary signs with
    // zero XLM. Sponsor endpoint is not wired yet.
    const res = await writeNotReady("this claim");
    setBusy(false);
    if (!res.ok) setError(res.error ?? "Something went wrong.");
  }

  return (
    <div className="narrow">
      <div className="page-head">
        <h1>Claim this bill</h1>
        <p>
          You are the named beneficiary. Type the claim code the organiser
          gave you and the collected USDC is released to your Stellar
          account, the one written into the contract when the bill was made.
        </p>
        {isDemo && (
          <p>
            <span className="demo-badge">Demo bill, sample data</span>
          </p>
        )}
      </div>

      <form className="form-card" onSubmit={onSubmit} noValidate>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="field">
          <label htmlFor="claim-code">Claim code</label>
          <p className="hint" id="claim-code-hint">
            From the organiser, not from this website. Cuota never displays
            it after creation.
          </p>
          <input
            id="claim-code"
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ABCD-EFGH-JKLM"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-describedby={`claim-code-hint${fieldErr ? " claim-code-error" : ""}`}
            aria-invalid={Boolean(fieldErr)}
            required
          />
          {fieldErr && (
            <p className="field-error" id="claim-code-error" role="alert">
              {fieldErr}
            </p>
          )}
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy} style={{ width: "100%" }}>
          <FontAwesomeIcon icon={faKey} aria-hidden="true" />
          {busy ? "Releasing…" : "Claim the collected USDC"}
        </button>
      </form>

      <div className="steps" style={{ gridTemplateColumns: "1fr", gap: 18, marginTop: 32 }}>
        <div className="note-card">
          <h3>
            <FontAwesomeIcon icon={faCoins} aria-hidden="true" /> Zero XLM needed
          </h3>
          <p>
            Normally a Stellar account needs a small XLM balance before it
            can receive anything. Cuota sponsors that setup and the claim
            fee, so you can claim with an empty account. You should never
            have to buy crypto to receive money your family raised.
          </p>
        </div>
        <div className="note-card">
          <h3>
            <FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /> The code alone is not enough
          </h3>
          <p>
            The contract only releases to the beneficiary address fixed at
            creation. A leaked code cannot redirect the money to someone
            else. It can only trigger payment to you.
          </p>
        </div>
      </div>

      <p style={{ marginTop: 28 }}>
        <Link href={`/pool/${id}`}>Back to the bill</Link>
      </p>
    </div>
  );
}

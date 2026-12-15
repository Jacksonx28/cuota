"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faKey, faCoins, faShieldHalved, faPlug } from "@fortawesome/free-solid-svg-icons";
import { Pool, fetchPool, fmtUsdc, shortAddress } from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";
import { claimViaSponsor, onboardViaSponsor } from "@/lib/tx";
import { WalletPicker } from "@/components/WalletPicker";
import { TxStatus, TxState } from "@/components/TxStatus";

export default function ClaimPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const isDemo = id === "demo";
  const { signer, importDemoKey } = useWallet();
  const router = useRouter();
  const [pool, setPool] = useState<Pool | null>(null);
  const [poolError, setPoolError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [demoKey, setDemoKey] = useState("");
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [txState, setTxState] = useState<TxState>({ phase: "idle" });
  const busy = txState.phase === "pending";

  useEffect(() => {
    const frag = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const fromLink = frag.get("code");
    if (fromLink) setCode(fromLink.toUpperCase());
  }, []);

  useEffect(() => {
    if (isDemo) return;
    fetchPool(id).then((res) => {
      if (res.ok) setPool(res.pool);
      else setPoolError(res.detail);
    });
  }, [id, isDemo]);

  const isBeneficiary = Boolean(pool && signer && signer.address === pool.beneficiary);

  function checkCode(): boolean {
    if (code.replace(/[^A-Z0-9]/gi, "").length < 8) {
      setFieldErr("Type the full claim code the organiser gave you. It looks like ABCD-EFGH-JKLM.");
      return false;
    }
    setFieldErr(null);
    return true;
  }

  async function onOnboard() {
    if (!signer || !checkCode()) return;
    setTxState({
      phase: "pending",
      label: "Sponsoring your account setup at zero XLM…",
    });
    const status = await fetch("/api/sponsor/onboard")
      .then((r) => r.json().catch(() => ({})))
      .catch(() => ({}));
    const issuer = (status as { assetIssuer?: string }).assetIssuer;
    if (!issuer) {
      setTxState({
        phase: "done",
        label: "",
        result: { ok: false, error: "The sponsor service is not configured." },
      });
      return;
    }
    const result = await onboardViaSponsor(signer, id, code.trim(), issuer);
    setTxState({
      phase: "done",
      label: "Your account is set up with zero XLM. Now claim.",
      result,
    });
  }

  async function onClaim(ev: React.FormEvent) {
    ev.preventDefault();
    if (!signer || !checkCode()) return;
    setTxState({
      phase: "pending",
      label: "Releasing the collected USDC to the beneficiary…",
    });
    const result = await claimViaSponsor(signer, id, code.trim());
    setTxState({
      phase: "done",
      label: pool
        ? `Claimed. ${fmtUsdc(pool.raisedUsdc)} USDC went to the beneficiary, fee sponsored.`
        : "Claimed. The fee was sponsored.",
      result,
    });
    if (result.ok) router.refresh();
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
        {pool && (
          <p className="muted">
            {pool.title}: {fmtUsdc(pool.raisedUsdc)} of{" "}
            {fmtUsdc(pool.targetUsdc)} USDC collected, payable to{" "}
            <span className="mono">{shortAddress(pool.beneficiary)}</span>.
            {pool.claimed && " This bill has already been claimed."}
          </p>
        )}
        {poolError && (
          <p className="field-error" role="alert">
            {poolError}
          </p>
        )}
      </div>

      <form className="form-card" onSubmit={onClaim} noValidate>
        <WalletPicker />
        {pool && signer && !isBeneficiary && (
          <div className="form-error" role="alert">
            The connected account{" "}
            <span className="mono">{shortAddress(signer.address)}</span> is
            not this bill&apos;s beneficiary{" "}
            <span className="mono">{shortAddress(pool.beneficiary)}</span>.
            Only the named beneficiary can claim, not the organiser and not
            anyone else. Connect that account to continue.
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
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-quiet"
            disabled={busy || isDemo || !signer}
            onClick={onOnboard}
          >
            <FontAwesomeIcon icon={faPlug} aria-hidden="true" />
            Set up my account, zero XLM
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || isDemo || !signer}
            style={{ flex: 1 }}
          >
            <FontAwesomeIcon icon={faKey} aria-hidden="true" />
            {busy ? "Working…" : "Claim the collected USDC"}
          </button>
        </div>
        {isDemo && (
          <p className="muted" style={{ marginTop: 14 }}>
            Demo bill: claiming is disabled here. On a live bill the
            beneficiary claims with zero XLM, fee sponsored.
          </p>
        )}
        <TxStatus state={txState} />
      </form>

      <div className="form-card" style={{ marginTop: 24 }}>
        <h2 className="serif" style={{ fontSize: 22, marginBottom: 8 }}>
          Beneficiary demo key
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Testing on testnet? If the beneficiary account was made as a
          demo wallet elsewhere, paste its testnet secret key here to sign
          as the beneficiary. Testnet only, never a real key.
        </p>
        <div className="field">
          <label htmlFor="demo-key">Testnet demo secret key</label>
          <input
            id="demo-key"
            type="password"
            value={demoKey}
            onChange={(e) => setDemoKey(e.target.value)}
            placeholder="S…"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          disabled={!demoKey.trim()}
          onClick={async () => {
            const ok = await importDemoKey(demoKey);
            if (ok) setDemoKey("");
          }}
        >
          Use this demo key
        </button>
      </div>

      <div className="steps" style={{ gridTemplateColumns: "1fr", gap: 18, marginTop: 32 }}>
        <div className="note-card">
          <h3>
            <FontAwesomeIcon icon={faCoins} aria-hidden="true" /> Zero XLM needed
          </h3>
          <p>
            Normally a Stellar account needs a small XLM balance before it
            can receive anything. Cuota sponsors that setup and the claim
            fee, so you can claim with an empty account. You should never
            have to buy crypto to receive money your group raised.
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

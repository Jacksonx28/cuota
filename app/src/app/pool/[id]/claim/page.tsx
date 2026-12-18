"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { BillNavigation } from "@/components/BillNavigation";
import { useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faKey,
  faCoins,
  faShieldHalved,
  faPlug,
} from "@fortawesome/free-solid-svg-icons";
import { EXPLORER_TX, Pool, fetchPool, fetchPoolEvents, fmtUsdc, poolHref, poolPhase, shortAddress } from "@/lib/cuota";
import { useWallet } from "@/lib/wallet";
import {
  BeneficiarySetup,
  WriteResult,
  checkBeneficiarySetup,
  claimViaSponsor,
  onboardViaSponsor,
} from "@/lib/tx";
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
  const [setup, setSetup] = useState<BeneficiarySetup | null>(null);
  const [claimTx, setClaimTx] = useState<string | null>(null);
  const [txState, setTxState] = useState<TxState>({ phase: "idle" });
  const busy = txState.phase === "pending";

  useEffect(() => {
    const frag = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const fromLink = frag.get("code");
    if (fromLink) setCode(fromLink.toUpperCase());
  }, []);

  useEffect(() => {
    if (isDemo) return;
    const tag = new URLSearchParams(window.location.search).get("c");
    fetchPool(id, tag).then((res) => {
      if (res.ok) setPool(res.pool);
      else setPoolError(res.detail);
    });
  }, [id, isDemo]);

  const phase = pool ? poolPhase(pool) : null;
  const claimClosed =
    phase === "claimed" || phase === "cancelled" || phase === "missed" || phase === "open";

  useEffect(() => {
    if (!pool || phase !== "claimed") return;
    let live = true;
    fetchPoolEvents(Number(pool.id), pool.createdAt, pool.contractId)
      .then((events) => {
        const claim = events.find((e) => e.kind === "claim");
        if (live && claim) setClaimTx(claim.txHash);
      })
      .catch(() => {});
    return () => { live = false; };
  }, [pool, phase]);

  const isBeneficiary = Boolean(
    pool && signer && signer.address === pool.beneficiary,
  );

  // Is the beneficiary account able to receive test USDC yet? An account
  // that already exists without the trustline needs the sponsored setup
  // below before the claim can land.
  useEffect(() => {
    if (isDemo || !pool || !signer || signer.address !== pool.beneficiary) {
      setSetup(null);
      return;
    }
    let live = true;
    checkBeneficiarySetup(pool.beneficiary, pool.tokenId).then((res) => {
      if (live) setSetup(res?.setup ?? null);
    });
    return () => {
      live = false;
    };
  }, [isDemo, pool, signer]);

  function checkCode(): boolean {
    if (code.replace(/[^A-Z0-9]/gi, "").length < 8) {
      setFieldErr(
        "Type the full claim code the organiser gave you. It looks like ABCD-EFGH-JKLM.",
      );
      return false;
    }
    setFieldErr(null);
    return true;
  }

  async function runSetup(): Promise<WriteResult | null> {
    if (!signer) return null;
    setTxState({
      phase: "pending",
      label:
        setup === "needs-trustline"
          ? "Adding the test USDC trustline, reserve sponsored. Sign once in your wallet…"
          : "Sponsoring your account setup at zero XLM. Sign once in your wallet…",
    });
    const checked = await checkBeneficiarySetup(signer.address, pool?.tokenId);
    if (!checked) {
      setTxState({
        phase: "done",
        label: "",
        result: { ok: false, error: "The sponsor service is not configured." },
      });
      return null;
    }
    if (checked.setup === "ready") {
      setSetup("ready");
      return { ok: true, alreadyOnboarded: true };
    }
    const result = await onboardViaSponsor(
      signer,
      id,
      code.trim(),
      checked.assetIssuer,
      pool?.contractId,
    );
    if (!result.ok) {
      setTxState({ phase: "done", label: "", result });
      return null;
    }
    setSetup("ready");
    return result;
  }

  async function onOnboard() {
    if (!signer || !checkCode()) return;
    const result = await runSetup();
    if (result) {
      setTxState({
        phase: "done",
        label: result.alreadyOnboarded
          ? "Your account can already receive test USDC. Now claim."
          : "Your account can receive test USDC now, at zero XLM cost to you. Now claim.",
        result,
      });
    }
  }

  async function onClaim(ev: React.FormEvent) {
    ev.preventDefault();
    if (!signer || !checkCode()) return;
    // One tap: if the account cannot receive test USDC yet, run the
    // sponsored setup first, then claim. That is two wallet signatures,
    // one for the trustline and one for the claim itself.
    let effectiveSetup = setup;
    if (effectiveSetup !== "ready" && isBeneficiary) {
      const checked = await checkBeneficiarySetup(signer.address, pool?.tokenId);
      if (checked) {
        effectiveSetup = checked.setup;
        setSetup(checked.setup);
      }
    }
    if (
      effectiveSetup === "needs-trustline" ||
      effectiveSetup === "missing-account"
    ) {
      const setupResult = await runSetup();
      if (!setupResult) return;
    }
    setTxState({
      phase: "pending",
      label: "Releasing the collected USDC to the beneficiary…",
    });
    const result = await claimViaSponsor(signer, id, code.trim(), pool?.contractId);
    setTxState({
      phase: "done",
      label: pool
        ? pool.supportsExcessRefund
          ? `Claimed. ${fmtUsdc(pool.targetUsdc)} USDC, the target amount, went to the beneficiary, fee sponsored.${pool.raisedUsdc > pool.targetUsdc ? " The excess returns to contributors pro-rata from the bill page." : ""}`
          : `Claimed. ${fmtUsdc(pool.raisedUsdc)} USDC, the full amount collected under this bill's original terms, went to the beneficiary, fee sponsored.`
        : "Claimed. The fee was sponsored.",
      result,
    });
    if (result.ok) router.refresh();
  }

  return (
    <div className="wrap">
      <BillNavigation id={id} current="claim" contractTag={pool?.contractTag} />
      <div className="page-head">
        <span className="eyebrow">
          THE GROUP DID THEIR PART. NOW IT’S YOURS.
        </span>
        <h1>Good things, received.</h1>
        <p>
          You are the named beneficiary. Type the claim code the organiser gave
          you and the collected USDC is released to your Stellar account, the
          one written into the contract when the bill was made.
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
            {pool.claimed && " This bill has already been claimed, the code is single-use."}{pool.cancelled && " This bill was cancelled."}{!pool.claimed && !pool.cancelled && pool.raisedUsdc < pool.targetUsdc && " The target is not reached yet, so there is nothing to claim."}
          </p>
        )}
        {poolError && (
          <p className="field-error" role="alert">
            {poolError}
          </p>
        )}
      </div>

      <div className="claim-layout">
        <div>
          {pool && claimClosed ? (
            <section className="form-card" aria-label="Claim status">
              <h2 className="serif" style={{ fontSize: 26, marginTop: 0 }}>
                {phase === "claimed"
                  ? "Paid. This bill is settled."
                  : phase === "cancelled"
                    ? "Cancelled. Nothing to claim."
                    : phase === "missed"
                      ? "Target missed. Nothing to claim."
                      : "Not claimable yet."}
              </h2>
              <p className="muted">
                {phase === "claimed"
                  ? `${pool.supportsExcessRefund ? fmtUsdc(pool.targetUsdc) : fmtUsdc(pool.raisedUsdc)} USDC went to the named beneficiary ${shortAddress(pool.beneficiary)}, fee sponsored. The claim code was single-use and is now spent.`
                  : phase === "cancelled"
                    ? "The organiser cancelled this bill before the target. Every contribution refunds to its sender from the bill page."
                    : phase === "missed"
                      ? "The deadline passed below target, so the beneficiary claim never opened. Every contribution refunds to its sender from the bill page."
                      : `${fmtUsdc(pool.raisedUsdc)} of ${fmtUsdc(pool.targetUsdc)} USDC collected. The claim opens when the target is reached.`}
              </p>
              {phase === "claimed" && claimTx && (
                <p>
                  Claim transaction:{" "}
                  <a href={`${EXPLORER_TX}/${claimTx}`} target="_blank" rel="noreferrer" className="mono">
                    {claimTx.slice(0, 10)}…
                  </a>
                </p>
              )}
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 16 }}>
                <Link className="btn btn-primary" href={poolHref(pool, "/receipt")}>
                  View receipt
                </Link>
                <Link className="btn btn-quiet" href={poolHref(pool)}>
                  Back to the bill
                </Link>
              </div>
            </section>
          ) : (
          <form className="form-card" onSubmit={onClaim} noValidate>
            <><p className="hint" style={{ marginTop: 0 }}>Claiming is the one flow that must be signed by a specific account: the named beneficiary. Your one site-wide connection is used here too, it just has to be that account.</p><WalletPicker role="Claiming" /></>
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
                From the organiser, not from this website. Dashes optional, we
                will tidy it up.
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
            {isBeneficiary && setup === "needs-trustline" && (
              <div className="form-ok" role="status">
                Your account exists, but it cannot receive test USDC yet. One
                tap below adds the trustline with the reserve sponsored by
                Cuota, so it costs you no XLM. Only you can sign for your own
                account, so your wallet will ask you to sign the setup, then the
                claim.
              </div>
            )}
            {isBeneficiary && setup === "missing-account" && (
              <div className="form-ok" role="status">
                This beneficiary account does not exist on Stellar yet. One tap
                below creates it at zero XLM with the test USDC trustline
                sponsored by Cuota, then claims. Your wallet will ask you to
                sign the setup, then the claim.
              </div>
            )}
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {setup !== "ready" && (
                <button
                  type="button"
                  className="btn btn-quiet"
                  disabled={busy || isDemo || !signer || pool?.claimed || pool?.cancelled}
                  onClick={onOnboard}
                >
                  <FontAwesomeIcon icon={faPlug} aria-hidden="true" />
                  {setup === "needs-trustline"
                    ? "Add USDC trustline, sponsored"
                    : "Set up my account, zero XLM"}
                </button>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || isDemo || !signer || pool?.claimed || pool?.cancelled || (pool ? pool.raisedUsdc < pool.targetUsdc : false)}
                style={{ flex: 1 }}
              >
                <FontAwesomeIcon icon={faKey} aria-hidden="true" />
                {busy
                  ? "Working…"
                  : setup === "needs-trustline" || setup === "missing-account"
                    ? "Set up and claim the USDC"
                    : "Claim the collected USDC"}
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
          )}

          <details className="advanced-demo">
            <summary>Testing with a beneficiary demo wallet?</summary>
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
          </details>

          <div
            className="steps"
            style={{ gridTemplateColumns: "1fr", gap: 18, marginTop: 32 }}
          >
            <div className="note-card">
              <h3>
                <FontAwesomeIcon icon={faCoins} aria-hidden="true" /> Zero XLM
                needed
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
                <FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /> The
                code alone is not enough
              </h3>
              <p>
                The contract only releases to the beneficiary address fixed at
                creation. A leaked code cannot redirect the money to someone
                else. It can only trigger payment to you.
              </p>
            </div>
          </div>

          <p style={{ marginTop: 28 }}>
            <Link href={pool ? poolHref(pool) : `/pool/${id}`}>Back to the bill</Link>
          </p>
        </div>
        <aside className="claim-side">
          <span className="eyebrow">A SIMPLER WAY TO RECEIVE</span>
          <h2>
            The full amount.
            <br />
            Without the extra steps.
          </h2>
          <p>
            We sponsor the account setup and claim fee, so you can receive with
            an empty XLM balance.
          </p>
          <div className="claim-zero">
            0<span>XLM needed to claim</span>
          </div>
          <hr />
          <ol>
            <li>Connect the beneficiary wallet.</li>
            <li>Enter your private claim code.</li>
            <li>Sign to receive the collected USDC.</li>
          </ol>
        </aside>
      </div>
    </div>
  );
}

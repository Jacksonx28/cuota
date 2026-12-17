"use client";

/**
 * Animated pool lifecycle, in one glance: shares and a match flow into
 * the contract, the organiser never touches the pot, and the ending
 * branches to beneficiary claim or refunds to the original wallets.
 * Autoplays while on screen, pauses for anyone who takes over, and
 * holds still for prefers-reduced-motion. Illustrative amounts only.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faFileInvoice,
  faUsers,
  faLock,
  faHospital,
  faRotateLeft,
  faHandHoldingHeart,
  faCheck,
  faPlay,
  faPause,
} from "@fortawesome/free-solid-svg-icons";

const CAPTIONS = [
  [
    "Give the money a purpose.",
    "Target, deadline and beneficiary are fixed in the contract before anyone pays. The destination cannot be edited later, not even by the organiser.",
  ],
  [
    "Every share takes the same route.",
    "Contributions land in the contract, never in a person's account. A prefunded match unlocks only when everyone else reaches its threshold.",
  ],
  [
    "The rules hold the collection.",
    "The organiser never holds the money and has no withdraw or redirect button. Only the named beneficiary can claim, with their code and their own signature.",
  ],
  [
    "A clear ending, either way.",
    "Target reached: the beneficiary claims, at zero XLM if they need setup. Deadline missed: anyone can trigger refunds back to the exact wallets that paid.",
  ],
] as const;

const STEP_NAMES = ["The bill", "The people", "The contract", "The outcome"];

export function HowFlow() {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [routes, setRoutes] = useState<{ id: string; d: string; active: boolean }[]>([]);
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });
  const [step, setStep] = useState(0);
  const [refund, setRefund] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [inView, setInView] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    const el = root.current;
    if (!el) return () => mq.removeEventListener("change", onChange);
    const io = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => {
      mq.removeEventListener("change", onChange);
      io.disconnect();
    };
  }, []);

  // Autoplay only while visible and motion is welcome. Taking over
  // (step buttons, outcome toggle) pauses it; play resumes the loop.
  useEffect(() => {
    if (reduced) {
      setPlaying(false);
      setStep(3);
      return;
    }
    if (inView) setPlaying(true);
  }, [inView, reduced]);

  useEffect(() => {
    if (!playing || !inView || reduced) return;
    const t = setInterval(() => {
      setStep((s) => {
        if (s === 3) {
          setRefund((r) => !r);
          return 0;
        }
        return s + 1;
      });
    }, 2400);
    return () => clearInterval(t);
  }, [playing, inView, reduced]);


  // Routed connectors: measure each card and draw elbow paths that
  // enter card edges, following the flow order. Recomputed on resize.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const rect = (id: string) => {
        const n = el.querySelector<HTMLElement>(`[data-flow="${id}"]`);
        if (!n) return null;
        const r = n.getBoundingClientRect();
        return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
      };
      const edges: [string, string, string, boolean][] = [
        ["bill-people", "bill", "people", step >= 1],
        ["people-match", "people", "match", step >= 1],
        ["people-contract", "people", "contract", step >= 2],
        ["match-contract", "match", "contract", step >= 2],
        ["contract-paid", "contract", "paid", step === 3 && !refund],
        ["contract-refund", "contract", "refund", step === 3 && refund],
      ];
      const out: { id: string; d: string; active: boolean }[] = [];
      for (const [id, from, to, active] of edges) {
        const a = rect(from), b = rect(to);
        if (!a || !b) continue;
        let d: string;
        if (b.x >= a.x + a.w - 4) {
          const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
          const mx = (x1 + x2) / 2;
          d = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2 - 6} ${y2}`;
        } else if (b.y >= a.y + a.h - 4) {
          const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y;
          const my = (y1 + y2) / 2;
          d = `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2 - 6}`;
        } else { continue; }
        out.push({ id, d, active });
      }
      setRoutes(out);
      setStageSize({ w: box.width, h: box.height });
    };
    measure();
    const t = setTimeout(measure, 350);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => { clearTimeout(t); ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [step, refund]);

  const pick = useCallback((i: number, outcome?: boolean) => {
    setPlaying(false);
    setStep(i);
    if (outcome !== undefined) setRefund(outcome);
  }, []);

  const raised = step === 0 ? 0 : step === 1 ? 450 : 600;
  const pct = Math.round((raised / 600) * 100);
  const matchUnlocked = step >= 2;

  return (
    <div ref={root} className="flow2" data-step={step} data-refund={refund}>
      <div className="flow2-head">
        <span className="eyebrow">FOLLOW THE MONEY</span>
        <button
          type="button"
          className="flow2-play"
          onClick={() => setPlaying((p) => !p)}
          aria-pressed={playing}
          aria-label={playing ? "Pause the animation" : "Play the animation"}
        >
          <FontAwesomeIcon icon={playing ? faPause : faPlay} aria-hidden="true" />
          {playing ? "Pause" : "Play"}
        </button>
      </div>

      <div className="flow2-stage" ref={stage}>
        <svg
          className="flow2-routes"
          aria-hidden="true"
          width={stageSize.w}
          height={stageSize.h}
          viewBox={`0 0 ${Math.max(stageSize.w, 1)} ${Math.max(stageSize.h, 1)}`}
        >
          <defs>
            <marker id="flow2-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" className="flow2-arrowhead" />
            </marker>
            <marker id="flow2-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" className="flow2-arrowhead-active" />
            </marker>
          </defs>
          {routes.map((r) => (
            <g key={r.id}>
              <path
                id={`route-${r.id}`}
                d={r.d}
                className={`flow2-route ${r.active ? "is-active" : ""}`}
                markerEnd={`url(#flow2-arrow${r.active ? "-active" : ""})`}
              />
              {r.active && !reduced && (
                <circle r="5" className="flow2-dot">
                  <animateMotion dur="1.6s" repeatCount="indefinite">
                    <mpath href={`#route-${r.id}`} />
                  </animateMotion>
                </circle>
              )}
            </g>
          ))}
        </svg>

        <button
          type="button"
          data-flow="bill" className={`flow2-node flow2-bill ${step === 0 ? "is-active" : ""}`}
          onClick={() => pick(0)}
          aria-current={step === 0 ? "step" : undefined}
        >
          <span className="flow2-icon"><FontAwesomeIcon icon={faFileInvoice} /></span>
          <small>01 / THE PURPOSE</small>
          <strong>One shared bill</strong>
          <span className="flow2-amount">600 USDC target</span>
          <span className="flow2-sub">Beneficiary fixed at creation</span>
        </button>

        <div className="flow2-sources">
          <button
            type="button"
            data-flow="people"
            className={`flow2-node ${step === 1 ? "is-active" : ""}`}
            onClick={() => pick(1)}
            aria-current={step === 1 ? "step" : undefined}
          >
            <span className="flow2-icon"><FontAwesomeIcon icon={faUsers} /></span>
            <strong>Your people</strong>
            <span className="flow2-amount">450 USDC together</span>
            <span className="flow2-avatars" aria-hidden="true">
              <b>A</b><b>T</b><b>F</b><b>+2</b>
            </span>
          </button>
          <button
            type="button"
            data-flow="match" className={`flow2-node flow2-match ${step === 1 || matchUnlocked ? "is-active" : ""}`}
            onClick={() => pick(1)}
          >
            <span className="flow2-icon"><FontAwesomeIcon icon={faHandHoldingHeart} /></span>
            <strong>A little extra</strong>
            <span className="flow2-amount">150 USDC match</span>
            <span className={`flow2-tag ${matchUnlocked ? "is-on" : ""}`}>
              {matchUnlocked ? "MATCH UNLOCKED" : "UNLOCKS AT THRESHOLD"}
            </span>
          </button>
        </div>

        <button
          type="button"
          data-flow="contract" className={`flow2-node flow2-contract ${step === 2 ? "is-active" : ""}`}
          onClick={() => pick(2)}
          aria-current={step === 2 ? "step" : undefined}
        >
          <span className="flow2-dial"><FontAwesomeIcon icon={faLock} /></span>
          <small>02 / HELD BY THE RULES</small>
          <strong>The Cuota contract</strong>
          <span className="flow2-sub">No organiser custody, ever</span>
          <span className="flow2-progress" aria-hidden="true">
            <span style={{ width: `${pct}%` }} />
          </span>
          <span className="flow2-raised" aria-live="polite">
            {raised} of 600 USDC
          </span>
        </button>

        <div className="flow2-outcomes">
          <button
            type="button"
            data-flow="paid" className={`flow2-node flow2-paid ${step === 3 && !refund ? "is-active" : ""}`}
            onClick={() => pick(3, false)}
            aria-pressed={step === 3 && !refund}
          >
            <span className="flow2-icon"><FontAwesomeIcon icon={faHospital} /></span>
            <small>TARGET REACHED</small>
            <strong>Beneficiary claims</strong>
            <span className="flow2-sub">With code + own signature, zero XLM setup</span>
            {step === 3 && !refund && (
              <span className="flow2-stamp flow2-stamp-paid">
                <FontAwesomeIcon icon={faCheck} aria-hidden="true" /> PAID
              </span>
            )}
          </button>
          <button
            type="button"
            data-flow="refund" className={`flow2-node flow2-refund ${step === 3 && refund ? "is-active" : ""}`}
            onClick={() => pick(3, true)}
            aria-pressed={step === 3 && refund}
          >
            <span className="flow2-icon"><FontAwesomeIcon icon={faRotateLeft} /></span>
            <small>TARGET MISSED</small>
            <strong>Refunds to everyone</strong>
            <span className="flow2-sub">Back to the exact wallets that paid</span>
            {step === 3 && refund && (
              <span className="flow2-stamp flow2-stamp-refunded">REFUNDED</span>
            )}
          </button>
        </div>
      </div>

      <div className="flow2-caption" aria-live="polite">
        <span className="flow2-badge">0{step + 1}</span>
        <div>
          <h3>{CAPTIONS[step][0]}</h3>
          <p>{CAPTIONS[step][1]}</p>
        </div>
      </div>

      <nav className="flow2-steps" aria-label="Flowchart steps">
        {STEP_NAMES.map((name, i) => (
          <button
            key={name}
            type="button"
            aria-current={step === i ? "step" : undefined}
            className={step === i ? "is-active" : ""}
            onClick={() => pick(i)}
          >
            <span>0{i + 1}</span>
            {name}
            <i aria-hidden="true" style={{ ["--flow-p" as string]: step > i ? 1 : step === i ? 0.55 : 0 }} />
          </button>
        ))}
      </nav>
      <p className="flow2-note">
        An illustrative example on Stellar testnet. Test tokens have no cash
        value. Cover links and cross-chain contributions (CCTP beta) feed the
        same contract.
      </p>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faClock } from "@fortawesome/free-solid-svg-icons";

function remaining(deadline: number): {
  text: string;
  urgent: boolean;
  closed: boolean;
} {
  const diff = deadline - Math.floor(Date.now() / 1000);
  if (diff <= 0) return { text: "Deadline passed", urgent: true, closed: true };
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  const text =
    d > 0
      ? `${d}d ${h}h left to reach the target`
      : h > 0
        ? `${h}h ${m}m left to reach the target`
        : `${m}m ${s}s left to reach the target`;
  return { text, urgent: diff < 86400, closed: false };
}

export function Countdown({ deadline }: { deadline: number }) {
  const [state, setState] = useState({
    text: "Checking time remaining…",
    urgent: false,
    closed: false,
  });
  useEffect(() => {
    setState(remaining(deadline));
    const t = setInterval(() => setState(remaining(deadline)), 1000);
    return () => clearInterval(t);
  }, [deadline]);
  return (
    <span className={`countdown${state.urgent ? " urgent" : ""}`} role="timer">
      <FontAwesomeIcon icon={faClock} aria-hidden="true" />
      {state.text}
    </span>
  );
}

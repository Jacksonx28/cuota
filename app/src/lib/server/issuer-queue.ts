/**
 * Per-instance queue for issuer-signed demo funding.
 *
 * Every demo top-up is a payment from the one test-USDC issuer account,
 * so parallel requests race on that account's sequence number: all of
 * them read the same sequence, one lands, the rest are dropped (via
 * Horizon they hang to a 504 submission timeout, never tx_bad_seq).
 * Serialising the issuer-signed section per server instance removes
 * the race locally; the route's RPC poll-and-retry with backoff covers
 * collisions across instances, which this queue cannot see.
 */

const QUEUE_KEY = Symbol.for("cuota.issuerQueue");

type QueueHolder = { [QUEUE_KEY]?: Promise<unknown> };

export function withIssuerQueue<T>(task: () => Promise<T>): Promise<T> {
  const holder = globalThis as QueueHolder;
  const previous = holder[QUEUE_KEY] ?? Promise.resolve();
  // Run after the previous task settles, whether it succeeded or not.
  const run = previous.then(task, task);
  holder[QUEUE_KEY] = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** True when Horizon rejected the tx for a stale sequence number. */
export function isBadSequenceError(err: unknown): boolean {
  const e = err as {
    message?: unknown;
    response?: { data?: { extras?: { result_codes?: { transaction?: unknown } } } };
    extras?: { result_codes?: { transaction?: unknown } };
  } | null;
  const code =
    e?.response?.data?.extras?.result_codes?.transaction ??
    e?.extras?.result_codes?.transaction;
  if (code === "tx_bad_seq") return true;
  return typeof e?.message === "string" && e.message.includes("tx_bad_seq");
}

/** Backoff before re-reading the issuer sequence and retrying. */
export function badSeqBackoffMs(attempt: number, rand: () => number = Math.random): number {
  return Math.min(4_000, 300 * 2 ** attempt) + rand() * 250;
}

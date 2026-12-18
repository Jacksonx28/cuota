/**
 * Rate limiting for the sponsor, demo-funding and CCTP relay routes.
 *
 * Two layers, same call shape:
 *
 * - rateLimited(): in-memory sliding window, per instance. Buckets live
 *   on globalThis so they survive HMR / module reloads in dev and warm
 *   serverless reuse. Bounded: at most MAX_BUCKETS keys (expired first,
 *   then least-recently-used), and a key never stores more hits than its
 *   limit, so a flood cannot grow memory.
 * - rateLimitedDurable(): when Upstash Redis REST credentials are in the
 *   environment (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, or
 *   the Vercel KV names KV_REST_API_URL + KV_REST_API_TOKEN), counts in
 *   Redis instead, so every serverless instance shares one fixed-window
 *   counter (INCR + EXPIRE over the Upstash REST pipeline API, plain
 *   fetch, no dependency). Any error, timeout or malformed reply falls
 *   back to the in-memory limiter: the limiter must never break a route.
 *   After a failure the durable path is skipped for a short cooldown so
 *   a Redis outage does not add a timeout to every request.
 *
 * With no Redis env set, behaviour is exactly the in-memory limiter.
 * Activating the durable path is only an env change plus a redeploy.
 */

import { createHash } from "node:crypto";

export const MAX_BUCKETS = 5000;
const DURABLE_TIMEOUT_MS = 1000;
const DURABLE_COOLDOWN_MS = 30_000;

interface Bucket {
  hits: number[];
  windowMs: number;
}

interface RateLimitState {
  buckets: Map<string, Bucket>;
  durableDownUntil: number;
  lastExpiredSweep: number;
}

// globalThis-backed so HMR and module reloads reuse the same buckets
// instead of silently resetting every limit.
const globalState = globalThis as typeof globalThis & {
  __cuotaRateLimit?: RateLimitState;
};
function state(): RateLimitState {
  if (!globalState.__cuotaRateLimit) {
    globalState.__cuotaRateLimit = { buckets: new Map(), durableDownUntil: 0, lastExpiredSweep: 0 };
  }
  return globalState.__cuotaRateLimit;
}

/** Test hook: clear buckets and the durable-failure cooldown. */
export function resetRateLimitStateForTests(): void {
  globalState.__cuotaRateLimit = { buckets: new Map(), durableDownUntil: 0, lastExpiredSweep: 0 };
}

/** Test hook: current number of in-memory buckets. */
export function rateLimitBucketCount(): number {
  return state().buckets.size;
}

function evict(buckets: Map<string, Bucket>, keepKey: string, now: number): void {
  if (buckets.size <= MAX_BUCKETS) return;
  // Expired buckets first, but sweep at most once a second so a flood
  // of fresh keys cannot turn every request into a full scan.
  const st = state();
  if (now - st.lastExpiredSweep >= 1000) {
    st.lastExpiredSweep = now;
    for (const [k, b] of buckets) {
      if (buckets.size <= MAX_BUCKETS) return;
      if (k !== keepKey && b.hits.every((t) => now - t >= b.windowMs)) buckets.delete(k);
    }
  }
  // Then least-recently-used (Map order is refreshed on every access).
  for (const k of buckets.keys()) {
    if (buckets.size <= MAX_BUCKETS) return;
    if (k !== keepKey) buckets.delete(k);
  }
}

/**
 * In-memory sliding-window limiter. Returns true when the caller is over
 * `limit` hits inside `windowMs`. Hits are only recorded while under the
 * limit, so a bucket holds at most `limit` timestamps.
 */
export function rateLimited(
  key: string,
  limit: number,
  windowMs = 60_000,
  now: number = Date.now(),
): boolean {
  if (!Number.isFinite(limit) || limit <= 0) return true;
  const window = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 60_000;
  const buckets = state().buckets;
  const existing = buckets.get(key);
  const hits = (existing?.hits ?? []).filter((t) => now - t < window);
  const limited = hits.length >= limit;
  if (!limited) hits.push(now);
  // Refresh LRU position on every access.
  buckets.delete(key);
  buckets.set(key, { hits: hits.slice(0, limit), windowMs: window });
  evict(buckets, key, now);
  return limited;
}

export interface DurableDeps {
  fetchFn?: typeof fetch;
  env?: Record<string, string | undefined>;
  now?: number;
  timeoutMs?: number;
}

function durableConfig(env: Record<string, string | undefined>): { url: string; token: string } | null {
  const pairs: Array<[string | undefined, string | undefined]> = [
    [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN],
    [env.KV_REST_API_URL, env.KV_REST_API_TOKEN],
  ];
  for (const [url, token] of pairs) {
    if (!url || !token) continue;
    try {
      const parsed = new URL(url);
      const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) continue;
      return { url: url.replace(/\/+$/, ""), token };
    } catch {
      continue;
    }
  }
  return null;
}

/** True when durable (Redis) counting is configured in this environment. */
export function durableRateLimitConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return durableConfig(env) !== null;
}

/**
 * Durable fixed-window limiter when Redis env is present, in-memory
 * otherwise or on any Redis failure. Never throws.
 */
export async function rateLimitedDurable(
  key: string,
  limit: number,
  windowMs = 60_000,
  deps: DurableDeps = {},
): Promise<boolean> {
  const now = deps.now ?? Date.now();
  const config = durableConfig(deps.env ?? process.env);
  if (!config || now < state().durableDownUntil) {
    return rateLimited(key, limit, windowMs, now);
  }
  const window = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 60_000;
  // Fixed window: the window id is part of the key, so the counter
  // resets by moving to a fresh key. The caller key (route + IP or
  // address) is hashed so raw IPs are not stored in Redis.
  const windowId = Math.floor(now / window);
  const digest = createHash("sha256").update(key, "utf8").digest("hex").slice(0, 32);
  const redisKey = `cuota:rl:${digest}:${window}:${windowId}`;
  const ttlSeconds = Math.max(1, Math.ceil((window - (now % window)) / 1000) + 5);
  try {
    const fetchFn = deps.fetchFn ?? fetch;
    const res = await fetchFn(`${config.url}/pipeline`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", redisKey],
        ["EXPIRE", redisKey, ttlSeconds],
      ]),
      signal: AbortSignal.timeout(deps.timeoutMs ?? DURABLE_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`upstash ${res.status}`);
    const body = (await res.json()) as Array<{ result?: unknown; error?: unknown }>;
    const count = Array.isArray(body) ? body[0]?.result : undefined;
    if (typeof count !== "number" || !Number.isFinite(count)) {
      throw new Error("upstash malformed reply");
    }
    return count > limit;
  } catch {
    // Fail open to the in-memory limiter, and stop paying the timeout
    // on every request while Redis is unreachable.
    state().durableDownUntil = now + DURABLE_COOLDOWN_MS;
    return rateLimited(key, limit, windowMs, now);
  }
}

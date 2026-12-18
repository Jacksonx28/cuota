import { readFile } from "node:fs/promises";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/server/rate-limit.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const {
  rateLimited,
  rateLimitedDurable,
  durableRateLimitConfigured,
  resetRateLimitStateForTests,
  rateLimitBucketCount,
  MAX_BUCKETS,
} = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);

beforeEach(() => resetRateLimitStateForTests());

const T0 = 1_800_000_000_000; // aligned to a 60s window boundary
const ENV = {
  UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "test-token",
};

test("memory: allows up to the limit, then limits, per key", () => {
  assert.equal(rateLimited("claim:1.2.3.4", 3, 60_000, T0), false);
  assert.equal(rateLimited("claim:1.2.3.4", 3, 60_000, T0 + 1), false);
  assert.equal(rateLimited("claim:1.2.3.4", 3, 60_000, T0 + 2), false);
  assert.equal(rateLimited("claim:1.2.3.4", 3, 60_000, T0 + 3), true);
  assert.equal(rateLimited("claim:5.6.7.8", 3, 60_000, T0 + 3), false);
});

test("memory: sliding window frees hits as they age out", () => {
  assert.equal(rateLimited("k", 2, 60_000, T0), false);
  assert.equal(rateLimited("k", 2, 60_000, T0 + 30_000), false);
  assert.equal(rateLimited("k", 2, 60_000, T0 + 59_000), true);
  // First hit is now outside the window, so one slot is back.
  assert.equal(rateLimited("k", 2, 60_000, T0 + 60_001), false);
  assert.equal(rateLimited("k", 2, 60_000, T0 + 60_002), true);
});

test("memory: buckets are globalThis-backed and survive module reload", async () => {
  assert.equal(rateLimited("reload", 1, 60_000, T0), false);
  const again = await import(
    `data:text/javascript;base64,${Buffer.from(js + "\n// reload").toString("base64")}`
  );
  assert.equal(again.rateLimited("reload", 1, 60_000, T0 + 1), true);
});

test("memory: per-key hit cap and bounded bucket count under flood", () => {
  for (let i = 0; i < 10_000; i++) rateLimited("flood", 5, 60_000, T0 + i);
  // Still limited (cap did not corrupt counting) and only one bucket.
  assert.equal(rateLimited("flood", 5, 60_000, T0 + 10_001), true);
  assert.equal(rateLimitBucketCount(), 1);

  for (let i = 0; i < MAX_BUCKETS + 500; i++) {
    rateLimited(`key-${i}`, 5, 60_000, T0 + i);
  }
  assert.ok(rateLimitBucketCount() <= MAX_BUCKETS, `buckets=${rateLimitBucketCount()}`);
  // The most recent key survived eviction and still counts.
  assert.equal(rateLimited(`key-${MAX_BUCKETS + 499}`, 1, 60_000, T0 + MAX_BUCKETS + 500), true);
});

test("memory: expired buckets are evicted before live ones", () => {
  for (let i = 0; i < MAX_BUCKETS; i++) rateLimited(`old-${i}`, 5, 1_000, T0);
  rateLimited("live", 1, 60_000, T0 + 500);
  // Push past the bound after the old buckets have expired.
  for (let i = 0; i < 100; i++) rateLimited(`new-${i}`, 5, 60_000, T0 + 2_000 + i);
  assert.ok(rateLimitBucketCount() <= MAX_BUCKETS);
  assert.equal(rateLimited("live", 1, 60_000, T0 + 2_500), true);
});

test("durable: no env means in-memory behaviour, fetch never called", async () => {
  let calls = 0;
  const fetchFn = async () => {
    calls++;
    throw new Error("should not be called");
  };
  assert.equal(durableRateLimitConfigured({}), false);
  assert.equal(await rateLimitedDurable("k", 1, 60_000, { env: {}, fetchFn, now: T0 }), false);
  assert.equal(await rateLimitedDurable("k", 1, 60_000, { env: {}, fetchFn, now: T0 + 1 }), true);
  assert.equal(calls, 0);
});

test("durable: INCR+EXPIRE pipeline, limit from Redis count", async () => {
  const seen = [];
  let count = 0;
  const fetchFn = async (url, init) => {
    seen.push({ url, init });
    count++;
    return Response.json([{ result: count }, { result: 1 }]);
  };
  assert.equal(durableRateLimitConfigured(ENV), true);
  assert.equal(await rateLimitedDurable("claim:1.2.3.4", 2, 60_000, { env: ENV, fetchFn, now: T0 }), false);
  assert.equal(await rateLimitedDurable("claim:1.2.3.4", 2, 60_000, { env: ENV, fetchFn, now: T0 + 1 }), false);
  assert.equal(await rateLimitedDurable("claim:1.2.3.4", 2, 60_000, { env: ENV, fetchFn, now: T0 + 2 }), true);

  assert.equal(seen[0].url, "https://example.upstash.io/pipeline");
  assert.equal(seen[0].init.method, "POST");
  assert.equal(seen[0].init.headers.authorization, "Bearer test-token");
  const body = JSON.parse(seen[0].init.body);
  assert.equal(body[0][0], "INCR");
  assert.equal(body[1][0], "EXPIRE");
  assert.equal(body[0][1], body[1][1]);
  assert.match(body[0][1], /^cuota:rl:[0-9a-f]{32}:60000:\d+$/);
  assert.ok(!body[0][1].includes("1.2.3.4"), "raw caller key must not be stored");
  assert.ok(body[1][2] >= 60 && body[1][2] <= 65, `ttl=${body[1][2]}`);
  // Memory was not touched while Redis answered.
  assert.equal(rateLimitBucketCount(), 0);
});

test("durable: KV env names work as the fallback pair", async () => {
  const env = { KV_REST_API_URL: "https://kv.example.io/", KV_REST_API_TOKEN: "kv-token" };
  let url;
  const fetchFn = async (u) => {
    url = u;
    return Response.json([{ result: 1 }, { result: 1 }]);
  };
  assert.equal(durableRateLimitConfigured(env), true);
  assert.equal(await rateLimitedDurable("k", 5, 60_000, { env, fetchFn, now: T0 }), false);
  assert.equal(url, "https://kv.example.io/pipeline");
});

test("durable: incomplete or non-https env is ignored", async () => {
  assert.equal(durableRateLimitConfigured({ UPSTASH_REDIS_REST_URL: "https://x.io" }), false);
  assert.equal(
    durableRateLimitConfigured({
      UPSTASH_REDIS_REST_URL: "http://example.com",
      UPSTASH_REDIS_REST_TOKEN: "t",
    }),
    false,
  );
});

test("durable: fetch failure falls back to memory and cools down", async () => {
  let calls = 0;
  const fetchFn = async () => {
    calls++;
    throw new Error("network down");
  };
  assert.equal(await rateLimitedDurable("k", 1, 60_000, { env: ENV, fetchFn, now: T0 }), false);
  // Second call inside the cooldown skips Redis and uses memory counting.
  assert.equal(await rateLimitedDurable("k", 1, 60_000, { env: ENV, fetchFn, now: T0 + 1 }), true);
  assert.equal(calls, 1);
  // After the cooldown Redis is tried again.
  assert.equal(
    await rateLimitedDurable("other", 1, 60_000, { env: ENV, fetchFn, now: T0 + 31_000 }),
    false,
  );
  assert.equal(calls, 2);
});

test("durable: HTTP error and malformed reply fall back to memory", async () => {
  const httpError = async () => new Response("nope", { status: 500 });
  assert.equal(
    await rateLimitedDurable("a", 1, 60_000, { env: ENV, fetchFn: httpError, now: T0 }),
    false,
  );
  resetRateLimitStateForTests();
  const malformed = async () => Response.json([{ error: "ERR" }]);
  assert.equal(
    await rateLimitedDurable("a", 1, 60_000, { env: ENV, fetchFn: malformed, now: T0 }),
    false,
  );
  assert.equal(
    await rateLimitedDurable("a", 1, 60_000, { env: ENV, fetchFn: malformed, now: T0 + 1 }),
    true,
  );
});

test("durable: timeout falls back to memory instead of hanging", async () => {
  const hanging = (url, init) =>
    new Promise((_, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason));
    });
  const started = Date.now();
  assert.equal(
    await rateLimitedDurable("k", 1, 60_000, { env: ENV, fetchFn: hanging, now: T0, timeoutMs: 50 }),
    false,
  );
  assert.ok(Date.now() - started < 2_000);
});

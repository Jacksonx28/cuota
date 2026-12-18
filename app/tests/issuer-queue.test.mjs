import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(
  new URL("../src/lib/server/issuer-queue.ts", import.meta.url),
  "utf8",
);
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { withIssuerQueue, isBadSequenceError, badSeqBackoffMs } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
);

test("issuer queue runs tasks one at a time, in order", async () => {
  const order = [];
  let active = 0;
  let maxActive = 0;
  const task = (n) => async () => {
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    order.push(n);
    active--;
    return n;
  };
  const results = await Promise.all([0, 1, 2, 3, 4, 5].map((n) => withIssuerQueue(task(n))));
  assert.deepEqual(results, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5]);
  assert.equal(maxActive, 1);
});

test("issuer queue keeps draining after a task fails", async () => {
  await assert.rejects(
    withIssuerQueue(async () => {
      throw new Error("boom");
    }),
  );
  assert.equal(await withIssuerQueue(async () => "ok"), "ok");
});

test("bad sequence errors are recognised in Horizon shapes", () => {
  assert.equal(
    isBadSequenceError({
      response: { data: { extras: { result_codes: { transaction: "tx_bad_seq" } } } },
    }),
    true,
  );
  assert.equal(
    isBadSequenceError({ extras: { result_codes: { transaction: "tx_bad_seq" } } }),
    true,
  );
  assert.equal(isBadSequenceError(new Error("tx_bad_seq")), true);
  assert.equal(
    isBadSequenceError({
      response: { data: { extras: { result_codes: { transaction: "tx_failed" } } } },
    }),
    false,
  );
  assert.equal(isBadSequenceError(null), false);
  assert.equal(isBadSequenceError(new Error("network down")), false);
});

test("backoff grows, caps, and jitters", () => {
  const noJitter = () => 0;
  assert.equal(badSeqBackoffMs(0, noJitter), 300);
  assert.equal(badSeqBackoffMs(1, noJitter), 600);
  assert.equal(badSeqBackoffMs(10, noJitter), 4_000);
  assert.ok(badSeqBackoffMs(0, () => 0.999) < 550);
});

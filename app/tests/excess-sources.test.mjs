import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/cuota.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { excessSources, excessRefundedAddresses } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`
);

// Proof pool shape: 312 + 269 + 400 cover = 981 against a 690 target,
// excess 291. Floor shares in USDC: alice 92.5504587, bob 79.7951070,
// carol 118.6544342 (last triggered sweeps the dust base unit).
function proofPool(overrides = {}) {
  return {
    targetUsdc: 690,
    raisedUsdc: 981,
    contributions: [
      { label: 'alice', address: 'GALICE', amount: 312 },
      { label: 'bob', address: 'GBOB', amount: 269 },
      { label: 'carol', address: 'GCAROL', amount: 400 },
    ],
    events: [],
    ...overrides,
  };
}

const approx = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} !~= ${expected}`);

test('no storage fields: local estimate, claimed undefined for event fallback', () => {
  const sources = excessSources(proofPool());
  assert.equal(sources.length, 3);
  const alice = sources.find((s) => s.address === 'GALICE');
  approx(alice.expectedUsdc, (291 * 312) / 981);
  assert.equal(alice.claimed, undefined);
  assert.equal(alice.shareFromStorage, false);
});

test('storage share and unclaimed state win over the estimate', () => {
  const sources = excessSources(
    proofPool({
      excessShareUsdc: { GALICE: 92.5504587, GBOB: 79.795107, GCAROL: 118.6544342 },
      excessClaimed: { GALICE: false, GBOB: false, GCAROL: false },
    }),
  );
  const alice = sources.find((s) => s.address === 'GALICE');
  assert.equal(alice.expectedUsdc, 92.5504587);
  assert.equal(alice.claimed, false);
  assert.equal(alice.shareFromStorage, true);
});

test('claimed source: storage share reads 0, estimate keeps the returned amount', () => {
  const sources = excessSources(
    proofPool({
      excessShareUsdc: { GALICE: 0, GBOB: 0, GCAROL: 0 },
      excessClaimed: { GALICE: true, GBOB: true, GCAROL: true },
    }),
  );
  for (const s of sources) {
    assert.equal(s.claimed, true);
    assert.equal(s.shareFromStorage, false);
    assert.ok(s.expectedUsdc > 0, `${s.address} amount must not display as 0`);
  }
  approx(
    sources.find((s) => s.address === 'GCAROL').expectedUsdc,
    (291 * 400) / 981,
  );
});

test('partial storage read: lone share without claimed state is not trusted', () => {
  const sources = excessSources(
    proofPool({ excessShareUsdc: { GALICE: 0 } }),
  );
  const alice = sources.find((s) => s.address === 'GALICE');
  approx(alice.expectedUsdc, (291 * 312) / 981);
  assert.equal(alice.claimed, undefined);
  assert.equal(alice.shareFromStorage, false);
});

test('storage claimed false overrides a stale excess_refund event', () => {
  const pool = proofPool({
    excessShareUsdc: { GALICE: 92.5504587 },
    excessClaimed: { GALICE: false },
    events: [{ kind: 'excess_refund', address: 'GALICE', txHash: 'x', at: '' }],
  });
  const alice = excessSources(pool).find((s) => s.address === 'GALICE');
  // PoolActions resolves done as claimed ?? event inference.
  const done = alice.claimed ?? excessRefundedAddresses(pool.events).has('GALICE');
  assert.equal(done, false);
});

test('event inference still applies when storage fields are absent (legacy)', () => {
  const pool = proofPool({
    events: [{ kind: 'excess_refund', address: 'GBOB', txHash: 'x', at: '' }],
  });
  const bob = excessSources(pool).find((s) => s.address === 'GBOB');
  const done = bob.claimed ?? excessRefundedAddresses(pool.events).has('GBOB');
  assert.equal(done, true);
});

test('unlocked matcher combines into their line and takes the storage share', () => {
  const pool = {
    targetUsdc: 500,
    raisedUsdc: 610,
    contributions: [
      { label: 'alice', address: 'GALICE', amount: 260 },
      { label: 'bob', address: 'GBOB', amount: 200 },
    ],
    matching: {
      amountUsdc: 150,
      thresholdUsdc: 250,
      unlocked: true,
      refunded: false,
      matcher: 'GALICE',
      deadline: 0,
    },
    events: [],
    excessShareUsdc: { GALICE: 73.9344262, GBOB: 36.0655737 },
    excessClaimed: { GALICE: false, GBOB: true },
  };
  const sources = excessSources(pool);
  assert.equal(sources.length, 2);
  const alice = sources.find((s) => s.address === 'GALICE');
  assert.equal(alice.fundedUsdc, 410);
  assert.equal(alice.expectedUsdc, 73.9344262);
  const bob = sources.find((s) => s.address === 'GBOB');
  assert.equal(bob.claimed, true);
  approx(bob.expectedUsdc, (110 * 200) / 610);
});

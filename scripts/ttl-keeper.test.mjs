// Unit tests for the TTL keeper restore path with a mocked RPC.
// Run: node --test scripts/ttl-keeper.test.mjs
//
// Covers the sequence the live proof cannot wait ~7 days for:
// archived entry (RPC returns liveUntilLedgerSeq = 0) -> planPass
// classifies it archived -> footprintTx builds RestoreFootprint
// with the key in the READ-WRITE footprint -> entry comes back
// live with low TTL -> planPass classifies it toBump ->
// footprintTx builds ExtendFootprintTtl read-only.
// Live-network counterparts (simulation against a genuinely
// archived testnet entry) are in prep/proof-ttl-restore.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '@stellar/stellar-sdk';
import { footprintTx, readTtls, planPass, instanceKey } from './ttl-keeper.mjs';

const CONTRACT = 'CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E';
const kp = S.Keypair.random();
const keys = [{ key: instanceKey(CONTRACT), label: 'instance' }];

function footprintOf(tx) {
  const env = tx.toEnvelope();
  return env.v1.tx.ext.sorobanData.resources.footprint;
}

/** Mock RPC whose ledger-entry state the test flips between passes. */
function mockRpc(state) {
  return {
    calls: [],
    async getAccount(pk) {
      return new S.Account(pk, '1000');
    },
    async getLedgerEntries(...asked) {
      return {
        latestLedger: state.latestLedger,
        entries: asked
          .filter(() => state.liveUntil !== null)
          .map((key) => ({ key, liveUntilLedgerSeq: state.liveUntil })),
      };
    },
    async simulateTransaction(tx) {
      this.calls.push(tx);
      if (state.simError) return { error: state.simError, latestLedger: state.latestLedger };
      const sim = {
        transactionData: new S.SorobanDataBuilder().build(),
        minResourceFee: '50000',
        result: { auth: [], retval: S.xdr.ScVal.scvVoid() },
        latestLedger: state.latestLedger,
      };
      if (state.restorePreamble) {
        sim.restorePreamble = { minResourceFee: '82623', transactionData: sim.transactionData };
      }
      return sim;
    },
  };
}

test('archived (liveUntil=0) -> restore readWrite -> live low TTL -> bump readOnly', async () => {
  const state = { latestLedger: 6_000_000, liveUntil: 0 };
  const rpc = mockRpc(state);

  // Pass 1: RPC returns the archived entry with liveUntilLedgerSeq 0.
  const first = await readTtls(keys.map((k) => k.key), rpc);
  assert.equal(first.ttls.size, 0, 'liveUntil=0 must read as archived, not expired-live');
  const plan1 = planPass(keys, first.ttls, first.latestLedger, 100_000);
  assert.deepEqual(plan1.archived.map((k) => k.label), ['instance']);
  assert.equal(plan1.toBump.length, 0);

  // Restore tx: RestoreFootprint op, key in read-write footprint only.
  const restore = await footprintTx(kp, plan1.archived.map((k) => k.key), true, rpc);
  assert.equal(restore.tx.operations[0].type, 'restoreFootprint');
  const restoreFootprint = footprintOf(rpc.calls.at(-1));
  assert.equal(restoreFootprint.readWrite.length, 1);
  assert.equal(restoreFootprint.readOnly.length, 0);

  // Pass 2: entry restored with a short TTL (below threshold).
  state.liveUntil = state.latestLedger + 50_000;
  const second = await readTtls(keys.map((k) => k.key), rpc);
  const plan2 = planPass(keys, second.ttls, second.latestLedger, 100_000);
  assert.equal(plan2.archived.length, 0);
  assert.deepEqual(plan2.toBump.map((k) => k.label), ['instance']);

  // Bump tx: ExtendFootprintTtl op, key in read-only footprint only.
  const bump = await footprintTx(kp, plan2.toBump.map((k) => k.key), false, rpc);
  assert.equal(bump.tx.operations[0].type, 'extendFootprintTtl');
  const bumpFootprint = footprintOf(rpc.calls.at(-1));
  assert.equal(bumpFootprint.readOnly.length, 1);
  assert.equal(bumpFootprint.readWrite.length, 0);
});

test('absent entry is archived; long-lived entry is skipped', async () => {
  const absent = await readTtls(keys.map((k) => k.key), mockRpc({ latestLedger: 10, liveUntil: null }));
  assert.equal(planPass(keys, absent.ttls, absent.latestLedger, 100_000).archived.length, 1);

  const live = await readTtls(
    keys.map((k) => k.key),
    mockRpc({ latestLedger: 10, liveUntil: 10 + 500_000 }),
  );
  const plan = planPass(keys, live.ttls, live.latestLedger, 100_000);
  assert.equal(plan.archived.length, 0);
  assert.equal(plan.toBump.length, 0);
  assert.equal(plan.skipped, 1);
});

test('extend simulation with restorePreamble is refused, not assembled', async () => {
  const rpc = mockRpc({ latestLedger: 10, liveUntil: 0, restorePreamble: true });
  await assert.rejects(
    () => footprintTx(kp, keys.map((k) => k.key), false, rpc),
    /restorePreamble present/,
  );
});

test('restore simulation error propagates (never-existed key shape)', async () => {
  const rpc = mockRpc({
    latestLedger: 10,
    liveUntil: null,
    simError: 'Missing entry to restore for key ContractData(...)',
  });
  await assert.rejects(
    () => footprintTx(kp, keys.map((k) => k.key), true, rpc),
    /sim restore: Missing entry to restore/,
  );
});

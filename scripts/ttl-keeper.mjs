// Cuota TTL bump keeper.
//
// Why: Soroban persistent entries archive when their TTL runs out.
// The contract extends TTL on writes (threshold 100k ledgers, extend
// to 500k), but an idle bill with no writes can still archive:
// observed remaining TTLs on 2026-12-18 were 73k-121k ledgers
// (about 4-7 days) across generations. A periodic keeper is what
// keeps every generation's bills readable and claimable through
// judging. Extending to 500k ledgers (about 29 days) works on
// testnet and was proven by the first real run.
//
// What it does, per known contract (current + every legacy
// generation still holding bills):
//   - enumerates pools via pool_count + get_pool simulation
//   - collects ledger keys: contract instance, contract code (wasm),
//     Pool(id), and Contribution(id, contributor) per contributor
//   - reads liveUntilLedgerSeq for each key in batches
//   - bumps entries whose remaining TTL is below the threshold with
//     one ExtendFootprintTtl operation per batch (read-only
//     footprint), signed by the sponsor key
//   - entries missing from the ledger (archived) are reported and a
//     RestoreFootprint is attempted for them; restored entries are
//     then bumped on the next pass of the same run. Two mechanics
//     proven against a genuinely archived testnet entry on
//     2026-12-18 (prep/proof-ttl-restore.json): the RPC returns
//     archived entries with liveUntilLedgerSeq = 0 (not absent), and
//     RestoreFootprint only restores keys in the READ-WRITE
//     footprint; a read-only footprint simulates as a silent no-op.
// Idempotent: entries already long-lived are skipped, so a second
// run immediately after a successful one bumps nothing.
//
// Usage:
//   node scripts/ttl-keeper.mjs            real run
//   node scripts/ttl-keeper.mjs --dry-run  report only, send nothing
// Env:
//   SPONSOR_SECRET   fee payer (else read from app/.env.local, never printed)
//   CUOTA_RPC_URL    default https://soroban-testnet.stellar.org
//   TTL_EXTEND_TO    ledgers to extend to (default 500000, network clamps)
//   TTL_THRESHOLD    bump when remaining below this (default 200000, above the 120960 network minimum so fresh entries bump on first sight)
//
// Suggested cron: every 2-3 days through judging, stop after
// 31 Jan 2027. NOT weekly at the default 100k threshold: fresh
// entries start at the 120,960-ledger minimum persistent TTL and
// are skipped while above 100k, so a 7-day gap (120,960 ledgers)
// can skip straight past the bump window into archival. Either
// run every 2-3 days or raise TTL_THRESHOLD well above 120,960.
// Idempotent: entries above the threshold are skipped, so most
// runs send nothing; a run that bumps everything to 500k
// ledgers costs roughly 190 testnet XLM in rent fees across all
// generations (first real run, 2026-12-18). The run prints the
// exact total.

import * as S from '@stellar/stellar-sdk';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DRY_RUN = process.argv.includes('--dry-run');
const RPC_URL = process.env.CUOTA_RPC_URL ?? 'https://soroban-testnet.stellar.org';
const PASS = S.Networks.TESTNET;
const EXTEND_TO = Number(process.env.TTL_EXTEND_TO ?? 500_000);
const THRESHOLD = Number(process.env.TTL_THRESHOLD ?? 200_000);
const BATCH = 40; // keys per ExtendFootprintTtl / getLedgerEntries call

// Mirror of KNOWN_CONTRACTS in app/src/lib/cuota.ts. When a new
// contract ships, add the outgoing one here too: redeploys must
// never orphan bills, and that includes their TTLs.
const CONTRACTS = [
  { id: 'CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E', tag: 'ccd3zv' },
  { id: 'CAELUOYAEI4IQRJQJVIC5XCQED2XDDS6QVFNAYSXKEYSNVZUAKY24V5B', tag: 'caeluoya' },
  { id: 'CBN7XSNOJHNQT2JSJNCVLVEYJVZSNQ6HWHI4FNFZQWJXBRMY7F5BKCRF', tag: 'cbn7xsno' },
  { id: 'CAVUMRCNQ7NZW4UTQZG5L7QDQSFIQHSK2X6VTA43HUNH2YPCTP3HXLG3', tag: 'cavumrcn' },
  { id: 'CCU7FMRR5VNOX6Z3PA6UXBHJHH7ISHP3LIMXLBUESY2GSDMZD3UNRFLW', tag: 'ccu7fmrr' },
  { id: 'CDWXQ67K5DTYFEZBX67Z6GQJW7YAX7TGIFFIVLSQWSWSOWU34AQLGTHE', tag: 'cdwxq67k' },
];

const rpc = new S.rpc.Server(RPC_URL);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chunks = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

function sponsorKeypair() {
  let secret = process.env.SPONSOR_SECRET;
  if (!secret) {
    const envPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', '.env.local');
    if (existsSync(envPath)) {
      for (const line of readFileSync(envPath, 'utf8').split('\n')) {
        const m = line.match(/^SPONSOR_SECRET=(.*)$/);
        if (m) secret = m[1].trim().replace(/^["']|["']$/g, '');
      }
    }
  }
  if (!secret) throw new Error('SPONSOR_SECRET not set and not found in app/.env.local');
  return S.Keypair.fromSecret(secret);
}

const dataKey = (contractId, key) =>
  S.xdr.LedgerKey.contractData(
    new S.xdr.LedgerKeyContractData({
      contract: new S.Address(contractId).toScAddress(),
      key,
      durability: S.xdr.ContractDataDurability.persistent,
    }),
  );
export const instanceKey = (contractId) => dataKey(contractId, S.xdr.ScVal.scvLedgerKeyContractInstance());
const poolKey = (contractId, id) =>
  dataKey(contractId, S.nativeToScVal(['Pool', BigInt(id)], { type: ['symbol', 'u64'] }));
const contributionKey = (contractId, id, who) =>
  dataKey(contractId, S.nativeToScVal(['Contribution', BigInt(id), who], { type: ['symbol', 'u64', 'address'] }));

async function simulateView(source, contractId, method, args) {
  const acct = await rpc.getAccount(source);
  const tx = new S.TransactionBuilder(acct, { fee: '100000', networkPassphrase: PASS })
    .addOperation(S.Operation.invokeContractFunction({ contract: contractId, function: method, args }))
    .setTimeout(60)
    .build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return S.scValToNative(sim.result.retval);
}

async function sendAndWait(tx, kp) {
  tx.sign(kp);
  const sent = await rpc.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error(`send: ${JSON.stringify(sent.errorResult)}`);
  for (let i = 0; i < 30; i++) {
    await sleep(2000);
    const got = await rpc.getTransaction(sent.hash);
    if (got.status === 'SUCCESS') return sent.hash;
    if (got.status === 'FAILED') throw new Error(`on-chain fail ${sent.hash}`);
  }
  throw new Error(`timeout waiting for ${sent.hash}`);
}

/**
 * One ExtendFootprintTtl (or RestoreFootprint) tx for a batch of keys.
 * Extend takes the keys read-only; restore MUST take them read-write
 * (read-only restore is a silent no-op, proven 2026-12-18).
 */
export async function footprintTx(kp, keys, restore, rpcClient = rpc) {
  const acct = await rpcClient.getAccount(kp.publicKey());
  const op = restore
    ? S.Operation.restoreFootprint({})
    : S.Operation.extendFootprintTtl({ extendTo: EXTEND_TO });
  const data = new S.SorobanDataBuilder();
  if (restore) data.setReadWrite(keys);
  else data.setReadOnly(keys);
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(op)
    .setSorobanData(data.build())
    .setTimeout(180)
    .build();
  const sim = await rpcClient.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(`sim ${restore ? 'restore' : 'extend'}: ${sim.error}`);
  // Extending an archived entry simulates "successfully" but carries
  // a restorePreamble; assembleTransaction ignores it and the tx
  // would fail on-chain. Refuse and let the restore path handle it.
  if (!restore && sim.restorePreamble) {
    throw new Error('sim extend: entry archived (restorePreamble present), restore first');
  }
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  return { tx: assembled, feeStroops: BigInt(assembled.fee), sim };
}

export async function readTtls(keys, rpcClient = rpc) {
  // Returns Map keyXdrBase64 -> liveUntilLedgerSeq.
  // Absent from the map = archived/missing: never-existed keys are
  // omitted by the RPC, and archived keys come back with
  // liveUntilLedgerSeq = 0 (observed live 2026-12-18), so 0 is
  // dropped here rather than read as an expired-but-live entry.
  const out = new Map();
  let latestLedger = 0;
  for (const batch of chunks(keys, BATCH)) {
    const res = await rpcClient.getLedgerEntries(...batch);
    latestLedger = res.latestLedger;
    for (const e of res.entries) {
      if (e.liveUntilLedgerSeq > 0) out.set(e.key.toXDR('base64'), e.liveUntilLedgerSeq);
    }
  }
  return { ttls: out, latestLedger };
}

/** Pure pass planning: which keys are archived, which to bump. */
export function planPass(keys, ttls, latestLedger, threshold = THRESHOLD) {
  const archived = keys.filter((k) => {
    const until = ttls.get(k.key.toXDR('base64'));
    return until === undefined || until <= latestLedger;
  });
  const archivedSet = new Set(archived);
  const toBump = keys.filter((k) => {
    if (archivedSet.has(k)) return false;
    const until = ttls.get(k.key.toXDR('base64'));
    return until !== undefined && until - latestLedger < threshold;
  });
  return { archived, toBump, skipped: keys.length - archived.length - toBump.length };
}

async function collectKeys(kp, contract) {
  const keys = [{ key: instanceKey(contract.id), label: 'instance' }];
  // Contract code (wasm) entry, via the instance's executable hash.
  const inst = await rpc.getLedgerEntries(instanceKey(contract.id));
  const instEntry = inst.entries[0];
  if (instEntry) {
    // SDK v17 arm objects: plain fields, not accessor methods.
    const executable = instEntry.val.contractData?.val?.instance?.executable;
    if (executable?.wasmHash) {
      const hash = executable.wasmHash;
      keys.push({
        key: S.xdr.LedgerKey.contractCode(new S.xdr.LedgerKeyContractCode({ hash })),
        label: 'wasm code',
      });
    }
  }
  let poolCount = 0;
  try {
    poolCount = Number(await simulateView(kp.publicKey(), contract.id, 'pool_count', []));
  } catch (e) {
    // Instance archived: only instance+code keys are known this run.
    // After they are restored, re-run the keeper to collect and
    // restore/bump the pool and contribution keys.
    console.log(`  pool_count failed (${String(e.message).slice(0, 120)}); instance may be archived, re-run after restore`);
    return { keys, poolCount: null };
  }
  for (let id = 0; id < poolCount; id++) {
    keys.push({ key: poolKey(contract.id, id), label: `pool ${id}` });
    try {
      const pool = await simulateView(kp.publicKey(), contract.id, 'get_pool', [
        S.nativeToScVal(BigInt(id), { type: 'u64' }),
      ]);
      for (const who of pool.contributors ?? []) {
        keys.push({ key: contributionKey(contract.id, id, who), label: `pool ${id} contribution ${who.slice(0, 8)}…` });
      }
    } catch {
      console.log(`  get_pool(${id}) failed; pool entry may be archived, will attempt restore`);
    }
  }
  return { keys, poolCount };
}

async function main() {
  const kp = sponsorKeypair();
  console.log(
    `Cuota TTL keeper ${DRY_RUN ? '(dry run) ' : ''}sponsor ${kp.publicKey().slice(0, 8)}… extendTo=${EXTEND_TO} threshold=${THRESHOLD}`,
  );
  let totalFee = 0n;
  let totalBumped = 0;
  let totalSkipped = 0;
  let totalArchived = 0;

  for (const contract of CONTRACTS) {
    console.log(`\n${contract.tag} ${contract.id}`);
    const { keys, poolCount } = await collectKeys(kp, contract);
    console.log(`  pools: ${poolCount ?? 'unknown'}, keys tracked: ${keys.length}`);

    for (let pass = 0; pass < 2; pass++) {
      const { ttls, latestLedger } = await readTtls(keys.map((k) => k.key));
      const { archived, toBump, skipped } = planPass(keys, ttls, latestLedger);
      const remaining = keys
        .map((k) => ttls.get(k.key.toXDR('base64')))
        .filter((v) => v !== undefined)
        .map((v) => v - latestLedger);
      console.log(
        `  pass ${pass + 1}: latestLedger=${latestLedger} remaining min=${remaining.length ? Math.min(...remaining) : 'n/a'} max=${remaining.length ? Math.max(...remaining) : 'n/a'} ` +
          `bump=${toBump.length} skip(long-lived)=${skipped} archived/missing=${archived.length}`,
      );
      if (pass === 0) {
        totalSkipped += skipped;
        totalArchived += archived.length;
      }

      if (archived.length && pass === 0) {
        for (const a of archived) console.log(`    archived: ${a.label}`);
        if (!DRY_RUN) {
          for (const batch of chunks(archived, BATCH)) {
            try {
              const { tx, feeStroops } = await footprintTx(kp, batch.map((k) => k.key), true);
              const hash = await sendAndWait(tx, kp);
              totalFee += feeStroops;
              console.log(`    restored ${batch.length} entries tx=${hash} fee=${feeStroops} stroops`);
            } catch (e) {
              console.log(`    restore failed: ${String(e.message).slice(0, 200)}`);
            }
          }
          continue; // re-read and bump what came back
        }
      }

      if (!toBump.length) break;
      if (DRY_RUN) {
        for (const b of toBump) {
          const until = ttls.get(b.key.toXDR('base64'));
          console.log(`    would bump ${b.label}: remaining=${until - latestLedger}`);
        }
        totalBumped += toBump.length;
        break;
      }
      for (const batch of chunks(toBump, BATCH)) {
        const { tx, feeStroops } = await footprintTx(kp, batch.map((k) => k.key), false);
        const hash = await sendAndWait(tx, kp);
        totalFee += feeStroops;
        totalBumped += batch.length;
        console.log(`    bumped ${batch.length} entries tx=${hash} fee=${feeStroops} stroops`);
      }
      // verify after-state once
      const after = await readTtls(toBump.map((k) => k.key));
      const afterRemaining = toBump.map(
        (k) => (after.ttls.get(k.key.toXDR('base64')) ?? after.latestLedger) - after.latestLedger,
      );
      console.log(
        `    after: remaining min=${Math.min(...afterRemaining)} max=${Math.max(...afterRemaining)} (latestLedger=${after.latestLedger})`,
      );
      break;
    }
  }

  console.log(
    `\nDone. bumped=${totalBumped} skipped(long-lived)=${totalSkipped} archived/missing=${totalArchived} ` +
      `total fee=${totalFee} stroops (${Number(totalFee) / 10_000_000} testnet XLM)${DRY_RUN ? ' [dry run, nothing sent]' : ''}`,
  );
}

// Run only when invoked directly, so tests/proof scripts can import
// footprintTx / readTtls / planPass without triggering a keeper run.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('ttl-keeper failed:', e.message);
    process.exit(1);
  });
}

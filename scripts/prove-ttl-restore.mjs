// TTL restore proof: what can and cannot be proven live today.
//
// Natural archive+restore of our own entry is infeasible in one
// sitting: testnet min_persistent_ttl is 120,960 ledgers (~7 days)
// and ExtendFootprintTtl cannot shrink a TTL (proven live below on
// a sacrificial contract). So this script:
//   1. reads the live state-archival network config,
//   2. deploys a sacrificial Cuota instance + pool, records the
//      fresh-entry TTL, and submits ExtendFootprintTtl(extendTo=100)
//      to prove TTLs cannot be shortened into archival,
//   3. leaves the sacrificial entries at minimum TTL as a canary:
//      after their liveUntil ledger (~7 days) the keeper restore
//      path can be proven with a real submission,
//   4. simulates the keeper's RestoreFootprint construction against
//      a genuinely archived testnet entry (a public archival canary
//      planted by another project; simulation only, never submitted,
//      their experiment is not mutated), comparing the old read-only
//      footprint (silent no-op) with the fixed read-write footprint
//      (real rent quote), plus extend-on-archived and
//      never-existed error shapes.
// Writes prep/proof-ttl-restore.json. Sponsor key (simulation source
// only) is read from app/.env.local and never printed.
import * as S from '@stellar/stellar-sdk';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { footprintTx, instanceKey, readTtls, planPass } from './ttl-keeper.mjs';

const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const CURRENT = 'CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E';
const ADAPTER = 'CALSSBVQM37XP4W6UTOZAZLBYVHA3YOZBS2UKV2JITBFE65VLOC7LXPS';
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const USDC_SAC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
// Public archival canary from https://fluxora-website.vercel.app/limitations/
// (planted ledger 4,097,334, archives after 4,218,293). Simulation only.
const ARCHIVED_CANARY = 'CB4XJYNXQ62TCXI3GKCVBWADTSTFWYL3ZLYS3MKYPWRANOSADRZG4A7N';

const proof = {
  network: 'testnet',
  feature: 'ttl-restore',
  startedAt: new Date().toISOString(),
  rows: [],
  txs: {},
  provenLive: [],
  provenBySimulation: [],
  notProven: [],
};
const row = (name, ok, detail = '') => {
  proof.rows.push({ name, ok, detail });
  console.log(ok ? 'PASS' : 'FAIL', name, detail);
  if (!ok) throw new Error(name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const addr = (pk) => new S.Address(pk).toScVal();

function sponsorKeypair() {
  let secret = process.env.SPONSOR_SECRET;
  if (!secret) {
    for (const line of readFileSync(new URL('../app/.env.local', import.meta.url), 'utf8').split('\n')) {
      const m = line.match(/^SPONSOR_SECRET=(.*)$/);
      if (m) secret = m[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  if (!secret) throw new Error('SPONSOR_SECRET not found');
  return S.Keypair.fromSecret(secret);
}

async function sendAssembled(kp, tx) {
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error('sim: ' + sim.error);
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  assembled.sign(kp);
  const sent = await rpc.sendTransaction(assembled);
  if (sent.status === 'ERROR') throw new Error('send ' + JSON.stringify(sent.errorResult));
  let got;
  for (let i = 0; i < 60; i++) {
    got = await rpc.getTransaction(sent.hash);
    if (got.status !== 'NOT_FOUND') break;
    await sleep(2000);
  }
  if (got.status !== 'SUCCESS') throw new Error('tx ' + sent.hash + ' ' + got.status);
  return { hash: sent.hash, returnValue: got.returnValue, ledger: got.ledger };
}

async function buildTx(kp, op, sorobanData) {
  const acct = await rpc.getAccount(kp.publicKey());
  const b = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(op)
    .setTimeout(180);
  if (sorobanData) b.setSorobanData(sorobanData);
  return b.build();
}

// --- 1. live archival config ---
{
  const key = S.xdr.LedgerKey.configSetting(
    new S.xdr.LedgerKeyConfigSetting({
      configSettingId: S.xdr.ConfigSettingId.configSettingStateArchival,
    }),
  );
  const res = await rpc.getLedgerEntries(key);
  const cfg = res.entries[0].val.configSetting.stateArchivalSettings;
  proof.networkConfig = {
    latestLedger: res.latestLedger,
    maxEntryTtl: cfg.maxEntryTtl,
    minTemporaryTtl: cfg.minTemporaryTtl,
    minPersistentTtl: cfg.minPersistentTtl,
  };
  row('min_persistent_ttl read live', cfg.minPersistentTtl === 120960, String(cfg.minPersistentTtl));
  proof.archiveWait = {
    minPersistentTtlLedgers: cfg.minPersistentTtl,
    approxDaysAt5sPerLedger: (cfg.minPersistentTtl * 5) / 86400,
    feasibleWithin30Min: false,
    note: 'Temporary entries (min 720 ledgers) are deleted, not archived, so they cannot prove RestoreFootprint either.',
  };
}

// --- 2. sacrificial contract + pool at minimum TTL ---
const sacrificial = S.Keypair.random();
proof.sacrificialWallet = sacrificial.publicKey();
{
  const res = await fetch(`https://friendbot.stellar.org/?addr=${sacrificial.publicKey()}`);
  if (!res.ok) throw new Error('friendbot failed');
}
let sacrificialId;
{
  const inst = await rpc.getLedgerEntries(instanceKey(CURRENT));
  const wasmHash = Buffer.from(
    String(inst.entries[0].val.contractData.val.instance.executable.wasmHash),
    'hex',
  );
  const tx = await buildTx(
    sacrificial,
    S.Operation.createCustomContract({
      address: new S.Address(sacrificial.publicKey()),
      wasmHash,
      salt: randomBytes(32),
      constructorArgs: [addr(ADAPTER), addr(USDC_SAC)],
    }),
  );
  const r = await sendAssembled(sacrificial, tx);
  proof.txs.deploy_sacrificial = r.hash;
  sacrificialId = S.Address.fromScVal(r.returnValue).toString();
  proof.sacrificialContractId = sacrificialId;
  row('sacrificial contract deployed (shared wasm, own instance)', true, sacrificialId);
}
{
  const now = Math.floor(Date.now() / 1000);
  const tx = await buildTx(
    sacrificial,
    new S.Contract(sacrificialId).call(
      'create_pool',
      addr(sacrificial.publicKey()),
      addr(S.Keypair.random().publicKey()), // beneficiary != organizer
      addr(TOKEN),
      S.nativeToScVal('TTL restore canary', { type: 'string' }),
      S.nativeToScVal(10_000_000n, { type: 'i128' }),
      S.nativeToScVal(BigInt(now + 86400), { type: 'u64' }),
      S.nativeToScVal(createHash('sha256').update('TTL-CANARY').digest(), { type: 'bytes' }),
    ),
  );
  const r = await sendAssembled(sacrificial, tx);
  proof.txs.create_pool = r.hash;
  row('sacrificial pool created', Number(S.scValToNative(r.returnValue)) === 0);
}
const poolKey = S.xdr.LedgerKey.contractData(
  new S.xdr.LedgerKeyContractData({
    contract: new S.Address(sacrificialId).toScAddress(),
    key: S.nativeToScVal(['Pool', 0n], { type: ['symbol', 'u64'] }),
    durability: S.xdr.ContractDataDurability.persistent,
  }),
);
const sacrificialKeys = [
  { key: instanceKey(sacrificialId), label: 'instance' },
  { key: poolKey, label: 'pool 0' },
];
async function sacrificialTtls() {
  const { ttls, latestLedger } = await readTtls(sacrificialKeys.map((k) => k.key));
  return {
    latestLedger,
    entries: sacrificialKeys.map((k) => {
      const until = ttls.get(k.key.toXDR('base64'));
      return { label: k.label, liveUntilLedgerSeq: until, remaining: until - latestLedger };
    }),
  };
}
proof.sacrificialFreshTtl = await sacrificialTtls();
for (const e of proof.sacrificialFreshTtl.entries) {
  row(
    `fresh ${e.label} TTL is the network minimum`,
    Math.abs(e.remaining - proof.networkConfig.minPersistentTtl) <= 5,
    `remaining=${e.remaining} liveUntil=${e.liveUntilLedgerSeq}`,
  );
}
proof.provenLive.push(
  'Fresh persistent entries (instance + Pool) start at min_persistent_ttl = 120,960 ledgers; no shorter TTL is available at creation.',
);

// --- 3. ExtendFootprintTtl cannot shrink TTL into archival ---
{
  const before = await sacrificialTtls();
  const tx = await buildTx(
    sacrificial,
    S.Operation.extendFootprintTtl({ extendTo: 100 }),
    new S.SorobanDataBuilder().setReadOnly(sacrificialKeys.map((k) => k.key)).build(),
  );
  const r = await sendAssembled(sacrificial, tx);
  proof.txs.extend_to_100 = r.hash;
  const after = await sacrificialTtls();
  proof.extendTo100 = { before, after };
  const unchanged = before.entries.every(
    (e, i) => e.liveUntilLedgerSeq === after.entries[i].liveUntilLedgerSeq,
  );
  row('ExtendFootprintTtl(extendTo=100) submitted live, liveUntil unchanged', unchanged,
    after.entries.map((e) => `${e.label}=${e.liveUntilLedgerSeq}`).join(' '));
  proof.provenLive.push(
    'ExtendFootprintTtl with extendTo=100 on fresh entries succeeds on-chain but does not shorten liveUntil; archival cannot be forced early.',
  );
  proof.canary = {
    contractId: sacrificialId,
    archiveAfterLedger: Math.max(...after.entries.map((e) => e.liveUntilLedgerSeq)),
    approxArchiveAt: new Date(Date.now() + 120960 * 5000).toISOString(),
    note: 'Left un-bumped at minimum TTL. After archiveAfterLedger, run the keeper restore against this contract for a genuine submitted RestoreFootprint proof (expected roughly 7 days after startedAt).',
  };
}

// --- 4. keeper restore construction vs genuinely archived entry (simulation only) ---
const sponsor = sponsorKeypair();
proof.sponsor = sponsor.publicKey().slice(0, 8) + '…';
const canaryKey = instanceKey(ARCHIVED_CANARY);
{
  const res = await rpc.getLedgerEntries(canaryKey);
  const e = res.entries[0];
  proof.archivedEntry = {
    contractId: ARCHIVED_CANARY,
    source: 'https://fluxora-website.vercel.app/limitations/',
    latestLedger: res.latestLedger,
    rpcReturnedEntry: Boolean(e),
    liveUntilLedgerSeq: e?.liveUntilLedgerSeq,
    lastModifiedLedgerSeq: e?.lastModifiedLedgerSeq,
    submittedRestore: false,
    note: 'Third-party public canary; simulation only, entry not mutated.',
  };
  row('archived entry returned by RPC with liveUntilLedgerSeq = 0',
    Boolean(e) && e.liveUntilLedgerSeq === 0, `latest=${res.latestLedger}`);
  const { ttls, latestLedger } = await readTtls([canaryKey]);
  const plan = planPass([{ key: canaryKey, label: 'canary instance' }], ttls, latestLedger);
  row('keeper readTtls + planPass classify it archived', plan.archived.length === 1);
  proof.provenLive.push(
    'RPC returns archived entries with liveUntilLedgerSeq = 0 (not absent); keeper now classifies that as archived.',
  );
}
async function simulateOnly(label, build) {
  try {
    const { sim, feeStroops } = await build();
    const out = {
      label,
      simulationError: null,
      minResourceFee: sim.minResourceFee ?? null,
      restorePreambleFee: sim.restorePreamble?.minResourceFee ?? null,
      assembledFeeStroops: feeStroops?.toString() ?? null,
    };
    console.log('SIM', label, JSON.stringify(out));
    return out;
  } catch (e) {
    const out = { label, simulationError: String(e.message).slice(0, 300) };
    console.log('SIM', label, JSON.stringify(out));
    return out;
  }
}
proof.simulations = [];
// Old keeper construction: restore with read-only footprint.
proof.simulations.push(
  await simulateOnly('legacy restore, read-only footprint, archived entry', async () => {
    const tx = await buildTx(
      sponsor,
      S.Operation.restoreFootprint({}),
      new S.SorobanDataBuilder().setReadOnly([canaryKey]).build(),
    );
    const sim = await rpc.simulateTransaction(tx);
    if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    return { sim };
  }),
);
// Fixed keeper construction, via the keeper's own footprintTx.
proof.simulations.push(
  await simulateOnly('keeper restore, read-write footprint, archived entry', () =>
    footprintTx(sponsor, [canaryKey], true),
  ),
);
// Keeper extend on archived entry must be refused (restorePreamble).
proof.simulations.push(
  await simulateOnly('keeper extend, archived entry (must refuse)', () =>
    footprintTx(sponsor, [canaryKey], false),
  ),
);
// Never-existed key: restore error shape.
{
  const neverKey = S.xdr.LedgerKey.contractData(
    new S.xdr.LedgerKeyContractData({
      contract: new S.Address(CURRENT).toScAddress(),
      key: S.nativeToScVal(['Pool', 9999n], { type: ['symbol', 'u64'] }),
      durability: S.xdr.ContractDataDurability.persistent,
    }),
  );
  proof.simulations.push(
    await simulateOnly('keeper restore, never-existed Pool(9999) key', () =>
      footprintTx(sponsor, [neverKey], true),
    ),
  );
}
// Control: restore simulation on a live entry (sacrificial instance).
proof.simulations.push(
  await simulateOnly('keeper restore, live sacrificial instance (control)', () =>
    footprintTx(sponsor, [instanceKey(sacrificialId)], true),
  ),
);
const [legacy, fixed, extendArchived, never, liveControl] = proof.simulations;
row('legacy read-only restore simulates as cheap no-op',
  !legacy.simulationError && Number(legacy.minResourceFee) < 10_000, legacy.minResourceFee);
row('fixed read-write restore simulates with real rent fee',
  !fixed.simulationError && Number(fixed.minResourceFee) > 10_000, fixed.minResourceFee);
row('keeper extend on archived entry refused via restorePreamble',
  /restorePreamble/.test(extendArchived.simulationError ?? ''));
row('never-existed restore error shape documented',
  /Missing entry to restore/.test(never.simulationError ?? ''));
row('live-entry restore control simulates as no-op',
  !liveControl.simulationError && Number(liveControl.minResourceFee) < 10_000,
  liveControl.minResourceFee);
proof.provenBySimulation.push(
  'Keeper RestoreFootprint construction (read-write footprint) simulates successfully against a genuinely archived testnet entry with a real rent fee; the previous read-only construction was a silent no-op.',
  'ExtendFootprintTtl on an archived entry simulates with a restorePreamble; keeper now refuses to assemble it.',
  'RestoreFootprint on a never-existed key fails simulation with "Missing entry to restore for key ...".',
);
proof.notProven.push(
  'A submitted RestoreFootprint transaction: no Cuota-owned archived entry exists (all 102 keeper-tracked keys live at proof time), natural archival of the sacrificial canary needs ~7 days, and the only genuinely archived entry available belongs to another project and was not mutated. The canary planted here makes the submitted proof possible after its liveUntil ledger.',
);
proof.unitTest = {
  file: 'scripts/ttl-keeper.test.mjs',
  command: 'node --test scripts/ttl-keeper.test.mjs',
  covers: 'mocked RPC archived (liveUntil=0) -> restore read-write -> live low TTL -> bump read-only; absent/long-lived classification; restorePreamble refusal; restore sim error propagation',
};
proof.keeperFixes = [
  'footprintTx: RestoreFootprint keys go in the read-write footprint (was read-only = no-op).',
  'readTtls: liveUntilLedgerSeq = 0 treated as archived (was read as expired-live and sent to extend).',
  'footprintTx: extend simulation carrying restorePreamble is refused instead of assembled into a doomed tx.',
  'planPass extracted as pure function; keeper exports footprintTx/readTtls/planPass/instanceKey and only runs main when invoked directly.',
];

writeFileSync(new URL('../prep/proof-ttl-restore.json', import.meta.url), JSON.stringify(proof, null, 2) + '\n');
console.log('\nwrote prep/proof-ttl-restore.json');
console.log('canary archives after ledger', proof.canary.archiveAfterLedger);

// Cuota scenario stress test round 2 (2026-12-16): regression-first, then
// realistic use cases. Live site APIs + testnet contract, fresh wallets.
// Usage: CUOTA_BASE=https://getcuota.vercel.app node scenarios.mjs
import * as S from '@stellar/stellar-sdk';
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';

const BASE = process.env.CUOTA_BASE ?? 'https://getcuota.vercel.app';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
const CONTRACT = 'CCU7FMRR5VNOX6Z3PA6UXBHJHH7ISHP3LIMXLBUESY2GSDMZD3UNRFLW';
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const U = 10_000_000n;
const rows = [];
const signers = {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
function row(id, type, name, ok, detail = '', txs = []) {
  rows.push({ id, type, name, ok, detail, txs });
  console.log(ok ? 'PASS' : 'FAIL', id, name, detail);
}
function persona(name) { const k = S.Keypair.random(); signers[k.publicKey()] = k; return k; }
const addr = pk => new S.Address(pk).toScVal();
const i128 = n => S.nativeToScVal(BigInt(n), { type: 'i128' });
const u64 = n => S.nativeToScVal(BigInt(n), { type: 'u64' });
const str = s => S.nativeToScVal(s, { type: 'string' });
const bytes = b => S.nativeToScVal(b, { type: 'bytes' });
const sha = t => createHash('sha256').update(t).digest();
const code = () => { const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; const b = randomBytes(12); const c = [...b].map(x => a[x % a.length]).join(''); return `${c.slice(0,4)}-${c.slice(4,8)}-${c.slice(8)}`; };
const now = () => Math.floor(Date.now() / 1000);
const usdc = n => BigInt(Math.round(n * 1e7));

async function post(path, body) {
  for (let i = 0; i < 8; i++) {
    const r = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.status !== 429) return { status: r.status, body: j };
    console.log('rate limited on', path, 'waiting 20s'); await sleep(20_000);
  }
  throw new Error('rate limit stuck ' + path);
}
async function fundDemo(k) {
  let r = await post('/api/demo/fund', { address: k.publicKey() });
  if (r.body.needsTrustline) {
    const acct = await horizon.loadAccount(k.publicKey());
    const tx = new S.TransactionBuilder(acct, { fee: '10000', networkPassphrase: PASS })
      .addOperation(S.Operation.changeTrust({ asset: new S.Asset('USDC', r.body.assetIssuer) })).setTimeout(180).build();
    tx.sign(k); await horizon.submitTransaction(tx);
    r = await post('/api/demo/fund', { address: k.publicKey() });
  }
  if (!r.body.ok) throw new Error('fund ' + JSON.stringify(r.body));
}
async function build(sourceKp, method, args) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(new S.Contract(CONTRACT).call(method, ...args)).setTimeout(300).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) return { failed: true, error: sim.error };
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  const latest = await rpc.getLatestLedger();
  for (const op of assembled.operations) if (op.auth) for (let i = 0; i < op.auth.length; i++) {
    const cred = op.auth[i].credentials;
    if (cred?.type === 'sorobanCredentialsAddress') {
      const who = S.Address.fromScAddress(cred.address.address).toString();
      if (signers[who]) op.auth[i] = await S.authorizeEntry(op.auth[i], signers[who], latest.sequence + 200, PASS);
    }
  }
  assembled.sign(sourceKp);
  return { tx: assembled, sim };
}
async function invoke(sourceKp, method, args) {
  const b = await build(sourceKp, method, args);
  if (b.failed) throw new Error(method + ': ' + b.error.slice(0, 200));
  const sent = await rpc.sendTransaction(b.tx);
  if (sent.status === 'ERROR') throw new Error(method + ' send ERROR');
  let got;
  for (let i = 0; i < 45; i++) { got = await rpc.getTransaction(sent.hash); if (got.status !== 'NOT_FOUND') break; await sleep(2000); }
  if (got.status !== 'SUCCESS') throw new Error(method + ' ' + got.status);
  return { hash: sent.hash, ret: got.returnValue ? S.scValToNative(got.returnValue) : null };
}
async function simFails(sourceKp, method, args, errNum) {
  const b = await build(sourceKp, method, args);
  return b.failed && new RegExp('#' + errNum + '\\b').test(b.error);
}
async function getPool(id, sourceKp) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '100', networkPassphrase: PASS })
    .addOperation(new S.Contract(CONTRACT).call('get_pool', u64(id))).setTimeout(60).build();
  const sim = await rpc.simulateTransaction(tx);
  return S.scValToNative(sim.result.retval);
}
async function tokenBal(pub, sourceKp) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '100', networkPassphrase: PASS })
    .addOperation(new S.Contract(TOKEN).call('balance', addr(pub))).setTimeout(60).build();
  const sim = await rpc.simulateTransaction(tx);
  return S.scValToNative(sim.result.retval);
}
async function createPool(org, ben, title, target, deadline, cd) {
  const r = await invoke(org, 'create_pool', [addr(org.publicKey()), addr(ben.publicKey()), addr(TOKEN), str(title), i128(usdc(target)), u64(deadline), bytes(sha(cd))]);
  return { id: Number(r.ret), hash: r.hash };
}
const contribute = (k, id, amt) => invoke(k, 'contribute', [u64(id), addr(k.publicKey()), i128(usdc(amt))]);
const fundMatch = (k, id, amt, thr, dl) => invoke(k, 'fund_match', [u64(id), addr(k.publicKey()), i128(usdc(amt)), i128(usdc(thr)), u64(dl)]);
async function sponsorOnboard(poolId, cd, benKp) {
  const status = await fetch(`${BASE}/api/sponsor/onboard`).then(x => x.json());
  const sponsorAcct = await horizon.loadAccount(status.sponsorAddress);
  const sandwich = new S.TransactionBuilder(sponsorAcct, { fee: '10000', networkPassphrase: PASS })
    .addOperation(S.Operation.beginSponsoringFutureReserves({ sponsoredId: benKp.publicKey() }))
    .addOperation(S.Operation.createAccount({ destination: benKp.publicKey(), startingBalance: '0' }))
    .addOperation(S.Operation.changeTrust({ asset: new S.Asset('USDC', status.assetIssuer), source: benKp.publicKey() }))
    .addOperation(S.Operation.endSponsoringFutureReserves({ source: benKp.publicKey() }))
    .setTimeout(300).build();
  sandwich.sign(benKp);
  return post('/api/sponsor/onboard', { poolId, claimCode: cd, signedXdr: sandwich.toXDR() });
}
async function sponsorClaim(poolId, cd, benKp) {
  const b = await build(benKp, 'claim', [u64(poolId), addr(benKp.publicKey()), bytes(Buffer.from(cd.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{4})(.{4})(.{4})/, '$1-$2-$3')))]);
  if (b.failed) return { status: 0, body: { error: b.error } };
  return post('/api/sponsor/claim', { poolId, claimCode: cd, signedInnerXdr: b.tx.toXDR() });
}
const xlmBal = async pub => { const a = await horizon.loadAccount(pub).catch(() => null); return a ? a.balances.find(b => b.asset_type === 'native')?.balance : null; };

// Deadline scenarios rerun with controlled timing (round 1 overran them).
const org = persona(); const sib = [persona(), persona()]; const uncle = persona();
const friends = [persona(), persona()]; const mates = [persona(),persona(),persona(),persona(),persona(),persona()];
for (const k of [org, ...sib, uncle, ...friends, ...mates]) await fundDemo(k);
console.log('funded');
const t0 = now();
const benW = persona(), benC = persona(), benH = persona(), benM = persona();
const codeW = code(), codeC = code(), codeH = code(), codeM = code();
const wedding = await createPool(org, benW, 'Wedding contribution', 80, t0 + 170, codeW);
await contribute(friends[0], wedding.id, 50); await contribute(friends[1], wedding.id, 30);
const levy = await createPool(org, benC, 'Classmates event levy', 120, t0 + 170, codeC);
for (let i = 0; i < mates.length; i++) await contribute(mates[i], levy.id, 5 + i);
const hosp = await createPool(org, benH, 'Hospital deposit urgent', 70, t0 + 230, codeH);
await contribute(sib[0], hosp.id, 40);
const matchPool = await createPool(org, benM, 'Match missed by one', 100, t0 + 170, codeM);
await fundMatch(uncle, matchPool.id, 40, 60, t0 + 160);
await contribute(sib[1], matchPool.id, 59);
console.log('staged at', now() - t0, 's; waiting for hospital last minute');
while (now() < t0 + 200) await sleep(10000);
const hospLast = await contribute(sib[1], hosp.id, 30);
console.log('hospital met at', now() - t0, 's, deadline', 230);
while (now() < t0 + 245) await sleep(8000);
const hospLate = await simFails(sib[0], 'contribute', [u64(hosp.id), addr(sib[0].publicKey()), i128(usdc(5))], 7);
await sponsorOnboard(hosp.id, codeH, benH);
const claimH = await sponsorClaim(hosp.id, codeH, benH);
await sleep(5000);
const balH = await tokenBal(benH.publicKey(), org);
row('U5','use-case','Hospital deposit urgent, target met at last minute', hospLate && claimH.body.ok && balH === usdc(70), `final 30 landed ~30s before deadline, claimed 70, late extra #7`, [hosp.hash, hospLast.hash, claimH.body.txHash].filter(Boolean));
row('U11c','use-case','Contribute after deadline rejected', hospLate, 'hospital pool');
await sponsorOnboard(wedding.id, codeW, benW);
const claimW = await sponsorClaim(wedding.id, codeW, benW);
await sleep(5000);
const balW = await tokenBal(benW.publicKey(), org);
row('U4','use-case','Wedding, claim after deadline, target met in time', claimW.body.ok && balW === usdc(80), 'claimed 80 after deadline', [wedding.hash, claimW.body.txHash].filter(Boolean));
const refundTxs = []; let refundSum = 0n;
for (const m of mates) { const r = await invoke(org, 'refund', [u64(levy.id), addr(m.publicKey())]); refundSum += r.ret; refundTxs.push(r.hash); }
const refundRepeat = await invoke(org, 'refund', [u64(levy.id), addr(mates[0].publicKey())]);
row('U3','use-case','Classmates levy many small, missed, all refunded', refundSum === usdc(45) && refundRepeat.ret === 0n, '6 refunded 45 total, repeat 0', refundTxs);
row('R9','regression','Idempotent refunds', refundRepeat.ret === 0n, 'repeat pays 0');
const mr = await invoke(org, 'match_refund', [u64(matchPool.id)]);
const mr2 = await invoke(org, 'match_refund', [u64(matchPool.id)]);
row('U8b','use-case','Match missed by 1, matcher refunded idempotently', mr.ret === usdc(40) && mr2.ret === 0n, 'refund 40, repeat 0', [mr.hash, mr2.hash]);
const failed = rows.filter(r => !r.ok);
writeFileSync(new URL('../prep/proof-scenarios-deadlines.json', import.meta.url), JSON.stringify({ base: BASE, contract: CONTRACT, finishedAt: new Date().toISOString(), rows }, null, 2));
console.log(`${rows.length - failed.length}/${rows.length} deadline rows passed`);

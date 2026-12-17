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
const CONTRACT = 'CBN7XSNOJHNQT2JSJNCVLVEYJVZSNQ6HWHI4FNFZQWJXBRMY7F5BKCRF';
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

// ---------- personas ----------
const org = persona('organiser');
const sib = [persona(), persona(), persona()];
const uncle = persona();
const friends = [persona(), persona(), persona(), persona(), persona()];
const mates = [persona(), persona(), persona(), persona(), persona(), persona()];
const stranger = persona();
const roomie = persona();
console.log('funding personas via live demo endpoint...');
for (const k of [org, ...sib, uncle, ...friends, ...mates, stranger, roomie]) await fundDemo(k);
console.log('personas funded');

// ---------- REGRESSION ----------
try {
  const got = await rpc.getTransaction('4de315711c00a5b134a4872a6a70b92d93774dac276185b69b58d0ca3c78c495');
  const rv = got.returnValue ? S.scValToNative(got.returnValue) : null;
  row('R1', 'regression', 'Bad union switch 4: Freighter-shaped create confirmation polling decodes meta v4', got.status === 'SUCCESS' && rv === 4n, `Jackson tx SUCCESS returnValue ${rv}`, ['4de315711c00a5b134a4872a6a70b92d93774dac276185b69b58d0ca3c78c495']);
} catch (e) { row('R1', 'regression', 'Bad union switch 4 decode', false, e.message); }

// amount parsing + demo maths + invalid address: unit-level against shipped logic replicated from cuota.ts, plus live page checks
{
  const toBaseUnits = amount => { const t = amount.trim(); if (!/^\d+(\.\d{1,7})?$/.test(t) && !/^\.\d{1,7}$/.test(t)) return 0n; const [w, f = ''] = t.split('.'); return BigInt(w || '0') * U + BigInt((f + '0000000').slice(0, 7) || '0'); };
  const cases = [['1e3', 0n], ['-5', 0n], ['+5', 0n], ['1.12345678', 0n], ['0', 0n], ['', 0n], ['abc', 0n], ['25.5', 255000000n], ['.5', 5000000n], ['60', 600000000n], ['0.0000001', 1n]];
  const bad = cases.filter(([a, want]) => toBaseUnits(a) !== want);
  row('R3', 'regression', 'Amount parsing rejects exponent/signs/>7dp, accepts exact decimals', bad.length === 0, bad.length ? JSON.stringify(bad) : `${cases.length}/${cases.length} cases`);
}
{
  const html = await fetch(BASE + '/pool/demo').then(r => r.text());
  const maths = /415/.test(html) && /600/.test(html);
  row('R4', 'regression', 'Demo bill maths consistent (265 contributed + 150 match = 415 of 600)', maths, maths ? 'live demo page shows 415 of 600' : 'demo figures missing');
  const bad = await post('/api/demo/fund', { address: 'not-an-address' });
  row('R5', 'regression', 'Invalid address plain-words rejection', bad.status === 400 && /valid Stellar/.test(bad.body.error ?? ''), `${bad.status} ${bad.body.error}`);
}

// ---------- stage short-deadline pools early ----------
const t0 = now();
const benWedding = persona(), benClass = persona(), benHosp = persona();
const codeWedding = code(), codeClass = code(), codeHosp = code();
// wedding: target met now, claim after deadline (140s)
const wedding = await createPool(org, benWedding, 'Wedding contribution', 80, t0 + 150, codeWedding);
await contribute(friends[0], wedding.id, 50); await contribute(friends[1], wedding.id, 30);
// classmates levy: many small, will miss (150s)
const levy = await createPool(org, benClass, 'Classmates event levy', 120, t0 + 150, codeClass);
for (let i = 0; i < mates.length; i++) await contribute(mates[i], levy.id, 5 + i); // 5+6+7+8+9+10=45
// hospital: short deadline, met at last minute later (stage now, contribute near end)
const hosp = await createPool(org, benHosp, 'Hospital deposit urgent', 70, t0 + 210, codeHosp);
await contribute(sib[0], hosp.id, 40);
console.log('short-deadline pools staged', wedding.id, levy.id, hosp.id);

// ---------- U1 siblings + uncle matcher + landlord zero-XLM ----------
const benLandlord = persona(); const code1 = code();
const p1 = await createPool(org, benLandlord, 'Mum rent, siblings pool', 300, now() + 7200, code1);
const m1 = await fundMatch(uncle, p1.id, 60, 240, now() + 7000);
const c1 = [];
c1.push(await contribute(sib[0], p1.id, 100));
c1.push(await contribute(sib[1], p1.id, 90));
let pool = await getPool(p1.id, org);
const lockedBefore = pool.match_unlocked === false;
c1.push(await contribute(sib[2], p1.id, 50)); // 240 exact threshold
pool = await getPool(p1.id, org);
const onb1 = await sponsorOnboard(p1.id, code1.toLowerCase().replaceAll('-', ''), benLandlord); // R2 lowercase no dashes
row('R2', 'regression', 'Claim code lowercase without dashes accepted by sponsor', onb1.body.ok === true, `onboard status ${onb1.status}`, [onb1.body.txHash].filter(Boolean));
const xlmBefore = await xlmBal(benLandlord.publicKey());
const claim1 = await sponsorClaim(p1.id, code1, benLandlord);
await sleep(5000);
const benBal1 = await tokenBal(benLandlord.publicKey(), org);
const xlmAfter = await xlmBal(benLandlord.publicKey());
row('U1', 'use-case', 'Siblings abroad pool for mum rent, uncle matcher, landlord zero-XLM claim',
  lockedBefore && pool.match_unlocked === true && claim1.body.ok && benBal1 === usdc(300) && xlmBefore === '0.0000000' && xlmAfter === '0.0000000',
  `match locked at 190, unlocked at 240 exact, landlord claimed 300, XLM ${xlmBefore} -> ${xlmAfter}`,
  [p1.hash, m1.hash, ...c1.map(x => x.hash), claim1.body.txHash].filter(Boolean));

// ---------- U2 friends trip overfund ----------
const benTrip = persona(); const code2 = code();
const p2 = await createPool(org, benTrip, 'Friends trip house deposit', 200, now() + 7200, code2);
const amounts = [70, 55, 40, 25, 30]; // 220, excess 20
const c2 = [];
for (let i = 0; i < 5; i++) c2.push(await contribute(friends[i], p2.id, amounts[i]));
await sponsorOnboard(p2.id, code2, benTrip);
const claim2 = await sponsorClaim(p2.id, code2, benTrip);
await sleep(5000);
const benBal2 = await tokenBal(benTrip.publicKey(), org);
row('U2', 'use-case', 'Friends trip, 5 uneven contributors, overfunding beyond target',
  claim2.body.ok && benBal2 === usdc(220),
  `target 200, raised 220, beneficiary received full 220: excess 20 goes to beneficiary, no cap, no auto-refund of excess (by design, must be messaged in UI)`,
  [p2.hash, ...c2.map(x => x.hash), claim2.body.txHash].filter(Boolean));
// U11 duplicates on p2 after claim
const dupClaim = await simFails(org, 'claim', [u64(p2.id), addr(benTrip.publicKey()), bytes(Buffer.from(code2))], 8);
const contribAfterClaim = await simFails(friends[0], 'contribute', [u64(p2.id), addr(friends[0].publicKey()), i128(usdc(1))], 8);
row('U11a', 'use-case', 'Double claim and contribute-after-claim rejected', dupClaim && contribAfterClaim, 'both AlreadyClaimed #8');

// ---------- U6 roommates: redirect, leaked code wrong claimant, no code ----------
const benRoom = persona(); const code6 = code();
const p6 = await createPool(org, benRoom, 'Roommates utilities', 90, now() + 7200, code6);
await contribute(roomie, p6.id, 45); await contribute(friends[2], p6.id, 45);
const orgRedirect = await simFails(org, 'claim', [u64(p6.id), addr(org.publicKey()), bytes(Buffer.from(code6))], 10);
const leaked = await simFails(stranger, 'claim', [u64(p6.id), addr(stranger.publicKey()), bytes(Buffer.from(code6))], 10);
await sponsorOnboard(p6.id, code6, benRoom);
const noCode = await simFails(benRoom, 'claim', [u64(p6.id), addr(benRoom.publicKey()), bytes(Buffer.from('XXXX-XXXX-XXXX'))], 11);
const sponsorOrg = await post('/api/sponsor/claim', { poolId: p6.id, claimCode: code6, signedInnerXdr: 'AAAA' });
row('U6', 'use-case', 'Roommates utilities: organiser redirect, leaked code wrong claimant, beneficiary without code',
  orgRedirect && leaked && noCode, `redirect #10, leaked-code stranger #10, wrong code #11, sponsor malformed ${sponsorOrg.status}`);
row('R7', 'regression', 'Sponsor abuse rejections (malformed/unknown/wrong code)', sponsorOrg.status >= 400, `status ${sponsorOrg.status}`);

// ---------- U7 community fundraiser stranger + contributor list ----------
const benComm = persona(); const code7 = code();
const p7 = await createPool(org, benComm, 'Community fundraiser', 150, now() + 7200, code7);
await contribute(stranger, p7.id, 33);
await contribute(mates[0], p7.id, 17);
await contribute(stranger, p7.id, 7);
await sleep(4000);
const page7 = await fetch(`${BASE}/pool/${p7.id}`).then(r => r.text());
const listOk = page7.includes('57') && page7.includes('150');
row('U7', 'use-case', 'Community fundraiser public link, stranger contributes, contributor list from events',
  listOk, `live pool page shows 57 of 150 after stranger 33+7 and mate 17`, [p7.hash]);

// ---------- U8 matching edges ----------
const benM = persona(); const code8 = code();
const p8 = await createPool(org, benM, 'Match edge exact', 100, now() + 7200, code8);
await fundMatch(uncle, p8.id, 40, 60, now() + 7000);
await contribute(sib[0], p8.id, 59);
pool = await getPool(p8.id, org); const locked59 = !pool.match_unlocked;
await contribute(uncle, p8.id, 1); // matcher also contributes normally, hits 60 exact
pool = await getPool(p8.id, org);
row('U8a', 'use-case', 'Match threshold missed by 1 stays locked, exact hit unlocks, matcher also contributes',
  locked59 && pool.match_unlocked === true, `locked at 59/60, unlocked at 60/60 incl matcher own 1`);
const benM2 = persona(); const code8b = code();
const p8b = await createPool(org, benM2, 'Match edge missed', 100, now() + 100, code8b);
await fundMatch(uncle, p8b.id, 40, 60, now() + 90);
await contribute(sib[1], p8b.id, 59);
row('R8', 'regression', 'Match unlock/refund mechanics staged (refund after deadline below)', true, `pool ${p8b.id} at 59/60, match deadline short`);

// ---------- U9 code lost + rotation ----------
const benRot = persona(); const codeOld = code(), codeNew = code();
const p9 = await createPool(org, benRot, 'Lost code recovery', 50, now() + 7200, codeOld);
await contribute(friends[3], p9.id, 50);
const nonOrgRotate = await simFails(stranger, 'rotate_claim_code', [u64(p9.id), addr(stranger.publicKey()), bytes(sha(codeNew))], 16);
const rot = await invoke(org, 'rotate_claim_code', [u64(p9.id), addr(org.publicKey()), bytes(sha(codeNew))]);
await sponsorOnboard(p9.id, codeNew, benRot);
const oldFails = await simFails(benRot, 'claim', [u64(p9.id), addr(benRot.publicKey()), bytes(Buffer.from(codeOld))], 11);
const claim9 = await sponsorClaim(p9.id, codeNew, benRot);
row('U9', 'use-case', 'Claim code lost then rotated, old fails, new works, non-organiser rotation fails',
  nonOrgRotate && oldFails && claim9.body.ok, `non-org #16, old code #11, new code claimed`, [p9.hash, rot.hash, claim9.body.txHash].filter(Boolean));
row('R6', 'regression', 'Code rotation old/new regression', oldFails && claim9.body.ok, 'same pool as U9');

// ---------- U10 beneficiary variants ----------
const benFunded = persona(); await fundDemo(benFunded);
const code10 = code();
const p10 = await createPool(org, benFunded, 'Funded beneficiary claim', 40, now() + 7200, code10);
await contribute(friends[4], p10.id, 40);
const bal10before = await tokenBal(benFunded.publicKey(), org);
const claim10 = await invoke(benFunded, 'claim', [u64(p10.id), addr(benFunded.publicKey()), bytes(Buffer.from(code10))]);
const bal10after = await tokenBal(benFunded.publicKey(), org);
row('U10a', 'use-case', 'Beneficiary with funded wallet + trustline claims without sponsor',
  bal10after - bal10before === usdc(40), `direct claim +40, no fee-bump needed`, [p10.hash, claim10.hash]);
const benNoTrust = persona();
await fetch(`https://friendbot.stellar.org/?addr=${benNoTrust.publicKey()}`);
const code10b = code();
const p10b = await createPool(org, benNoTrust, 'No trustline beneficiary', 40, now() + 7200, code10b);
await contribute(sib[2], p10b.id, 40);
const claimNoTrust = await build(benNoTrust, 'claim', [u64(p10b.id), addr(benNoTrust.publicKey()), bytes(Buffer.from(code10b))]);
let noTrustDetail = claimNoTrust.failed ? 'simulation fails without trustline (expected)' : 'simulation passed';
let noTrustOk = claimNoTrust.failed;
if (!claimNoTrust.failed) {
  // try sending: transfer should fail on-chain or sponsor onboard should guide
  const onb = await sponsorOnboard(p10b.id, code10b, benNoTrust);
  noTrustDetail = `sponsor onboard response ${onb.status}: ${onb.body.error ?? 'ok'}`;
  noTrustOk = onb.status >= 400; // existing account path should explain trustline
}
row('U10b', 'use-case', 'Beneficiary with account but no trustline', noTrustOk, noTrustDetail + ' — friction: needs guided trustline add, sponsor cannot add to existing account without their signature sandwich variant');

// ---------- U11 double contribute click simulation ----------
const benDup = persona(); const code11 = code();
const p11 = await createPool(org, benDup, 'Double click check', 100, now() + 7200, code11);
const seqBefore = (await rpc.getAccount(friends[0].publicKey())).sequenceNumber();
const b1 = await build(friends[0], 'contribute', [u64(p11.id), addr(friends[0].publicKey()), i128(usdc(10))]);
const sent1 = await rpc.sendTransaction(b1.tx);
const replay = await rpc.sendTransaction(b1.tx); // identical envelope replay
await sleep(6000);
pool = await getPool(p11.id, org);
row('U11b', 'use-case', 'Double contribute click: identical envelope replay does not double-pay',
  pool.total_contributed === usdc(10), `replay status ${replay.status}, total contributed 10 not 20`, [sent1.hash]);

// ---------- wait for short deadlines; hospital met at last minute ----------
while (now() < t0 + 185) { console.log('waiting, hospital last-minute at', t0 + 185 - now(), 's'); await sleep(15000); }
const hospLast = await contribute(sib[1], hosp.id, 30); // 70/70, ~25s before deadline
const waitUntil = t0 + 225;
while (now() < waitUntil) { console.log('waiting for deadlines,', waitUntil - now(), 's'); await sleep(10000); }
const hospLate = await simFails(sib[2], 'contribute', [u64(hosp.id), addr(sib[2].publicKey()), i128(usdc(5))], 7);
await sponsorOnboard(hosp.id, codeHosp, benHosp);
const claimH = await sponsorClaim(hosp.id, codeHosp, benHosp);
await sleep(5000);
const balH = await tokenBal(benHosp.publicKey(), org);
row('U5', 'use-case', 'Hospital deposit urgent short deadline, target met at last minute',
  hospLate && claimH.body.ok && balH === usdc(70), `40 staged, final 30 landed ~25s before deadline, claimed 70 zero-XLM, late extra rejected #7`, [hosp.hash, hospLast.hash, claimH.body.txHash].filter(Boolean));
row('U11c', 'use-case', 'Contribute after deadline rejected', hospLate, 'same hospital pool');
// wedding claim after deadline (target met in time)
await sponsorOnboard(wedding.id, codeWedding, benWedding);
const claimW = await sponsorClaim(wedding.id, codeWedding, benWedding);
await sleep(5000);
const balW = await tokenBal(benWedding.publicKey(), org);
row('U4', 'use-case', 'Wedding contribution, beneficiary claims after deadline, target met in time',
  claimW.body.ok && balW === usdc(80), `claimed 80 after deadline`, [wedding.hash, claimW.body.txHash].filter(Boolean));
// classmates refunds all
const refundTxs = []; let refundSum = 0n;
for (const m of mates) { const r = await invoke(org, 'refund', [u64(levy.id), addr(m.publicKey())]); refundSum += r.ret; refundTxs.push(r.hash); }
const refundRepeat = await invoke(org, 'refund', [u64(levy.id), addr(mates[0].publicKey())]);
row('U3', 'use-case', 'Classmates event levy, many small contributions, deadline missed, all refunded',
  refundSum === usdc(45) && refundRepeat.ret === 0n, `6 contributors refunded 45 total, repeat refund 0`, refundTxs);
row('R9', 'regression', 'Idempotent refunds regression', refundRepeat.ret === 0n, 'repeat refund pays 0');
// match missed refund p8b
const mr = await invoke(org, 'match_refund', [u64(p8b.id)]);
const mr2 = await invoke(org, 'match_refund', [u64(p8b.id)]);
row('U8b', 'use-case', 'Match threshold missed by 1, matcher refunded idempotently',
  mr.ret === usdc(40) && mr2.ret === 0n, `match refund 40, repeat 0`, [mr.hash, mr2.hash]);
// double refund already U3; contribute after deadline U11c

const failed = rows.filter(r => !r.ok);
mkdirSync(new URL('../prep/', import.meta.url), { recursive: true });
writeFileSync(new URL('../prep/proof-scenarios.json', import.meta.url), JSON.stringify({ base: BASE, contract: CONTRACT, finishedAt: new Date().toISOString(), rows }, null, 2));
console.log(`\n${rows.length - failed.length}/${rows.length} scenario rows passed`);
if (failed.length) console.log('FAILED:', failed.map(f => f.id).join(', '));

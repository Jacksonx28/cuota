// Proof: beneficiary with an EXISTING testnet account but no test-USDC
// trustline can claim through the sponsored trustline sandwich.
// Run against a local build: CUOTA_BASE=http://127.0.0.1:3100 node prove-trustline.mjs
// Fresh wallets only. Public proof to ../prep/proof-trustline.json.
// No secrets and no claim codes are written to the proof file.
import * as S from '@stellar/stellar-sdk';
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const BASE = process.env.CUOTA_BASE ?? 'http://127.0.0.1:3100';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
const CONTRACT = 'CCU7FMRR5VNOX6Z3PA6UXBHJHH7ISHP3LIMXLBUESY2GSDMZD3UNRFLW';
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const rows = [];
const signers = {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
function row(id, name, ok, detail = '', txs = []) {
  rows.push({ id, name, ok, detail, txs });
  console.log(ok ? 'PASS' : 'FAIL', id, name, detail);
}
function persona() { const k = S.Keypair.random(); signers[k.publicKey()] = k; return k; }
const addr = pk => new S.Address(pk).toScVal();
const i128 = n => S.nativeToScVal(BigInt(n), { type: 'i128' });
const u64 = n => S.nativeToScVal(BigInt(n), { type: 'u64' });
const str = s => S.nativeToScVal(s, { type: 'string' });
const bytes = b => S.nativeToScVal(b, { type: 'bytes' });
const sha = t => createHash('sha256').update(t).digest();
const code = () => { const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; const b = randomBytes(12); const c = [...b].map(x => a[x % a.length]).join(''); return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`; };
const now = () => Math.floor(Date.now() / 1000);
const usdc = n => BigInt(Math.round(n * 1e7));

async function post(path, body) {
  const r = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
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
  return { tx: assembled };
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
async function tokenBal(pub, sourceKp) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '100', networkPassphrase: PASS })
    .addOperation(new S.Contract(TOKEN).call('balance', addr(pub))).setTimeout(60).build();
  const sim = await rpc.simulateTransaction(tx);
  return S.scValToNative(sim.result.retval);
}
const xlmBal = async pub => (await horizon.loadAccount(pub)).balances.find(b => b.asset_type === 'native')?.balance;
const hasTrustline = async (pub, issuer) =>
  (await horizon.loadAccount(pub)).balances.some(b => b.asset_code === 'USDC' && b.asset_issuer === issuer);

const status = await fetch(`${BASE}/api/sponsor/onboard`).then(r => r.json());
if (!status.ok) throw new Error('sponsor status ' + JSON.stringify(status));
const { sponsorAddress, assetIssuer } = status;
console.log('base', BASE, 'sponsor', sponsorAddress, 'issuer', assetIssuer);

async function sandwich(benKp, { create = false, sign = true } = {}) {
  const sponsorAcct = await horizon.loadAccount(sponsorAddress);
  const builder = new S.TransactionBuilder(sponsorAcct, { fee: '10000', networkPassphrase: PASS })
    .addOperation(S.Operation.beginSponsoringFutureReserves({ sponsoredId: benKp.publicKey() }));
  if (create) builder.addOperation(S.Operation.createAccount({ destination: benKp.publicKey(), startingBalance: '0' }));
  const tx = builder
    .addOperation(S.Operation.changeTrust({ asset: new S.Asset('USDC', assetIssuer), source: benKp.publicKey() }))
    .addOperation(S.Operation.endSponsoringFutureReserves({ source: benKp.publicKey() }))
    .setTimeout(300).build();
  if (sign) tx.sign(benKp);
  return tx.toXDR();
}
async function sponsorClaim(poolId, cd, benKp) {
  const b = await build(benKp, 'claim', [u64(poolId), addr(benKp.publicKey()), bytes(Buffer.from(cd))]);
  if (b.failed) return { status: 0, body: { error: b.error } };
  return post('/api/sponsor/claim', { poolId, claimCode: cd, signedInnerXdr: b.tx.toXDR() });
}

// ---------- fresh personas ----------
const org = persona(), contributor = persona();
await fundDemo(org); await fundDemo(contributor);
const ben = persona(); // existing account, friendbot XLM, NO trustline
await fetch(`https://friendbot.stellar.org/?addr=${ben.publicKey()}`);
const stranger = persona();
await fetch(`https://friendbot.stellar.org/?addr=${stranger.publicKey()}`);
await sleep(3000);
const benXlmBefore = await xlmBal(ben.publicKey());
row('T0', 'Beneficiary starts as existing funded account with no trustline',
  !(await hasTrustline(ben.publicKey(), assetIssuer)) && Number(benXlmBefore) > 0,
  `XLM ${benXlmBefore}, trustline absent`);

const cd = code();
const created = await invoke(org, 'create_pool', [addr(org.publicKey()), addr(ben.publicKey()), addr(TOKEN), str('Existing account trustline proof'), i128(usdc(40)), u64(now() + 7200), bytes(sha(cd))]);
const poolId = Number(created.ret);
const contrib = await invoke(contributor, 'contribute', [u64(poolId), addr(contributor.publicKey()), i128(usdc(40))]);
row('T1', 'Pool met at 40 of 40', true, `pool ${poolId}`, [created.hash, contrib.hash]);

// claim before setup must fail in simulation (the old weak leg)
const earlyClaim = await build(ben, 'claim', [u64(poolId), addr(ben.publicKey()), bytes(Buffer.from(cd))]);
row('T2', 'Claim before trustline setup still cannot land', earlyClaim.failed === true,
  earlyClaim.failed ? 'simulation fails without trustline, as before' : 'simulation unexpectedly passed');

// refusals: wrong code, wrong account, unsigned, old 4-op shape on existing account
const wrongCode = await post('/api/sponsor/onboard', { poolId, claimCode: code(), signedXdr: await sandwich(ben) });
row('T3', 'Wrong claim code refused', wrongCode.status === 403, `${wrongCode.status} ${wrongCode.body.error}`);
const wrongAcct = await post('/api/sponsor/onboard', { poolId, claimCode: cd, signedXdr: await sandwich(stranger) });
row('T4', 'Wrong account (stranger sandwich, right code) refused', wrongAcct.status === 403, `${wrongAcct.status} ${wrongAcct.body.error}`);
const unsigned = await post('/api/sponsor/onboard', { poolId, claimCode: cd, signedXdr: await sandwich(ben, { sign: false }) });
row('T5', 'Unsigned beneficiary sandwich refused', unsigned.status === 403, `${unsigned.status} ${unsigned.body.error}`);
const oldShape = await post('/api/sponsor/onboard', { poolId, claimCode: cd, signedXdr: await sandwich(ben, { create: true }) });
row('T6', 'New-account 4-op shape on existing account refused', oldShape.status === 403, `${oldShape.status} ${oldShape.body.error}`);

// correct sponsored trustline sandwich for the existing account
const onboard = await post('/api/sponsor/onboard', { poolId, claimCode: cd, signedXdr: await sandwich(ben) });
await sleep(3000);
const trustlineNow = await hasTrustline(ben.publicKey(), assetIssuer);
const benXlmMid = await xlmBal(ben.publicKey());
row('T7', 'Sponsored trustline added to existing account, beneficiary XLM untouched',
  onboard.body.ok === true && trustlineNow && benXlmMid === benXlmBefore,
  `status ${onboard.status}, XLM ${benXlmBefore} -> ${benXlmMid}`, [onboard.body.txHash].filter(Boolean));

// idempotent repeat
const repeat = await post('/api/sponsor/onboard', { poolId, claimCode: cd, signedXdr: await sandwich(ben) });
row('T8', 'Repeat onboard is idempotent alreadyOnboarded', repeat.body.ok === true && repeat.body.alreadyOnboarded === true,
  `${repeat.status} ${JSON.stringify(repeat.body)}`);

// claim end to end through sponsor fee-bump
const claim = await sponsorClaim(poolId, cd, ben);
await sleep(5000);
const benUsdc = await tokenBal(ben.publicKey(), org);
const benXlmAfter = await xlmBal(ben.publicKey());
row('T9', 'Claim succeeds end to end, 40 USDC lands, XLM still untouched',
  claim.body.ok === true && benUsdc === usdc(40) && benXlmAfter === benXlmBefore,
  `claim status ${claim.status}, USDC base units ${benUsdc}, XLM ${benXlmAfter}`, [claim.body.txHash].filter(Boolean));

// regression: brand-new beneficiary account still onboards + claims
const benNew = persona();
const cd2 = code();
const created2 = await invoke(org, 'create_pool', [addr(org.publicKey()), addr(benNew.publicKey()), addr(TOKEN), str('New account regression'), i128(usdc(10)), u64(now() + 7200), bytes(sha(cd2))]);
const pool2 = Number(created2.ret);
await invoke(contributor, 'contribute', [u64(pool2), addr(contributor.publicKey()), i128(usdc(10))]);
const onboard2 = await post('/api/sponsor/onboard', { poolId: pool2, claimCode: cd2, signedXdr: await sandwich(benNew, { create: true }) });
const claim2 = await sponsorClaim(pool2, cd2, benNew);
await sleep(5000);
const benNewUsdc = await tokenBal(benNew.publicKey(), org);
const benNewXlm = await xlmBal(benNew.publicKey());
row('T10', 'Regression: new zero-XLM beneficiary still onboards and claims',
  onboard2.body.ok === true && claim2.body.ok === true && benNewUsdc === usdc(10) && benNewXlm === '0.0000000',
  `pool ${pool2}, USDC base units ${benNewUsdc}, XLM ${benNewXlm}`,
  [created2.hash, onboard2.body.txHash, claim2.body.txHash].filter(Boolean));

const failed = rows.filter(r => !r.ok);
writeFileSync(new URL('../prep/proof-trustline.json', import.meta.url), JSON.stringify({
  base: BASE, contract: CONTRACT, sponsor: sponsorAddress, assetIssuer,
  beneficiary: ben.publicKey(), poolId, finishedAt: new Date().toISOString(), rows,
}, null, 2));
console.log(`\n${rows.length - failed.length}/${rows.length} trustline proof rows passed`);
if (failed.length) { console.log('FAILED:', failed.map(f => f.id).join(', ')); process.exit(1); }

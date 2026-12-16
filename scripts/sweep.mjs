// Bug sweep 2026-12-16: edge cases as a real user, fresh wallets.
// Contract rejections via simulation, API abuse, page/OG checks.
// Usage: CUOTA_BASE=http://localhost:3200 node sweep.mjs
import * as S from '@stellar/stellar-sdk';
import { createHash } from 'node:crypto';
const BASE = process.env.CUOTA_BASE ?? 'http://localhost:3200';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
const CONTRACT = 'CAVUMRCNQ7NZW4UTQZG5L7QDQSFIQHSK2X6VTA43HUNH2YPCTP3HXLG3';
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const U = 10_000_000n;
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(ok ? 'PASS' : 'FAIL', name, detail); };
const addr = pk => new S.Address(pk).toScVal();
const i128 = n => S.nativeToScVal(n, { type: 'i128' });
const u64 = n => S.nativeToScVal(BigInt(n), { type: 'u64' });
const bytes = b => S.nativeToScVal(b, { type: 'bytes' });
const sha = t => createHash('sha256').update(t).digest();
const kp = { org: S.Keypair.random(), ben: S.Keypair.random(), con: S.Keypair.random() };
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
  return r.body.ok;
}
async function sim(sourceKp, method, args) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(new S.Contract(CONTRACT).call(method, ...args)).setTimeout(180).build();
  const s = await rpc.simulateTransaction(tx);
  return S.rpc.Api.isSimulationError(s) ? { failed: true, error: s.error } : { failed: false, tx, sim: s };
}
async function invoke(sourceKp, method, args) {
  const built = await sim(sourceKp, method, args);
  if (built.failed) throw new Error(method + ': ' + built.error);
  const assembled = S.rpc.assembleTransaction(built.tx, built.sim).build();
  const latest = await rpc.getLatestLedger();
  for (const op of assembled.operations) if (op.auth) for (let i = 0; i < op.auth.length; i++) {
    const cred = op.auth[i].credentials;
    if (cred?.type === 'sorobanCredentialsAddress') {
      const who = S.Address.fromScAddress(cred.address.address).toString();
      const signer = Object.values(kp).find(k => k.publicKey() === who);
      if (signer) op.auth[i] = await S.authorizeEntry(op.auth[i], signer, latest.sequence + 100, PASS);
    }
  }
  assembled.sign(sourceKp);
  const sent = await rpc.sendTransaction(assembled);
  let got;
  for (let i = 0; i < 40; i++) { got = await rpc.getTransaction(sent.hash); if (got.status !== 'NOT_FOUND') break; await new Promise(r => setTimeout(r, 2000)); }
  if (got.status !== 'SUCCESS') throw new Error(method + ' ' + got.status);
  return { hash: sent.hash, returnValue: got.returnValue };
}
const now = Math.floor(Date.now() / 1000);
const CODE = 'SWEE-P123-ABCD';
check('demo fund organiser', await fundDemo(kp.org));
check('demo fund contributor', await fundDemo(kp.con));
check('demo fund invalid address rejected', (await post('/api/demo/fund', { address: 'not-an-address' })).status === 400);
// create rejections
let r = await sim(kp.org, 'create_pool', [addr(kp.org.publicKey()), addr(kp.ben.publicKey()), addr(TOKEN), S.nativeToScVal('x', { type: 'string' }), i128(60n * U), u64(now - 10), bytes(sha(CODE))]);
check('past deadline rejected', r.failed && /#3/.test(r.error), r.error?.slice(0, 60));
r = await sim(kp.org, 'create_pool', [addr(kp.org.publicKey()), addr(kp.ben.publicKey()), addr(TOKEN), S.nativeToScVal('x', { type: 'string' }), i128(0n), u64(now + 3600), bytes(sha(CODE))]);
check('zero target rejected', r.failed && /#2/.test(r.error));
r = await sim(kp.org, 'create_pool', [addr(kp.org.publicKey()), addr(kp.org.publicKey()), addr(TOKEN), S.nativeToScVal('x', { type: 'string' }), i128(60n * U), u64(now + 3600), bytes(sha(CODE))]);
check('beneficiary==organiser rejected', r.failed && /#4/.test(r.error));
r = await sim(kp.org, 'create_pool', [addr(kp.org.publicKey()), addr(kp.ben.publicKey()), addr(TOKEN), S.nativeToScVal('x', { type: 'string' }), i128(60n * U), u64(now + 3600), bytes(Buffer.alloc(32))]);
check('zero claim hash rejected', r.failed && /#5/.test(r.error));
// happy pool, duplicate contributions sum
r = await invoke(kp.org, 'create_pool', [addr(kp.org.publicKey()), addr(kp.ben.publicKey()), addr(TOKEN), S.nativeToScVal('Sweep bill', { type: 'string' }), i128(60n * U), u64(now + 3600), bytes(sha(CODE))]);
const poolId = Number(S.scValToNative(r.returnValue));
check('create pool', Number.isInteger(poolId), 'pool ' + poolId);
await invoke(kp.con, 'contribute', [u64(poolId), addr(kp.con.publicKey()), i128(10n * U)]);
const dup = await invoke(kp.con, 'contribute', [u64(poolId), addr(kp.con.publicKey()), i128(10n * U)]);
check('duplicate contributions sum', S.scValToNative(dup.returnValue) === 20n * U);
r = await sim(kp.con, 'contribute', [u64(poolId), addr(kp.con.publicKey()), i128(0n)]);
check('zero contribution rejected', r.failed && /#6/.test(r.error));
r = await sim(kp.con, 'contribute', [u64(poolId), addr(kp.con.publicKey()), i128(-5n * U)]);
check('negative contribution rejected', r.failed && /#6/.test(r.error));
r = await sim(kp.org, 'claim', [u64(poolId), addr(kp.ben.publicKey()), bytes(Buffer.from(CODE))]);
check('claim before target rejected', r.failed && /#9/.test(r.error));
r = await sim(kp.org, 'refund', [u64(poolId), addr(kp.con.publicKey())]);
check('refund before deadline rejected', r.failed && /#12/.test(r.error));
r = await sim(kp.con, 'rotate_claim_code', [u64(poolId), addr(kp.con.publicKey()), bytes(sha('NEW1-CODE-2222'))]);
check('non-organiser rotate rejected', r.failed && /#16/.test(r.error));
// sponsor API abuse
check('sponsor claim malformed rejected', (await post('/api/sponsor/claim', {})).status === 400);
check('sponsor claim unknown pool 404', (await post('/api/sponsor/claim', { poolId: 999999, claimCode: CODE, signedInnerXdr: 'AAAA' })).status === 404);
check('sponsor onboard wrong code 403', (await post('/api/sponsor/onboard', { poolId, claimCode: 'WRONG-CODE-0000', signedXdr: 'AAAA' })).status === 403);
check('sponsor onboard code without dashes accepted past code check', (await post('/api/sponsor/onboard', { poolId, claimCode: CODE.replaceAll('-', '').toLowerCase(), signedXdr: 'AAAA' })).status !== 403);
// pages + OG
for (const path of ['/', '/create', '/pool/demo', '/pool/demo/receipt', '/pool/demo/claim', `/pool/${poolId}`, `/pool/${poolId}/receipt`, `/pool/${poolId}/claim`, '/pool/999999', '/pool/abc']) {
  const res = await fetch(BASE + path);
  const html = await res.text();
  check(`page ${path}`, res.status === 200 && html.length > 500, String(res.status));
  if (path === `/pool/${poolId}`) {
    check('pool OG title', /og:title/.test(html) && /Sweep bill/.test(html));
    check('pool OG image not localhost', !/og:image" content="http:\/\/localhost/.test(html));
  }
}
const failed = results.filter(x => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exit(1);

// Cuota backend back-test: fresh wallets end-to-end on testnet through
// the LIVE site APIs (demo fund, sponsor onboard, sponsor claim) plus
// direct contract invokes mirroring app/src/lib/tx.ts.
// Run: node scripts/backtest-e2e.mjs   (writes prep/proof-backtest.json)
import * as S from '@stellar/stellar-sdk';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const SITE = process.env.CUOTA_SITE ?? 'https://getcuota.vercel.app';
const CONTRACT = 'CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E';
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
const U = 10_000_000n;
const proof = { network: 'testnet', feature: 'backend-backtest', startedAt: new Date().toISOString(), site: SITE, contract: CONTRACT, rows: [], txs: {} };
let failures = 0;
const row = (name, ok, detail = '') => { proof.rows.push({ name, ok, detail }); console.log(ok ? 'PASS' : 'FAIL', name, detail); if (!ok) failures++; };
const addr = pk => new S.Address(pk).toScVal();
const i128 = n => S.nativeToScVal(BigInt(n) * U, { type: 'i128' });
const u64 = n => S.nativeToScVal(BigInt(n), { type: 'u64' });
const str = t => S.nativeToScVal(t, { type: 'string' });
const bytes = b => S.nativeToScVal(b, { type: 'bytes' });
const sha = t => createHash('sha256').update(t).digest();
const sleep = ms => new Promise(r => setTimeout(r, ms));

function addLeeway(builder) {
  const data = builder.sorobanData; if (!data) return builder;
  const { resources, resourceFee } = data;
  const bump = (v, m, f) => Math.min(0xffffffff, Math.ceil(v * m) + f);
  const nextFee = (resourceFee * 3n + 1n) / 2n + 100_000n;
  builder.setSorobanData(new S.SorobanDataBuilder(data)
    .setResources(bump(resources.instructions, 1.25, 100_000), bump(resources.diskReadBytes, 1.25, 4_096), bump(resources.writeBytes, 2, 8_192))
    .setResourceFee(nextFee).build());
  builder.baseFee = (BigInt(builder.baseFee) + (nextFee - resourceFee)).toString();
  return builder;
}

async function buildInvoke(kp, method, args) {
  const acct = await rpc.getAccount(kp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '100000', networkPassphrase: PASS })
    .addOperation(S.Operation.invokeContractFunction({ contract: CONTRACT, function: method, args }))
    .setTimeout(180).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(`sim ${method}: ${sim.error}`);
  return addLeeway(S.rpc.assembleTransaction(tx, sim)).build();
}
async function invoke(kp, method, args, label) {
  const tx = await buildInvoke(kp, method, args);
  tx.sign(kp);
  const sent = await rpc.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error(`send ${method}: ${JSON.stringify(sent.errorResult)}`);
  for (let i = 0; i < 30; i++) {
    await sleep(2000);
    const got = await rpc.getTransaction(sent.hash);
    if (got.status === 'SUCCESS') { if (label) proof.txs[label] = sent.hash; return { hash: sent.hash, ret: got.returnValue ? S.scValToNative(got.returnValue) : undefined }; }
    if (got.status === 'FAILED') throw new Error(`onchain fail ${method} ${sent.hash}`);
  }
  throw new Error(`timeout ${method}`);
}
async function read(method, args) {
  const acct = await rpc.getAccount(kp.organizer.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '100000', networkPassphrase: PASS })
    .addOperation(S.Operation.invokeContractFunction({ contract: CONTRACT, function: method, args }))
    .setTimeout(60).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(`read ${method}: ${sim.error}`);
  return S.scValToNative(sim.result.retval);
}
async function api(path, body) {
  const res = await fetch(SITE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function demoFund(k) {
  let r = await api('/api/demo/fund', { address: k.publicKey() });
  if (!r.body.ok) throw new Error('demo fund: ' + JSON.stringify(r.body));
  if (r.body.needsTrustline) {
    const acct = await horizon.loadAccount(k.publicKey());
    const tx = new S.TransactionBuilder(acct, { fee: '10000', networkPassphrase: PASS })
      .addOperation(S.Operation.changeTrust({ asset: new S.Asset('USDC', r.body.assetIssuer) }))
      .setTimeout(180).build();
    tx.sign(k); await horizon.submitTransaction(tx);
    r = await api('/api/demo/fund', { address: k.publicKey() });
    if (!r.body.ok) throw new Error('demo fund 2: ' + JSON.stringify(r.body));
  }
  return r.body;
}
async function usdc(pk) {
  const a = await horizon.loadAccount(pk).catch(() => null); if (!a) return null;
  const b = a.balances.find(x => x.asset_code === 'USDC');
  return { usdc: b ? Number(b.balance) : 0, xlm: Number(a.balances.find(x => x.asset_type === 'native')?.balance ?? 0) };
}

const roles = ['organizer', 'alice', 'bob', 'matcher', 'beneficiary', 'carol'];
const kp = Object.fromEntries(roles.map(r => [r, S.Keypair.random()]));
proof.wallets = Object.fromEntries(roles.map(r => [r, kp[r].publicKey()]));
const now = () => Math.floor(Date.now() / 1000);
const CODE = 'BACK-TEST-2026', CODE2 = 'ROTA-TED0-2026';

try {
  for (const r of ['organizer', 'alice', 'bob', 'matcher', 'carol']) await demoFund(kp[r]);
  row('demo fund via live API x5 fresh wallets', true);

  // Pool A: match + cover + excess + rotate + zero-XLM claim
  const deadline = now() + 3600;
  const created = await invoke(kp.organizer, 'create_pool',
    [addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN), str('Backtest bill'), i128(100), u64(deadline), bytes(sha(CODE))], 'createA');
  const poolA = Number(created.ret);
  row('create pool', Number.isInteger(poolA), `pool ${poolA} ${created.hash}`);

  await invoke(kp.matcher, 'fund_match', [u64(poolA), addr(kp.matcher.publicKey()), i128(40), i128(60), u64(deadline)], 'matchA');
  row('fund match 40 unlock at 60', true);
  await invoke(kp.alice, 'contribute', [u64(poolA), addr(kp.alice.publicKey()), i128(30)], 'contribAlice');
  row('contribute 30', true);
  await invoke(kp.bob, 'contribute_for', [u64(poolA), addr(kp.bob.publicKey()), addr(kp.carol.publicKey()), str('carol'), i128(30)], 'coverBob');
  let eff = await read('effective_total', [u64(poolA)]);
  row('cover 30 + match unlock = 100 effective', eff === 100n * U, `eff ${eff / U}`);
  await invoke(kp.alice, 'contribute', [u64(poolA), addr(kp.alice.publicKey()), i128(20)], 'contribExcess');
  eff = await read('effective_total', [u64(poolA)]);
  row('overfund to 120', eff === 120n * U, `eff ${eff / U}`);

  await invoke(kp.organizer, 'rotate_claim_code', [u64(poolA), addr(kp.organizer.publicKey()), bytes(sha(CODE2))], 'rotate');
  row('rotate claim code', true);

  // Beneficiary: no account at all -> sponsor onboard (0 XLM) -> sponsor claim
  const status = await fetch(`${SITE}/api/sponsor/onboard?poolId=${poolA}`).then(r => r.json());
  row('sponsor onboard GET', !!status.sponsorAddress && !!status.assetIssuer);
  const sponsorAcct = await horizon.loadAccount(status.sponsorAddress);
  const onboardTx = new S.TransactionBuilder(sponsorAcct, { fee: '10000', networkPassphrase: PASS })
    .addOperation(S.Operation.beginSponsoringFutureReserves({ sponsoredId: kp.beneficiary.publicKey() }))
    .addOperation(S.Operation.createAccount({ destination: kp.beneficiary.publicKey(), startingBalance: '0' }))
    .addOperation(S.Operation.changeTrust({ asset: new S.Asset('USDC', status.assetIssuer), source: kp.beneficiary.publicKey() }))
    .addOperation(S.Operation.endSponsoringFutureReserves({ source: kp.beneficiary.publicKey() }))
    .setTimeout(180).build();
  onboardTx.sign(kp.beneficiary);
  let r = await api('/api/sponsor/onboard', { poolId: poolA, claimCode: CODE, signedXdr: onboardTx.toXDR(), contractId: CONTRACT });
  row('sponsor onboard rejects old code after rotate', r.status === 403, `status ${r.status}`);
  r = await api('/api/sponsor/onboard', { poolId: poolA, claimCode: CODE2, signedXdr: onboardTx.toXDR(), contractId: CONTRACT });
  row('sponsor onboard zero-XLM beneficiary', r.body.ok === true, JSON.stringify(r.body).slice(0, 120));
  proof.txs.onboard = r.body.txHash;
  let bal = await usdc(kp.beneficiary.publicKey());
  row('beneficiary at 0 XLM pre-claim', bal.xlm === 0, `xlm ${bal.xlm}`);

  const claimTx = await buildInvoke(kp.beneficiary, 'claim', [u64(poolA), addr(kp.beneficiary.publicKey()), bytes(Buffer.from(CODE2, 'utf8'))]);
  claimTx.sign(kp.beneficiary);
  r = await api('/api/sponsor/claim', { poolId: poolA, claimCode: CODE2, signedInnerXdr: claimTx.toXDR(), contractId: CONTRACT });
  row('sponsor claim fee-bump', r.body.ok === true, JSON.stringify(r.body).slice(0, 120));
  proof.txs.claim = r.body.txHash;
  await sleep(3000);
  bal = await usdc(kp.beneficiary.publicKey());
  row('beneficiary received exactly target 100, still 0 XLM', bal.usdc === 100 && bal.xlm === 0, `usdc ${bal.usdc} xlm ${bal.xlm}`);

  const aliceBefore = (await usdc(kp.alice.publicKey())).usdc;
  const ex1 = await invoke(kp.organizer, 'excess_refund', [u64(poolA), addr(kp.alice.publicKey())], 'excessAlice');
  const ex2 = await invoke(kp.organizer, 'excess_refund', [u64(poolA), addr(kp.bob.publicKey())], 'excessBob');
  const ex3 = await invoke(kp.organizer, 'excess_refund', [u64(poolA), addr(kp.matcher.publicKey())], 'excessMatcher');
  const exSum = [ex1, ex2, ex3].reduce((a, x) => a + Number(x.ret) / 1e7, 0);
  row('excess refunds sum to 20 pro-rata', Math.abs(exSum - 20) < 1e-6, `sum ${exSum} alice ${Number(ex1.ret) / 1e7} bob ${Number(ex2.ret) / 1e7} matcher ${Number(ex3.ret) / 1e7}`);
  const exAgain = await invoke(kp.organizer, 'excess_refund', [u64(poolA), addr(kp.alice.publicKey())]);
  row('excess refund idempotent (0)', Number(exAgain.ret) === 0);
  row('alice balance rose by excess share', Math.abs((await usdc(kp.alice.publicKey())).usdc - aliceBefore - Number(ex1.ret) / 1e7) < 1e-6);

  // Pool B: missed deadline refund + match refund
  const short = now() + 75;
  const cB = await invoke(kp.organizer, 'create_pool',
    [addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN), str('Backtest missed'), i128(100), u64(short), bytes(sha(CODE))], 'createB');
  const poolB = Number(cB.ret);
  await invoke(kp.matcher, 'fund_match', [u64(poolB), addr(kp.matcher.publicKey()), i128(10), i128(50), u64(short)], 'matchB');
  await invoke(kp.alice, 'contribute', [u64(poolB), addr(kp.alice.publicKey()), i128(10)], 'contribB');
  row('missed pool setup', true, `pool ${poolB} waiting for deadline`);
  while (now() <= short + 2) await sleep(5000);
  const ref = await invoke(kp.bob, 'refund', [u64(poolB), addr(kp.alice.publicKey())], 'refundB');
  row('missed refund 10 triggered by third party', Number(ref.ret) === 10 * 1e7);
  const ref2 = await invoke(kp.bob, 'refund', [u64(poolB), addr(kp.alice.publicKey())]);
  row('refund idempotent (0)', Number(ref2.ret) === 0);
  const mref = await invoke(kp.bob, 'match_refund', [u64(poolB)], 'matchRefundB');
  row('match refund 10', Number(mref.ret) === 10 * 1e7);

  // Pool C: cancel refund
  const cC = await invoke(kp.organizer, 'create_pool',
    [addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN), str('Backtest cancel'), i128(100), u64(now() + 3600), bytes(sha(CODE))], 'createC');
  const poolC = Number(cC.ret);
  await invoke(kp.alice, 'contribute', [u64(poolC), addr(kp.alice.publicKey()), i128(15)], 'contribC');
  await invoke(kp.organizer, 'cancel_pool', [u64(poolC), addr(kp.organizer.publicKey())], 'cancelC');
  const cref = await invoke(kp.bob, 'refund', [u64(poolC), addr(kp.alice.publicKey())], 'refundC');
  row('cancel then refund 15', Number(cref.ret) === 15 * 1e7, `pool ${poolC}`);

  // Pool D: withdrawal with vote waiver
  const cD = await invoke(kp.organizer, 'create_pool',
    [addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN), str('Backtest exit'), i128(100), u64(now() + 3600), bytes(sha(CODE))], 'createD');
  const poolD = Number(cD.ret);
  await invoke(kp.alice, 'contribute', [u64(poolD), addr(kp.alice.publicKey()), i128(10)], 'contribD1');
  await invoke(kp.bob, 'contribute', [u64(poolD), addr(kp.bob.publicKey()), i128(10)], 'contribD2');
  await invoke(kp.alice, 'request_withdrawal', [u64(poolD), addr(kp.alice.publicKey())], 'reqWithdraw');
  await invoke(kp.bob, 'approve_withdrawal', [u64(poolD), addr(kp.alice.publicKey()), addr(kp.bob.publicKey())], 'approveWithdraw');
  const wd = await invoke(kp.alice, 'withdraw', [u64(poolD), addr(kp.alice.publicKey())], 'withdraw');
  row('withdrawal after vote waiver 10', Number(wd.ret) === 10 * 1e7, `pool ${poolD}`);
} catch (e) {
  row('e2e aborted', false, e.message);
}
proof.finishedAt = new Date().toISOString();
proof.failures = failures;
writeFileSync(new URL('../prep/proof-backtest.json', import.meta.url), JSON.stringify(proof, null, 2));
console.log(`\n${proof.rows.filter(r => r.ok).length}/${proof.rows.length} passed`);
process.exit(failures ? 1 : 0);

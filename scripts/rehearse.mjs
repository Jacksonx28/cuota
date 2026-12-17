// Cuota Phase 2 rehearsal: full lifecycle through the app HTTP endpoints
// (demo funding, sponsor onboarding, sponsor fee-bump claim) plus the same
// Soroban invoke path the UI uses. Fresh testnet keys; beneficiary starts
// with no account and 0 XLM. Public proof to ../prep/proof-phase2.json,
// secrets to ../.secrets/phase2.json (gitignored).
import * as S from '@stellar/stellar-sdk';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';

const BASE = process.env.CUOTA_BASE ?? 'http://localhost:3100';
const RPC = 'https://soroban-testnet.stellar.org';
const HORIZON = 'https://horizon-testnet.stellar.org';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server(RPC);
const horizon = new S.Horizon.Server(HORIZON);
const U = 10_000_000n;
const CONTRACT = 'CBN7XSNOJHNQT2JSJNCVLVEYJVZSNQ6HWHI4FNFZQWJXBRMY7F5BKCRF';
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const proof = { network: 'testnet', phase: 2, startedAt: new Date().toISOString(), contractId: CONTRACT, tokenId: TOKEN, txs: {}, checks: {} };
const log = (...a) => console.log(...a);

async function post(path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

// Mirror of the UI demo-wallet funding flow.
async function fundDemo(kp) {
  let r = await post('/api/demo/fund', { address: kp.publicKey() });
  if (!r.body.ok) throw new Error('demo fund: ' + JSON.stringify(r.body));
  if (r.body.needsTrustline) {
    const acct = await horizon.loadAccount(kp.publicKey());
    const tx = new S.TransactionBuilder(acct, { fee: '10000', networkPassphrase: PASS })
      .addOperation(S.Operation.changeTrust({ asset: new S.Asset('USDC', r.body.assetIssuer) }))
      .setTimeout(180).build();
    tx.sign(kp);
    await horizon.submitTransaction(tx);
    r = await post('/api/demo/fund', { address: kp.publicKey() });
    if (!r.body.ok) throw new Error('demo fund 2: ' + JSON.stringify(r.body));
  }
  return r.body.txHash;
}

async function buildInvoke(sourceKp, method, args, signersByPub) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const contract = new S.Contract(CONTRACT);
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(contract.call(method, ...args)).setTimeout(180).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) return { failed: true, error: sim.error };
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  const latest = await rpc.getLatestLedger();
  for (const op of assembled.operations) {
    if (!op.auth) continue;
    for (let i = 0; i < op.auth.length; i++) {
      const cred = op.auth[i].credentials;
      if (!cred || cred === 'source_account' || !cred.address) continue;
      const addr = cred.address.address;
      const kp = signersByPub[addr];
      if (kp) op.auth[i] = await S.authorizeEntry(op.auth[i], kp, latest.sequence + 100, PASS);
    }
  }
  assembled.sign(sourceKp);
  return { tx: assembled, simReturn: sim.result?.retval };
}

async function invoke(sourceKp, method, args, signersByPub, opts = {}) {
  const built = await buildInvoke(sourceKp, method, args, signersByPub);
  if (built.failed) {
    if (opts.expectFail) { log(`  expected failure (${method}):`, built.error.slice(0, 140)); return built; }
    throw new Error(`simulate ${method}: ${built.error}`);
  }
  const sent = await rpc.sendTransaction(built.tx);
  if (sent.status === 'ERROR') throw new Error(`send ${method}`);
  let got;
  for (let i = 0; i < 40; i++) {
    got = await rpc.getTransaction(sent.hash);
    if (got.status !== 'NOT_FOUND') break;
    await new Promise(r => setTimeout(r, 2000));
  }
  if (got.status !== 'SUCCESS') throw new Error(`tx ${method} ${sent.hash}: ${got.status}`);
  return { hash: sent.hash, returnValue: got.returnValue };
}

const addr = pk => new S.Address(pk).toScVal();
const i128 = n => S.nativeToScVal(n, { type: 'i128' });
const u64 = n => S.nativeToScVal(BigInt(n), { type: 'u64' });
async function tokenBalance(pub, sourceKp) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '100', networkPassphrase: PASS })
    .addOperation(new S.Contract(TOKEN).call('balance', addr(pub))).setTimeout(30).build();
  const sim = await rpc.simulateTransaction(tx);
  return S.scValToNative(sim.result.retval);
}

// --- fresh keys; beneficiary never friendbot-funded ---
const roles = ['organizer', 'contributor', 'contributor2', 'matcher', 'beneficiary'];
const kp = {}; for (const r of roles) kp[r] = S.Keypair.random();
mkdirSync(new URL('../.secrets/', import.meta.url), { recursive: true });
writeFileSync(new URL('../.secrets/phase2.json', import.meta.url),
  JSON.stringify(Object.fromEntries(roles.map(r => [r, kp[r].secret()])), null, 2), { mode: 0o600 });
proof.accounts = Object.fromEntries(roles.map(r => [r, kp[r].publicKey()]));
const signers = Object.fromEntries(roles.map(r => [kp[r].publicKey(), kp[r]]));
log('keys generated; beneficiary has no account yet');

for (const r of ['organizer', 'contributor', 'contributor2', 'matcher']) {
  proof.txs[`demo_fund_${r}`] = await fundDemo(kp[r]);
  log('demo-funded via HTTP endpoint:', r);
}
proof.checks.demoFundingViaHttp = true;

// --- pool: friends trip bill, target 60, match 20 unlocks at 40 ---
const now = Math.floor(Date.now() / 1000);
const code = 'ABCD-EFGH-' + randomBytes(2).toString('hex').toUpperCase();
let r = await invoke(kp.organizer, 'create_pool', [
  addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN),
  S.nativeToScVal('Friends trip house deposit', { type: 'string' }),
  i128(60n * U), u64(now + 3600),
  S.nativeToScVal(createHash('sha256').update(code).digest(), { type: 'bytes' }),
], signers);
proof.txs.create_pool = r.hash;
const poolId = Number(S.scValToNative(r.returnValue));
proof.poolId = poolId;
log('pool created:', poolId);

r = await invoke(kp.matcher, 'fund_match', [u64(poolId), addr(kp.matcher.publicKey()), i128(20n * U), i128(40n * U), u64(now + 3600)], signers);
proof.txs.fund_match = r.hash;
r = await invoke(kp.contributor, 'contribute', [u64(poolId), addr(kp.contributor.publicKey()), i128(25n * U)], signers);
proof.txs.contribute_1 = r.hash;
r = await invoke(kp.contributor2, 'contribute', [u64(poolId), addr(kp.contributor2.publicKey()), i128(15n * U)], signers);
proof.txs.contribute_2_unlocks_match = r.hash;
log('contributions 25 + 15, match should be unlocked');

// --- organizer claim attempt: simulation refuses, sponsor endpoint refuses ---
const orgBuilt = await buildInvoke(kp.organizer, 'claim',
  [u64(poolId), addr(kp.organizer.publicKey()), S.nativeToScVal(Buffer.from(code), { type: 'bytes' })], signers);
proof.checks.organizerClaimSimulationRejected = !!orgBuilt.failed;
log('organizer claim simulation rejected:', proof.checks.organizerClaimSimulationRejected);
// Even a hand-built signed organizer claim is refused by the sponsor.
{
  const acct = await rpc.getAccount(kp.organizer.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(new S.Contract(CONTRACT).call('claim', u64(poolId), addr(kp.organizer.publicKey()),
      S.nativeToScVal(Buffer.from(code), { type: 'bytes' }))).setTimeout(180).build();
  tx.sign(kp.organizer);
  const res = await post('/api/sponsor/claim', { poolId, claimCode: code, signedInnerXdr: tx.toXDR() });
  proof.checks.organizerClaimSponsorRefused = res.status === 403;
  proof.checks.organizerClaimSponsorMessage = res.body.error;
  log('sponsor refused organizer claim:', res.status, res.body.error);
}

// --- wrong code: sponsor refuses before chain ---
{
  const res = await post('/api/sponsor/claim', { poolId, claimCode: 'WRONG-CODE-0000', signedInnerXdr: 'AAAA' });
  proof.checks.wrongCodeSponsorRefused = res.status === 403;
  log('sponsor refused wrong code:', res.status, res.body.error);
}

// --- sponsor onboarding via HTTP: 0 XLM account + sponsored trustline ---
const status = await fetch(`${BASE}/api/sponsor/onboard`).then(x => x.json());
const sponsorAcct = await horizon.loadAccount(status.sponsorAddress);
const sandwich = new S.TransactionBuilder(sponsorAcct, { fee: '10000', networkPassphrase: PASS })
  .addOperation(S.Operation.beginSponsoringFutureReserves({ sponsoredId: kp.beneficiary.publicKey() }))
  .addOperation(S.Operation.createAccount({ destination: kp.beneficiary.publicKey(), startingBalance: '0' }))
  .addOperation(S.Operation.changeTrust({ asset: new S.Asset('USDC', status.assetIssuer), source: kp.beneficiary.publicKey() }))
  .addOperation(S.Operation.endSponsoringFutureReserves({ source: kp.beneficiary.publicKey() }))
  .setTimeout(180).build();
sandwich.sign(kp.beneficiary);
let res = await post('/api/sponsor/onboard', { poolId, claimCode: code, signedXdr: sandwich.toXDR() });
if (!res.body.ok) throw new Error('onboard: ' + JSON.stringify(res.body));
proof.txs.sponsored_onboarding_http = res.body.txHash;
{
  const a = await horizon.loadAccount(kp.beneficiary.publicKey());
  proof.beneficiaryBefore = { xlm: a.balances.find(b => b.asset_type === 'native')?.balance, numSponsored: a.num_sponsored };
}
log('beneficiary onboarded via HTTP, XLM:', proof.beneficiaryBefore.xlm);

// wrong-code claim simulation by beneficiary must fail
const wrongBuilt = await buildInvoke(kp.beneficiary, 'claim',
  [u64(poolId), addr(kp.beneficiary.publicKey()), S.nativeToScVal(Buffer.from('WRONG-CODE-0000'), { type: 'bytes' })], signers);
proof.checks.wrongCodeSimulationRejected = !!wrongBuilt.failed;
log('wrong code simulation rejected:', proof.checks.wrongCodeSimulationRejected);

// --- beneficiary claim via sponsor fee-bump HTTP endpoint ---
proof.beneficiaryTokenBefore = String(await tokenBalance(kp.beneficiary.publicKey(), kp.organizer));
const claimBuilt = await buildInvoke(kp.beneficiary, 'claim',
  [u64(poolId), addr(kp.beneficiary.publicKey()), S.nativeToScVal(Buffer.from(code), { type: 'bytes' })], signers);
if (claimBuilt.failed) throw new Error('claim build failed: ' + claimBuilt.error);
res = await post('/api/sponsor/claim', { poolId, claimCode: code, signedInnerXdr: claimBuilt.tx.toXDR() });
if (!res.body.ok) throw new Error('claim: ' + JSON.stringify(res.body));
proof.txs.claim_fee_bump_http = res.body.txHash;
await new Promise(r2 => setTimeout(r2, 6000));
proof.beneficiaryTokenAfter = String(await tokenBalance(kp.beneficiary.publicKey(), kp.organizer));
{
  const a = await horizon.loadAccount(kp.beneficiary.publicKey());
  proof.beneficiaryAfter = { xlm: a.balances.find(b => b.asset_type === 'native')?.balance };
}
log('claimed via HTTP fee-bump. token:', proof.beneficiaryTokenBefore, '->', proof.beneficiaryTokenAfter, 'XLM:', proof.beneficiaryAfter.xlm);

// --- missed pool refunds ---
const now2 = Math.floor(Date.now() / 1000);
const code2 = 'WXYZ-2345-' + randomBytes(2).toString('hex').toUpperCase();
r = await invoke(kp.organizer, 'create_pool', [
  addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN),
  S.nativeToScVal('Classmates event levy', { type: 'string' }),
  i128(100n * U), u64(now2 + 100),
  S.nativeToScVal(createHash('sha256').update(code2).digest(), { type: 'bytes' }),
], signers);
proof.txs.create_pool_missed = r.hash;
const pool2 = Number(S.scValToNative(r.returnValue));
proof.missedPoolId = pool2;
r = await invoke(kp.matcher, 'fund_match', [u64(pool2), addr(kp.matcher.publicKey()), i128(10n * U), i128(80n * U), u64(now2 + 90)], signers);
proof.txs.fund_match_missed = r.hash;
r = await invoke(kp.contributor, 'contribute', [u64(pool2), addr(kp.contributor.publicKey()), i128(5n * U)], signers);
proof.txs.contribute_missed = r.hash;
log('missed pool staged, waiting for deadline...');
await new Promise(r2 => setTimeout(r2, 115_000));
const balBefore = await tokenBalance(kp.contributor.publicKey(), kp.organizer);
r = await invoke(kp.organizer, 'refund', [u64(pool2), addr(kp.contributor.publicKey())], signers);
proof.txs.refund = r.hash;
proof.refundAmount = String(S.scValToNative(r.returnValue));
r = await invoke(kp.organizer, 'refund', [u64(pool2), addr(kp.contributor.publicKey())], signers);
proof.txs.refund_repeat_idempotent = r.hash;
proof.refundRepeatAmount = String(S.scValToNative(r.returnValue));
r = await invoke(kp.organizer, 'match_refund', [u64(pool2)], signers);
proof.txs.match_refund = r.hash;
proof.matchRefundAmount = String(S.scValToNative(r.returnValue));
const balAfter = await tokenBalance(kp.contributor.publicKey(), kp.organizer);
proof.contributorRefundDelta = String(balAfter - balBefore);
log('refunds:', proof.refundAmount, proof.refundRepeatAmount, proof.matchRefundAmount);

proof.finishedAt = new Date().toISOString();
writeFileSync(new URL('../prep/proof-phase2.json', import.meta.url), JSON.stringify(proof, null, 2));
log('PROOF WRITTEN prep/proof-phase2.json');
console.log(JSON.stringify(proof, null, 2));

// Cuota testnet proof: deploy, pool lifecycle, sponsored zero-XLM claim, refunds.
// Secrets go to ../.secrets/testnet.json (gitignored). Public proof to ../prep/proof.json
import * as S from '@stellar/stellar-sdk';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';

const RPC = 'https://soroban-testnet.stellar.org';
const HORIZON = 'https://horizon-testnet.stellar.org';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server(RPC);
const horizon = new S.Horizon.Server(HORIZON);
const U = 10_000_000n; // 7 decimals
const proof = { network: 'testnet', passphrase: PASS, startedAt: new Date().toISOString(), txs: {} };
const log = (...a) => console.log(...a);

async function friendbot(pub) {
  const r = await fetch(`https://friendbot.stellar.org/?addr=${pub}`);
  if (!r.ok) throw new Error(`friendbot ${r.status} for ${pub}`);
}
async function load(pub) { return horizon.loadAccount(pub); }
async function submitClassic(tx) {
  const res = await horizon.submitTransaction(tx);
  return res.hash;
}
async function classicTx(sourceKp, ops, signers) {
  const acct = await load(sourceKp.publicKey());
  const b = new S.TransactionBuilder(acct, { fee: '10000', networkPassphrase: PASS });
  for (const op of ops) b.addOperation(op);
  const tx = b.setTimeout(180).build();
  for (const kp of signers) tx.sign(kp);
  return submitClassic(tx);
}
// Soroban invoke: source pays fees; auth entries signed by matching keypairs.
async function invoke(sourceKp, contractId, method, args, signersByPub = {}, opts = {}) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const contract = new S.Contract(contractId);
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(contract.call(method, ...args)).setTimeout(180).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) {
    if (opts.expectFail) { log(`  expected failure (${method}):`, sim.error.slice(0, 160)); return { failed: true, error: sim.error }; }
    throw new Error(`simulate ${method}: ${sim.error}`);
  }
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  // sign auth entries
  const latest = await rpc.getLatestLedger();
  for (const op of assembled.operations) {
    if (op.auth) {
      for (let i = 0; i < op.auth.length; i++) {
        const entry = op.auth[i];
        const cred = entry.credentials;
        if (cred && cred !== 'source_account' && cred.address) {
          const addr = cred.address.address;
          const kp = signersByPub[addr];
          if (kp) op.auth[i] = await S.authorizeEntry(entry, kp, latest.sequence + 100, PASS);
        }
      }
    }
  }
  assembled.sign(sourceKp);
  if (opts.feeBumpBy) {
    const fb = S.TransactionBuilder.buildFeeBumpTransaction(opts.feeBumpBy.publicKey(), '2000000', assembled, PASS);
    fb.sign(opts.feeBumpBy);
    const hash = await submitClassic(fb);
    return { hash, returnValue: sim.result?.retval };
  }
  const sent = await rpc.sendTransaction(assembled);
  if (sent.status === 'ERROR') throw new Error(`send ${method}: ${JSON.stringify(sent.errorResult)}`);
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
async function tokenBalance(tokenId, pub, sourceKp) {
  const r = await invoke(sourceKp, tokenId, 'balance', [addr(pub)]);
  return S.scValToNative(r.returnValue);
}

// --- keys ---
const roles = ['organizer', 'contributor', 'contributor2', 'matcher', 'sponsor', 'issuer', 'beneficiary'];
const kp = {}; for (const r of roles) kp[r] = S.Keypair.random();
mkdirSync(new URL('../.secrets/', import.meta.url), { recursive: true });
writeFileSync(new URL('../.secrets/testnet.json', import.meta.url),
  JSON.stringify(Object.fromEntries(roles.map(r => [r, kp[r].secret()])), null, 2), { mode: 0o600 });
proof.accounts = Object.fromEntries(roles.map(r => [r, kp[r].publicKey()]));
log('accounts generated; beneficiary NOT friendbot-funded');
for (const r of roles.filter(r => r !== 'beneficiary')) await friendbot(kp[r].publicKey());
log('friendbot funded all but beneficiary');

// --- test token (classic asset + SAC), honestly labelled ---
const asset = new S.Asset('USDC', kp.issuer.publicKey());
proof.tokenNote = 'Test USDC-like asset issued by our testnet issuer, wrapped as SAC. Not Circle USDC.';
for (const r of ['contributor', 'contributor2', 'matcher']) {
  proof.txs[`trustline_${r}`] = await classicTx(kp[r], [S.Operation.changeTrust({ asset })], [kp[r]]);
  proof.txs[`issue_${r}`] = await classicTx(kp.issuer,
    [S.Operation.payment({ destination: kp[r].publicKey(), asset, amount: '500' })], [kp.issuer]);
}
{
  const acct = await rpc.getAccount(kp.organizer.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(S.Operation.createStellarAssetContract({ asset })).setTimeout(180).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error('SAC sim: ' + sim.error);
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  assembled.sign(kp.organizer);
  const sent = await rpc.sendTransaction(assembled);
  let got; for (let i = 0; i < 40; i++) { got = await rpc.getTransaction(sent.hash); if (got.status !== 'NOT_FOUND') break; await new Promise(r => setTimeout(r, 2000)); }
  proof.txs.deploy_token_sac = sent.hash;
  proof.tokenId = S.Address.fromScVal(got.returnValue).toString();
}
log('token SAC', proof.tokenId);

// --- deploy cuota ---
const wasm = readFileSync(new URL('../contracts/target/wasm32v1-none/release/cuota.wasm', import.meta.url));
let wasmHash;
{
  const acct = await rpc.getAccount(kp.organizer.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(S.Operation.uploadContractWasm({ wasm })).setTimeout(180).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error('upload sim: ' + sim.error);
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  assembled.sign(kp.organizer);
  const sent = await rpc.sendTransaction(assembled);
  let got; for (let i = 0; i < 40; i++) { got = await rpc.getTransaction(sent.hash); if (got.status !== 'NOT_FOUND') break; await new Promise(r => setTimeout(r, 2000)); }
  if (got.status !== 'SUCCESS') throw new Error('upload ' + got.status);
  proof.txs.upload_wasm = sent.hash;
  wasmHash = S.scValToNative(got.returnValue);
}
{
  const acct = await rpc.getAccount(kp.organizer.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(S.Operation.createCustomContract({ address: new S.Address(kp.organizer.publicKey()), wasmHash, salt: randomBytes(32) }))
    .setTimeout(180).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error('create sim: ' + sim.error);
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  assembled.sign(kp.organizer);
  const sent = await rpc.sendTransaction(assembled);
  let got; for (let i = 0; i < 40; i++) { got = await rpc.getTransaction(sent.hash); if (got.status !== 'NOT_FOUND') break; await new Promise(r => setTimeout(r, 2000)); }
  if (got.status !== 'SUCCESS') throw new Error('create contract ' + got.status);
  proof.txs.deploy_cuota = sent.hash;
  proof.contractId = S.Address.fromScVal(got.returnValue).toString();
}
log('cuota contract', proof.contractId);
const C = proof.contractId, T = proof.tokenId;
const signers = Object.fromEntries(roles.map(r => [kp[r].publicKey(), kp[r]]));
const now = Math.floor(Date.now() / 1000);

// --- sponsored beneficiary: 0 XLM account + sponsored trustline ---
proof.txs.sponsored_beneficiary = await classicTx(kp.sponsor, [
  S.Operation.beginSponsoringFutureReserves({ sponsoredId: kp.beneficiary.publicKey() }),
  S.Operation.createAccount({ destination: kp.beneficiary.publicKey(), startingBalance: '0' }),
  S.Operation.changeTrust({ asset, source: kp.beneficiary.publicKey() }),
  S.Operation.endSponsoringFutureReserves({ source: kp.beneficiary.publicKey() }),
], [kp.sponsor, kp.beneficiary]);
{
  const a = await load(kp.beneficiary.publicKey());
  proof.beneficiaryBefore = { xlm: a.balances.find(b => b.asset_type === 'native')?.balance, sponsor: a.sponsor, numSponsoring: a.num_sponsoring, numSponsored: a.num_sponsored };
  log('beneficiary sponsored, XLM balance:', proof.beneficiaryBefore.xlm);
}

// --- pool 0: target 60, match 20 unlocks at 40 raised ---
const code = 'cuota-demo-' + randomBytes(4).toString('hex');
const claimHash = createHash('sha256').update(code).digest();
let r = await invoke(kp.organizer, C, 'create_pool', [
  addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(T),
  S.nativeToScVal('Mama hospital bill', { type: 'string' }), i128(60n * U), u64(now + 86400),
  S.nativeToScVal(claimHash, { type: 'bytes' }),
], signers);
proof.txs.create_pool = r.hash;
const poolId = S.scValToNative(r.returnValue);
proof.poolId = Number(poolId);
log('pool', proof.poolId);

r = await invoke(kp.matcher, C, 'fund_match', [u64(poolId), addr(kp.matcher.publicKey()), i128(20n * U), i128(40n * U), u64(now + 43200)], signers);
proof.txs.fund_match = r.hash;
r = await invoke(kp.contributor, C, 'contribute', [u64(poolId), addr(kp.contributor.publicKey()), i128(25n * U)], signers);
proof.txs.contribute_1 = r.hash;
r = await invoke(kp.contributor2, C, 'contribute', [u64(poolId), addr(kp.contributor2.publicKey()), i128(15n * U)], signers);
proof.txs.contribute_2_unlocks_match = r.hash;
log('contributed 40, match should be unlocked; effective total check next');
r = await invoke(kp.organizer, C, 'effective_total', [u64(poolId)], signers);
proof.effectiveTotal = String(S.scValToNative(r.returnValue));
log('effective total (base units):', proof.effectiveTotal);

// organizer redirect attempt must fail (simulation error expected)
r = await invoke(kp.organizer, C, 'claim', [u64(poolId), addr(kp.organizer.publicKey()), S.nativeToScVal(Buffer.from(code), { type: 'bytes' })], signers, { expectFail: true });
proof.organizerClaimRejected = !!r.failed;
// wrong code must fail
r = await invoke(kp.beneficiary, C, 'claim', [u64(poolId), addr(kp.beneficiary.publicKey()), S.nativeToScVal(Buffer.from('wrong-code'), { type: 'bytes' })], signers, { expectFail: true });
proof.wrongCodeRejected = !!r.failed;

// --- beneficiary claims with zero XLM, fee-bump by sponsor ---
proof.beneficiaryTokenBefore = String(await tokenBalance(T, kp.beneficiary.publicKey(), kp.organizer));
r = await invoke(kp.beneficiary, C, 'claim', [u64(poolId), addr(kp.beneficiary.publicKey()), S.nativeToScVal(Buffer.from(code), { type: 'bytes' })], signers, { feeBumpBy: kp.sponsor });
proof.txs.claim_fee_bump = r.hash;
proof.beneficiaryTokenAfter = String(await tokenBalance(T, kp.beneficiary.publicKey(), kp.organizer));
{
  const a = await load(kp.beneficiary.publicKey());
  proof.beneficiaryAfter = { xlm: a.balances.find(b => b.asset_type === 'native')?.balance };
}
log('claimed. token before/after:', proof.beneficiaryTokenBefore, proof.beneficiaryTokenAfter, 'XLM:', proof.beneficiaryAfter.xlm);

// --- pool 1: missed target refunds ---
const now2 = Math.floor(Date.now() / 1000);
const code2 = 'cuota-demo2-' + randomBytes(4).toString('hex');
r = await invoke(kp.organizer, C, 'create_pool', [
  addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(T),
  S.nativeToScVal('Alumni levy', { type: 'string' }), i128(100n * U), u64(now2 + 100),
  S.nativeToScVal(createHash('sha256').update(code2).digest(), { type: 'bytes' }),
], signers);
proof.txs.create_pool_missed = r.hash;
const pool2 = S.scValToNative(r.returnValue);
proof.missedPoolId = Number(pool2);
r = await invoke(kp.matcher, C, 'fund_match', [u64(pool2), addr(kp.matcher.publicKey()), i128(10n * U), i128(80n * U), u64(now2 + 90)], signers);
proof.txs.fund_match_missed = r.hash;
r = await invoke(kp.contributor, C, 'contribute', [u64(pool2), addr(kp.contributor.publicKey()), i128(5n * U)], signers);
proof.txs.contribute_missed = r.hash;
log('waiting for missed pool deadline...');
await new Promise(res => setTimeout(res, 115_000));
const balBefore = await tokenBalance(T, kp.contributor.publicKey(), kp.organizer);
r = await invoke(kp.sponsor, C, 'refund', [u64(pool2), addr(kp.contributor.publicKey())], signers);
proof.txs.refund = r.hash;
proof.refundAmount = String(S.scValToNative(r.returnValue));
r = await invoke(kp.sponsor, C, 'refund', [u64(pool2), addr(kp.contributor.publicKey())], signers);
proof.txs.refund_repeat_idempotent = r.hash;
proof.refundRepeatAmount = String(S.scValToNative(r.returnValue));
r = await invoke(kp.sponsor, C, 'match_refund', [u64(pool2)], signers);
proof.txs.match_refund = r.hash;
proof.matchRefundAmount = String(S.scValToNative(r.returnValue));
const balAfter = await tokenBalance(T, kp.contributor.publicKey(), kp.organizer);
proof.contributorRefundDelta = String(balAfter - balBefore);
log('refunds done', proof.refundAmount, proof.refundRepeatAmount, proof.matchRefundAmount);

proof.finishedAt = new Date().toISOString();
writeFileSync(new URL('../prep/proof.json', import.meta.url), JSON.stringify(proof, null, 2));
log('PROOF WRITTEN prep/proof.json');
console.log(JSON.stringify(proof, null, 2));

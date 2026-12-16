// Deploy Cuota v3 (cancel_pool) + re-prove core flow and cancel refunds.
// Reuses existing testnet roles/token from .secrets/testnet.json (gitignored).
import * as S from '@stellar/stellar-sdk';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const U = 10_000_000n;
const secrets = JSON.parse(readFileSync(new URL('../.secrets/testnet.json', import.meta.url)));
const kp = Object.fromEntries(Object.entries(secrets).map(([r, s]) => [r, S.Keypair.fromSecret(s)]));
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const proof = { network: 'testnet', startedAt: new Date().toISOString(), tokenId: TOKEN, txs: {} };
const addr = pk => new S.Address(pk).toScVal();
const i128 = n => S.nativeToScVal(n, { type: 'i128' });
const u64 = n => S.nativeToScVal(BigInt(n), { type: 'u64' });
const bytes = b => S.nativeToScVal(b, { type: 'bytes' });
const sha = t => createHash('sha256').update(t).digest();
async function sendAssembled(sourceKp, tx) {
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error('sim: ' + sim.error);
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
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
  if (sent.status === 'ERROR') throw new Error('send: ' + JSON.stringify(sent.errorResult));
  let got;
  for (let i = 0; i < 40; i++) { got = await rpc.getTransaction(sent.hash); if (got.status !== 'NOT_FOUND') break; await new Promise(r => setTimeout(r, 2000)); }
  if (got.status !== 'SUCCESS') throw new Error('tx ' + sent.hash + ' ' + got.status);
  return { hash: sent.hash, returnValue: got.returnValue };
}
async function invoke(sourceKp, contractId, method, args, expectFail = false) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(new S.Contract(contractId).call(method, ...args)).setTimeout(180).build();
  if (expectFail) {
    const sim = await rpc.simulateTransaction(tx);
    if (!S.rpc.Api.isSimulationError(sim)) throw new Error(method + ' should have failed');
    console.log('expected failure', method, sim.error.slice(0, 120));
    return { failed: true, error: sim.error };
  }
  return sendAssembled(sourceKp, tx);
}
// deploy
const wasm = readFileSync(new URL('../contracts/target/wasm32v1-none/release/cuota.wasm', import.meta.url));
{
  const acct = await rpc.getAccount(kp.organizer.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(S.Operation.uploadContractWasm({ wasm })).setTimeout(180).build();
  const r = await sendAssembled(kp.organizer, tx);
  proof.txs.upload_wasm = r.hash;
  var wasmHash = S.scValToNative(r.returnValue);
}
{
  const acct = await rpc.getAccount(kp.organizer.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(S.Operation.createCustomContract({ address: new S.Address(kp.organizer.publicKey()), wasmHash, salt: randomBytes(32) }))
    .setTimeout(180).build();
  const r = await sendAssembled(kp.organizer, tx);
  proof.txs.deploy_cuota = r.hash;
  proof.contractId = S.Address.fromScVal(r.returnValue).toString();
}
const C = proof.contractId;
console.log('contract', C);
const now = Math.floor(Date.now() / 1000);
const CODE = 'CANC-EL00-0001';
// pool 0: core flow create, contribute, wrong code, claim
let r = await invoke(kp.organizer, C, 'create_pool', [addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN), S.nativeToScVal('Core proof bill', { type: 'string' }), i128(60n * U), u64(now + 86400), bytes(sha(CODE))]);
proof.txs.create_pool = r.hash; const poolId = Number(S.scValToNative(r.returnValue));
r = await invoke(kp.contributor, C, 'contribute', [u64(poolId), addr(kp.contributor.publicKey()), i128(60n * U)]);
proof.txs.contribute = r.hash;
await invoke(kp.beneficiary, C, 'claim', [u64(poolId), addr(kp.beneficiary.publicKey()), bytes(Buffer.from('WRONG-CODE'))], true);
proof.wrongCodeRejected = true;
// cancel after target met rejected
await invoke(kp.organizer, C, 'cancel_pool', [u64(poolId), addr(kp.organizer.publicKey())], true);
proof.cancelAfterTargetRejected = true;
// beneficiary may hold 0 XLM: sponsor fee-bumps the claim
{
  const acct = await rpc.getAccount(kp.beneficiary.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(new S.Contract(C).call('claim', u64(poolId), addr(kp.beneficiary.publicKey()), bytes(Buffer.from(CODE)))).setTimeout(180).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error('claim sim: ' + sim.error);
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  assembled.sign(kp.beneficiary);
  const fb = S.TransactionBuilder.buildFeeBumpTransaction(kp.sponsor.publicKey(), '2000000', assembled, PASS);
  fb.sign(kp.sponsor);
  const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
  const res = await horizon.submitTransaction(fb);
  r = { hash: res.hash, returnValue: sim.result.retval };
}
proof.txs.claim = r.hash; proof.claimedAmount = String(S.scValToNative(r.returnValue));
// cancel after claim rejected
await invoke(kp.organizer, C, 'cancel_pool', [u64(poolId), addr(kp.organizer.publicKey())], true);
proof.cancelAfterClaimRejected = true;
// pool 1: cancel scenario with match
r = await invoke(kp.organizer, C, 'create_pool', [addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN), S.nativeToScVal('Cancel proof bill', { type: 'string' }), i128(100n * U), u64(now + 86400), bytes(sha(CODE))]);
proof.txs.create_cancel_pool = r.hash; const pool2 = Number(S.scValToNative(r.returnValue));
r = await invoke(kp.matcher, C, 'fund_match', [u64(pool2), addr(kp.matcher.publicKey()), i128(40n * U), i128(60n * U), u64(now + 43200)]);
proof.txs.fund_match = r.hash;
r = await invoke(kp.contributor, C, 'contribute', [u64(pool2), addr(kp.contributor.publicKey()), i128(30n * U)]);
proof.txs.contribute_cancel_pool = r.hash;
r = await invoke(kp.contributor2, C, 'contribute', [u64(pool2), addr(kp.contributor2.publicKey()), i128(20n * U)]);
proof.txs.contribute2_cancel_pool = r.hash;
// non-organiser cancel rejected
await invoke(kp.contributor, C, 'cancel_pool', [u64(pool2), addr(kp.contributor.publicKey())], true);
proof.nonOrganizerCancelRejected = true;
r = await invoke(kp.organizer, C, 'cancel_pool', [u64(pool2), addr(kp.organizer.publicKey())]);
proof.txs.cancel_pool = r.hash;
// claim + contribute blocked after cancel
await invoke(kp.beneficiary, C, 'claim', [u64(pool2), addr(kp.beneficiary.publicKey()), bytes(Buffer.from(CODE))], true);
proof.claimAfterCancelRejected = true;
await invoke(kp.contributor, C, 'contribute', [u64(pool2), addr(kp.contributor.publicKey()), i128(1n * U)], true);
proof.contributeAfterCancelRejected = true;
// refunds exact + idempotent, matcher refunded
r = await invoke(kp.organizer, C, 'refund', [u64(pool2), addr(kp.contributor.publicKey())]);
proof.txs.refund1 = r.hash; proof.refund1Amount = String(S.scValToNative(r.returnValue));
r = await invoke(kp.organizer, C, 'refund', [u64(pool2), addr(kp.contributor.publicKey())]);
proof.txs.refund1_repeat = r.hash; proof.refund1RepeatAmount = String(S.scValToNative(r.returnValue));
r = await invoke(kp.organizer, C, 'refund', [u64(pool2), addr(kp.contributor2.publicKey())]);
proof.txs.refund2 = r.hash; proof.refund2Amount = String(S.scValToNative(r.returnValue));
r = await invoke(kp.organizer, C, 'match_refund', [u64(pool2)]);
proof.txs.match_refund = r.hash; proof.matchRefundAmount = String(S.scValToNative(r.returnValue));
r = await invoke(kp.organizer, C, 'match_refund', [u64(pool2)]);
proof.txs.match_refund_repeat = r.hash; proof.matchRefundRepeatAmount = String(S.scValToNative(r.returnValue));
// pool 2: withdrawal vote waiver (48h delay path covered by unit tests)
r = await invoke(kp.organizer, C, 'create_pool', [addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN), S.nativeToScVal('Exit proof bill', { type: 'string' }), i128(1000n * U), u64(now + 86400 * 7), bytes(sha(CODE))]);
proof.txs.create_exit_pool = r.hash; const pool3 = Number(S.scValToNative(r.returnValue));
r = await invoke(kp.contributor, C, 'contribute', [u64(pool3), addr(kp.contributor.publicKey()), i128(30n * U)]);
proof.txs.contribute_exit_pool = r.hash;
r = await invoke(kp.contributor2, C, 'contribute', [u64(pool3), addr(kp.contributor2.publicKey()), i128(20n * U)]);
proof.txs.contribute2_exit_pool = r.hash;
r = await invoke(kp.contributor, C, 'request_withdrawal', [u64(pool3), addr(kp.contributor.publicKey())]);
proof.txs.request_withdrawal = r.hash;
await invoke(kp.contributor, C, 'withdraw', [u64(pool3), addr(kp.contributor.publicKey())], true);
proof.withdrawTooEarlyRejected = true;
r = await invoke(kp.contributor2, C, 'approve_withdrawal', [u64(pool3), addr(kp.contributor.publicKey()), addr(kp.contributor2.publicKey())]);
proof.txs.approve_withdrawal = r.hash; proof.approvalVotes = String(S.scValToNative(r.returnValue));
r = await invoke(kp.contributor, C, 'withdraw', [u64(pool3), addr(kp.contributor.publicKey())]);
proof.txs.withdraw = r.hash; proof.withdrawAmount = String(S.scValToNative(r.returnValue));
proof.finishedAt = new Date().toISOString();
writeFileSync(new URL('../prep/proof-cancel.json', import.meta.url), JSON.stringify(proof, null, 2));
console.log(JSON.stringify(proof, null, 2));

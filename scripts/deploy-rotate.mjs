// Deploy Cuota v2 (rotate_claim_code) + re-prove core flow incl. rotation.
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
const OLD = 'OLD1-CODE-0001', NEW = 'NEW2-CODE-0002';
// pool 0: create, contribute, wrong code, rotate, old rejected, new claims
let r = await invoke(kp.organizer, C, 'create_pool', [addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN), S.nativeToScVal('Rotation proof bill', { type: 'string' }), i128(60n * U), u64(now + 86400), bytes(sha(OLD))]);
proof.txs.create_pool = r.hash; const poolId = Number(S.scValToNative(r.returnValue));
r = await invoke(kp.contributor, C, 'contribute', [u64(poolId), addr(kp.contributor.publicKey()), i128(60n * U)]);
proof.txs.contribute = r.hash;
await invoke(kp.beneficiary, C, 'claim', [u64(poolId), addr(kp.beneficiary.publicKey()), bytes(Buffer.from('WRONG-CODE'))], true);
proof.wrongCodeRejected = true;
r = await invoke(kp.organizer, C, 'rotate_claim_code', [u64(poolId), addr(kp.organizer.publicKey()), bytes(sha(NEW))]);
proof.txs.rotate_claim_code = r.hash;
await invoke(kp.beneficiary, C, 'claim', [u64(poolId), addr(kp.beneficiary.publicKey()), bytes(Buffer.from(OLD))], true);
proof.oldCodeRejectedAfterRotate = true;
// beneficiary holds 0 XLM: sponsor fee-bumps the claim, as in production
{
  const acct = await rpc.getAccount(kp.beneficiary.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(new S.Contract(C).call('claim', u64(poolId), addr(kp.beneficiary.publicKey()), bytes(Buffer.from(NEW)))).setTimeout(180).build();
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
proof.txs.claim_new_code = r.hash; proof.claimedAmount = String(S.scValToNative(r.returnValue));
// pool 1: missed deadline refund (short deadline, wait)
r = await invoke(kp.organizer, C, 'create_pool', [addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN), S.nativeToScVal('Refund proof bill', { type: 'string' }), i128(60n * U), u64(now + 90), bytes(sha(OLD))]);
proof.txs.create_pool_refund = r.hash; const pool2 = Number(S.scValToNative(r.returnValue));
r = await invoke(kp.contributor, C, 'contribute', [u64(pool2), addr(kp.contributor.publicKey()), i128(5n * U)]);
proof.txs.contribute_refund_pool = r.hash;
console.log('waiting for refund deadline...');
await new Promise(r2 => setTimeout(r2, 100000));
r = await invoke(kp.organizer, C, 'refund', [u64(pool2), addr(kp.contributor.publicKey())]);
proof.txs.refund = r.hash; proof.refundAmount = String(S.scValToNative(r.returnValue));
proof.finishedAt = new Date().toISOString();
writeFileSync(new URL('../prep/proof-rotate.json', import.meta.url), JSON.stringify(proof, null, 2));
console.log(JSON.stringify(proof, null, 2));

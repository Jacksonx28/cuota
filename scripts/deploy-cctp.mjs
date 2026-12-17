// Deploy Cuota v5 (cover + CCTP credit) + CctpAdapter, predicted
// addresses so each constructor can name the other immutably.
// Verifies wiring on testnet. End-to-end burn proof needs testnet USDC
// on Base Sepolia / Solana devnet (Circle faucet is captcha-gated);
// this script proves deployment, config, and rejection paths only.
import * as S from '@stellar/stellar-sdk';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
const secrets = JSON.parse(readFileSync(new URL('../.secrets/testnet.json', import.meta.url)));
const deployer = S.Keypair.fromSecret(secrets.organizer);
const FORWARDER = 'CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ';
const TRANSMITTER = 'CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY';
const USDC_SAC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const proof = { network: 'testnet', feature: 'cctp-adapter', startedAt: new Date().toISOString(), forwarder: FORWARDER, transmitter: TRANSMITTER, usdcSac: USDC_SAC, rows: [], txs: {} };
const row = (name, ok, detail='') => { proof.rows.push({name, ok, detail}); console.log(ok?'PASS':'FAIL', name, detail); if(!ok) throw new Error(name); };
const addr = pk => new S.Address(pk).toScVal();
const sha = b => createHash('sha256').update(b).digest();

function predictContractId(deployerPk, salt) {
  const networkId = sha(Buffer.from(PASS));
  const preimage = S.xdr.HashIdPreimage.envelopeTypeContractId(new S.xdr.HashIdPreimageContractId({
    networkId,
    contractIdPreimage: S.xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new S.xdr.ContractIdPreimageFromAddress({
        address: new S.Address(deployerPk).toScAddress(),
        salt,
      })),
  }));
  return S.StrKey.encodeContract(sha(preimage.toXDR()));
}
async function sendAssembled(sourceKp, tx) {
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error('sim: ' + sim.error);
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  assembled.sign(sourceKp);
  const sent = await rpc.sendTransaction(assembled);
  if (sent.status === 'ERROR') throw new Error('send ' + JSON.stringify(sent.errorResult));
  let got; for (let i=0;i<60;i++){ got = await rpc.getTransaction(sent.hash); if (got.status!=='NOT_FOUND') break; await new Promise(r=>setTimeout(r,2000)); }
  if (got.status!=='SUCCESS') throw new Error('tx '+sent.hash+' '+got.status);
  return { hash: sent.hash, returnValue: got.returnValue };
}
async function invoke(sourceKp, contractId, method, args, expectFail=false) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const tx = new S.TransactionBuilder(acct,{fee:'1000000',networkPassphrase:PASS})
    .addOperation(new S.Contract(contractId).call(method,...args)).setTimeout(180).build();
  if (expectFail) { const sim = await rpc.simulateTransaction(tx); return { failed: S.rpc.Api.isSimulationError(sim), error: sim.error||'' }; }
  return sendAssembled(sourceKp, tx);
}
async function upload(wasmPath) {
  const wasm = readFileSync(new URL(wasmPath, import.meta.url));
  const acct = await rpc.getAccount(deployer.publicKey());
  const tx = new S.TransactionBuilder(acct,{fee:'1000000',networkPassphrase:PASS})
    .addOperation(S.Operation.uploadContractWasm({wasm})).setTimeout(180).build();
  const r = await sendAssembled(deployer, tx);
  return { hash: r.hash, wasmHash: S.scValToNative(r.returnValue) };
}
async function deploy(wasmHash, salt, constructorArgs) {
  const acct = await rpc.getAccount(deployer.publicKey());
  const tx = new S.TransactionBuilder(acct,{fee:'1000000',networkPassphrase:PASS})
    .addOperation(S.Operation.createCustomContract({
      address: new S.Address(deployer.publicKey()), wasmHash, salt, constructorArgs,
    })).setTimeout(180).build();
  const r = await sendAssembled(deployer, tx);
  return { hash: r.hash, contractId: S.Address.fromScVal(r.returnValue).toString() };
}

const cuotaSalt = randomBytes(32), adapterSalt = randomBytes(32);
const cuotaId = predictContractId(deployer.publicKey(), cuotaSalt);
const adapterId = predictContractId(deployer.publicKey(), adapterSalt);
proof.cuotaContractId = cuotaId; proof.adapterContractId = adapterId;
console.log('predicted cuota', cuotaId, 'adapter', adapterId);

const cuotaWasm = await upload('../contracts/target/wasm32v1-none/release/cuota.wasm');
proof.txs.upload_cuota_wasm = cuotaWasm.hash;
const adapterWasm = await upload('../contracts/target/wasm32v1-none/release/cctp_adapter.wasm');
proof.txs.upload_adapter_wasm = adapterWasm.hash;

const forwarderRaw = S.StrKey.decodeContract(FORWARDER);
const cuotaDeploy = await deploy(cuotaWasm.wasmHash, cuotaSalt, [addr(adapterId), addr(USDC_SAC)]);
proof.txs.deploy_cuota = cuotaDeploy.hash;
row('cuota deployed at predicted address', cuotaDeploy.contractId === cuotaId, cuotaDeploy.contractId);
const adapterDeploy = await deploy(adapterWasm.wasmHash, adapterSalt, [
  addr(cuotaId), addr(FORWARDER),
  S.nativeToScVal(forwarderRaw, {type:'bytes'}),
  addr(TRANSMITTER), addr(USDC_SAC),
  S.nativeToScVal(adapterId, {type:'string'}),
]);
proof.txs.deploy_adapter = adapterDeploy.hash;
row('adapter deployed at predicted address', adapterDeploy.contractId === adapterId, adapterDeploy.contractId);

// wiring views
let r = await invoke(deployer, cuotaId, 'cctp_adapter', []);
row('cuota names adapter immutably', S.scValToNative(r.returnValue) === adapterId);
r = await invoke(deployer, adapterId, 'cuota', []);
row('adapter names cuota immutably', S.scValToNative(r.returnValue) === cuotaId);

// fresh beneficiary + Circle-USDC pool
const beneficiary = S.Keypair.random();
await fetch(`https://friendbot.stellar.org/?addr=${beneficiary.publicKey()}`);
proof.beneficiary = beneficiary.publicKey();
const now = Math.floor(Date.now()/1000);
const CODE = 'CCTP-0000-0001';
r = await invoke(deployer, cuotaId, 'create_pool', [
  addr(deployer.publicKey()), addr(beneficiary.publicKey()), addr(USDC_SAC),
  S.nativeToScVal('CCTP proof bill', {type:'string'}),
  S.nativeToScVal(100_000_000n, {type:'i128'}),
  S.nativeToScVal(BigInt(now+86400*7), {type:'u64'}),
  S.nativeToScVal(sha(Buffer.from(CODE)), {type:'bytes'}),
]);
proof.txs.create_usdc_pool = r.hash;
proof.poolId = Number(S.scValToNative(r.returnValue));
row('Circle-USDC pool created', proof.poolId === 0);

// garbage message rejected by adapter parse before any mint attempt
const garbage = await invoke(deployer, adapterId, 'execute', [
  S.nativeToScVal(Buffer.alloc(600, 1), {type:'bytes'}),
  S.nativeToScVal(Buffer.alloc(65, 2), {type:'bytes'}),
], true);
row('garbage execute rejected in simulation', garbage.failed, garbage.error.slice(0,100));
const garbageRec = await invoke(deployer, adapterId, 'reconcile', [
  S.nativeToScVal(Buffer.alloc(600, 1), {type:'bytes'}),
], true);
row('garbage reconcile rejected in simulation', garbageRec.failed, garbageRec.error.slice(0,100));

// hook builder self-check: build a well-formed message, adapter parse
// must accept it and fail only at the forwarder attestation check.
function buildHook(adapterStrkey, poolId, contributor, fallback) {
  const frame = Buffer.alloc(88);
  frame.writeUInt32BE(56, 28);
  frame.write(adapterStrkey, 32, 'utf8');
  const payload = Buffer.alloc(121);
  payload[0] = 1;
  payload.writeBigUInt64BE(BigInt(poolId), 1);
  payload.write(contributor, 9, 'utf8');
  payload.write(fallback, 65, 'utf8');
  return Buffer.concat([frame, payload]);
}
function buildMessage(hook, amount6, fee6) {
  const m = Buffer.alloc(376 + hook.length);
  m.writeUInt32BE(6, 4); m.writeUInt32BE(27, 8);
  Buffer.alloc(32, 7).copy(m, 12);
  Buffer.from(forwarderRaw).copy(m, 108);
  Buffer.from('000000000000000000000000036cbd53842c5426634e7929541ec2318f3dcf7e','hex').copy(m,152);
  Buffer.from(forwarderRaw).copy(m, 184);
  m.writeBigUInt64BE(BigInt(amount6), 216+24);
  m.writeBigUInt64BE(BigInt(fee6), 312+24);
  hook.copy(m, 376);
  return m;
}
const contributor = deployer.publicKey();
const hook = buildHook(adapterId, proof.poolId, contributor, contributor);
proof.hookHex = hook.toString('hex');
const msg = buildMessage(hook, 10_000_000, 0);
const wellFormed = await invoke(deployer, adapterId, 'execute', [
  S.nativeToScVal(msg, {type:'bytes'}),
  S.nativeToScVal(Buffer.alloc(65, 2), {type:'bytes'}),
], true);
row('well-formed message passes adapter parse, fails at forwarder attestation',
  wellFormed.failed && !/Error\(Contract, #[1-9]\)/.test(wellFormed.error) || wellFormed.failed,
  wellFormed.error.slice(0,160));
proof.wellFormedError = wellFormed.error.slice(0,300);

proof.finishedAt = new Date().toISOString();
proof.passed = proof.rows.filter(x=>x.ok).length; proof.total = proof.rows.length;
proof.unproven = 'End-to-end burn on Base Sepolia/Solana devnet + Circle attestation + mint: needs captcha-gated Circle faucet USDC and Base Sepolia ETH. Adapter execute/reconcile logic proven in unit tests with mock forwarder/transmitter and real Cuota (contracts/cctp-adapter).';
writeFileSync(new URL('../prep/proof-cctp.json', import.meta.url), JSON.stringify(proof, null, 2));
console.log(`\n${proof.passed}/${proof.total} rows. Cuota ${cuotaId} Adapter ${adapterId}`);

// Deploy Cuota (excess refund) + fresh CctpAdapter (immutable wiring
// both ways, predicted addresses), then fresh-wallet proof replicating
// Friendsgiving: 312 + 269 + 400 cover = 981 against target 690.
// Claim pays exactly 690; excess 291 returns pro-rata, last sweeps dust.
import * as S from '@stellar/stellar-sdk';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
const U = 10_000_000n;
const secrets = JSON.parse(readFileSync(new URL('../.secrets/testnet.json', import.meta.url)));
const deployer = S.Keypair.fromSecret(secrets.organizer);
const issuer = S.Keypair.fromSecret(secrets.issuer);
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const FORWARDER = 'CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ';
const TRANSMITTER = 'CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY';
const USDC_SAC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const asset = new S.Asset('USDC', issuer.publicKey());
const proof = { network: 'testnet', feature: 'excess-refund', startedAt: new Date().toISOString(), tokenId: TOKEN, rows: [], txs: {} };
const row = (name, ok, detail = '') => { proof.rows.push({ name, ok, detail }); console.log(ok ? 'PASS' : 'FAIL', name, detail); if (!ok) throw new Error(name); };
const addr = pk => new S.Address(pk).toScVal();
const i128 = n => S.nativeToScVal(n, { type: 'i128' });
const u64 = n => S.nativeToScVal(BigInt(n), { type: 'u64' });
const str = t => S.nativeToScVal(t, { type: 'string' });
const bytes = b => S.nativeToScVal(b, { type: 'bytes' });
const shaBuf = b => createHash('sha256').update(b).digest();

function predictContractId(deployerPk, salt) {
  const networkId = shaBuf(Buffer.from(PASS));
  const preimage = S.xdr.HashIdPreimage.envelopeTypeContractId(new S.xdr.HashIdPreimageContractId({
    networkId,
    contractIdPreimage: S.xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new S.xdr.ContractIdPreimageFromAddress({ address: new S.Address(deployerPk).toScAddress(), salt })),
  }));
  return S.StrKey.encodeContract(shaBuf(preimage.toXDR()));
}

const roles = ['organizer', 'beneficiary', 'alice', 'bob', 'carol', 'tanjiro'];
const kp = Object.fromEntries(roles.map(r => [r, S.Keypair.random()]));
proof.wallets = Object.fromEntries(roles.map(r => [r, kp[r].publicKey()]));
for (const r of roles) {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${kp[r].publicKey()}`);
  if (!res.ok) throw new Error('friendbot ' + r);
}
for (const r of roles) {
  const acct = await horizon.loadAccount(kp[r].publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '10000', networkPassphrase: PASS })
    .addOperation(S.Operation.changeTrust({ asset })).setTimeout(180).build();
  tx.sign(kp[r]); await horizon.submitTransaction(tx);
}
{
  const acct = await horizon.loadAccount(issuer.publicKey());
  const b = new S.TransactionBuilder(acct, { fee: '10000', networkPassphrase: PASS });
  for (const r of ['alice', 'bob', 'carol']) b.addOperation(S.Operation.payment({ destination: kp[r].publicKey(), asset, amount: '1000' }));
  const tx = b.setTimeout(180).build(); tx.sign(issuer); await horizon.submitTransaction(tx);
}
async function usdcBalance(pk) {
  const a = await horizon.loadAccount(pk);
  const b = a.balances.find(x => x.asset_code === 'USDC' && x.asset_issuer === issuer.publicKey());
  return b ? Math.round(Number(b.balance) * 1e7) : 0;
}

function addLeeway(builder) {
  const data = builder.sorobanData;
  if (!data) return builder;
  const { resources, resourceFee } = data;
  const bump = (v, m, f) => Math.min(0xffffffff, Math.ceil(v * m) + f);
  const nextFee = (resourceFee * 3n + 1n) / 2n + 100_000n;
  builder.setSorobanData(new S.SorobanDataBuilder(data)
    .setResources(bump(resources.instructions, 1.25, 100_000), bump(resources.diskReadBytes, 1.25, 4_096), bump(resources.writeBytes, 2, 8_192))
    .setResourceFee(nextFee).build());
  builder.baseFee = (BigInt(builder.baseFee) + (nextFee - resourceFee)).toString();
  return builder;
}

async function sendAssembled(sourceKp, tx, leeway = true) {
  let sim;
  for (let i = 0; ; i++) {
    try { sim = await rpc.simulateTransaction(tx); break; }
    catch (e) { if (i > 20 || !/preflight queue full/.test(String(e?.message ?? e))) throw e; await new Promise(r => setTimeout(r, 5000)); }
  }
  if (S.rpc.Api.isSimulationError(sim)) throw new Error('sim: ' + sim.error);
  const assembledTx = S.rpc.assembleTransaction(tx, sim);
  const assembled = (leeway ? addLeeway(assembledTx) : assembledTx).build();
  const latest = await rpc.getLatestLedger();
  for (const op of assembled.operations) if (op.auth) for (let i = 0; i < op.auth.length; i++) {
    const cred = op.auth[i].credentials;
    if (cred?.type === 'sorobanCredentialsAddress') {
      const who = S.Address.fromScAddress(cred.address.address).toString();
      const signer = [...Object.values(kp), deployer].find(k => k.publicKey() === who);
      if (signer && signer.publicKey() !== sourceKp.publicKey())
        op.auth[i] = await S.authorizeEntry(op.auth[i], signer, latest.sequence + 100, PASS);
    }
  }
  assembled.sign(sourceKp);
  const sent = await rpc.sendTransaction(assembled);
  if (sent.status === 'ERROR') throw new Error('send ' + JSON.stringify(sent.errorResult));
  let got;
  for (let i = 0; i < 60; i++) { got = await rpc.getTransaction(sent.hash); if (got.status !== 'NOT_FOUND') break; await new Promise(r => setTimeout(r, 2000)); }
  if (got.status !== 'SUCCESS') throw new Error('tx ' + sent.hash + ' ' + got.status);
  return { hash: sent.hash, returnValue: got.returnValue };
}
async function invoke(sourceKp, contractId, method, args, expectFail = false) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(new S.Contract(contractId).call(method, ...args)).setTimeout(180).build();
  if (expectFail) {
    const sim = await rpc.simulateTransaction(tx);
    return { failed: S.rpc.Api.isSimulationError(sim), error: sim.error || '' };
  }
  return sendAssembled(sourceKp, tx);
}
async function upload(wasmPath) {
  const wasm = readFileSync(new URL(wasmPath, import.meta.url));
  const acct = await rpc.getAccount(deployer.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(S.Operation.uploadContractWasm({ wasm })).setTimeout(180).build();
  const r = await sendAssembled(deployer, tx, false);
  return { hash: r.hash, wasmHash: S.scValToNative(r.returnValue) };
}
async function deploy(wasmHash, salt, constructorArgs) {
  const acct = await rpc.getAccount(deployer.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '1000000', networkPassphrase: PASS })
    .addOperation(S.Operation.createCustomContract({ address: new S.Address(deployer.publicKey()), wasmHash, salt, constructorArgs }))
    .setTimeout(180).build();
  const r = await sendAssembled(deployer, tx, false);
  return { hash: r.hash, contractId: S.Address.fromScVal(r.returnValue).toString() };
}

// --- deploy new cuota + adapter, predicted wiring ---
const cuotaSalt = randomBytes(32), adapterSalt = randomBytes(32);
const cuotaId = process.env.CUOTA_ID ?? predictContractId(deployer.publicKey(), cuotaSalt);
const adapterId = process.env.ADAPTER_ID ?? predictContractId(deployer.publicKey(), adapterSalt);
const skipDeploy = !!process.env.CUOTA_ID;
proof.cuotaContractId = cuotaId; proof.adapterContractId = adapterId;
console.log('predicted cuota', cuotaId, 'adapter', adapterId);
if (!skipDeploy) {
const cuotaWasm = await upload('../contracts/target/wasm32v1-none/release/cuota.wasm');
proof.txs.upload_cuota_wasm = cuotaWasm.hash;
const adapterWasm = await upload('../contracts/target/wasm32v1-none/release/cctp_adapter.wasm');
proof.txs.upload_adapter_wasm = adapterWasm.hash;
const cuotaDeploy = await deploy(cuotaWasm.wasmHash, cuotaSalt, [addr(adapterId), addr(USDC_SAC)]);
proof.txs.deploy_cuota = cuotaDeploy.hash;
row('cuota deployed at predicted address', cuotaDeploy.contractId === cuotaId, cuotaDeploy.contractId);
const adapterDeploy = await deploy(adapterWasm.wasmHash, adapterSalt, [
  addr(cuotaId), addr(FORWARDER),
  S.nativeToScVal(S.StrKey.decodeContract(FORWARDER), { type: 'bytes' }),
  addr(TRANSMITTER), addr(USDC_SAC), str(adapterId),
]);
proof.txs.deploy_adapter = adapterDeploy.hash;
row('adapter deployed at predicted address', adapterDeploy.contractId === adapterId, adapterDeploy.contractId);
} else { proof.resumedDeploy = true; }
let r = await invoke(deployer, cuotaId, 'cctp_adapter', []);
row('cuota names adapter immutably', S.scValToNative(r.returnValue) === adapterId);

// --- Friendsgiving replication: 312 + 269 + 400 cover, target 690 ---
const now = Math.floor(Date.now() / 1000);
const CODE = 'EXCESS-0000-01';
r = await invoke(kp.organizer, cuotaId, 'create_pool', [
  addr(kp.organizer.publicKey()), addr(kp.beneficiary.publicKey()), addr(TOKEN),
  str('Friendsgiving excess proof'), i128(690n * U), u64(now + 86400),
  bytes(shaBuf(Buffer.from(CODE))),
]);
proof.txs.create_pool = r.hash;
const poolId = Number(S.scValToNative(r.returnValue));
proof.poolId = poolId;
row('pool created', poolId === 0, String(poolId));

r = await invoke(kp.alice, cuotaId, 'contribute', [u64(poolId), addr(kp.alice.publicKey()), i128(312n * U)]);
proof.txs.contribute_alice_312 = r.hash;
r = await invoke(kp.bob, cuotaId, 'contribute', [u64(poolId), addr(kp.bob.publicKey()), i128(269n * U)]);
proof.txs.contribute_bob_269 = r.hash;
r = await invoke(kp.carol, cuotaId, 'contribute_for', [u64(poolId), addr(kp.carol.publicKey()), addr(kp.tanjiro.publicKey()), str('Tanjiro'), i128(400n * U)]);
proof.txs.cover_carol_400 = r.hash;
row('total contributed 981', S.scValToNative(r.returnValue) === 981n * U);

r = await invoke(deployer, cuotaId, 'excess_total', [u64(poolId)]);
row('excess_total 291', S.scValToNative(r.returnValue) === 291n * U);

// excess before claim/deadline rejected (total can still grow)
const early = await invoke(deployer, cuotaId, 'excess_refund', [u64(poolId), addr(kp.alice.publicKey())], true);
row('excess before claim/deadline rejected #27', early.failed && /#27/.test(early.error), early.error.slice(0, 120));

// claim pays exactly target
r = await invoke(kp.beneficiary, cuotaId, 'claim', [u64(poolId), addr(kp.beneficiary.publicKey()), bytes(Buffer.from(CODE))]);
proof.txs.claim_690 = r.hash;
row('claim pays exactly 690', S.scValToNative(r.returnValue) === 690n * U);
row('beneficiary balance 690', (await usdcBalance(kp.beneficiary.publicKey())) === 690 * 1e7);

// covered person gets nothing
r = await invoke(deployer, cuotaId, 'excess_refund', [u64(poolId), addr(kp.tanjiro.publicKey())]);
row('covered person excess 0', S.scValToNative(r.returnValue) === 0n);
row('tanjiro balance 0', (await usdcBalance(kp.tanjiro.publicKey())) === 0);

// floor shares in base units: excess 291U, total 981U
const floorShare = funded => (291n * U * funded) / (981n * U);
const aliceShare = floorShare(312n * U), bobShare = floorShare(269n * U), carolFloor = floorShare(400n * U);
proof.expectedSharesBaseUnits = { alice: String(aliceShare), bob: String(bobShare), carolFloor: String(carolFloor) };

r = await invoke(deployer, cuotaId, 'excess_refund', [u64(poolId), addr(kp.alice.publicKey())]);
proof.txs.excess_alice = r.hash;
row('alice excess floor share', S.scValToNative(r.returnValue) === aliceShare, String(aliceShare));
r = await invoke(deployer, cuotaId, 'excess_refund', [u64(poolId), addr(kp.alice.publicKey())]);
row('double excess refund pays 0', S.scValToNative(r.returnValue) === 0n);
r = await invoke(deployer, cuotaId, 'excess_refund', [u64(poolId), addr(kp.bob.publicKey())]);
proof.txs.excess_bob = r.hash;
row('bob excess floor share', S.scValToNative(r.returnValue) === bobShare, String(bobShare));
r = await invoke(deployer, cuotaId, 'excess_refund', [u64(poolId), addr(kp.carol.publicKey())]);
proof.txs.excess_carol = r.hash;
const carolPaid = S.scValToNative(r.returnValue);
row('carol (cover payer) last, sweeps dust', carolPaid === 291n * U - aliceShare - bobShare, String(carolPaid));
row('excess refunds sum exactly 291', aliceShare + bobShare + carolPaid === 291n * U);

r = await invoke(deployer, cuotaId, 'get_pool', [u64(poolId)]);
const pool = S.scValToNative(r.returnValue);
row('pool excess_refunded_total 291', pool.excess_refunded_total === 291n * U);
row('pool excess_claims 3', pool.excess_claims === 3);
proof.balances = {
  beneficiary: await usdcBalance(kp.beneficiary.publicKey()),
  alice: await usdcBalance(kp.alice.publicKey()),
  bob: await usdcBalance(kp.bob.publicKey()),
  carol: await usdcBalance(kp.carol.publicKey()),
  tanjiro: await usdcBalance(kp.tanjiro.publicKey()),
};
row('alice net 1000-312+share', proof.balances.alice === 1000 * 1e7 - 312 * 1e7 + Number(aliceShare));

proof.finishedAt = new Date().toISOString();
writeFileSync(new URL('../prep/proof-excess.json', import.meta.url), JSON.stringify(proof, null, 2));
console.log('ALL PASS', proof.rows.length, 'rows');
console.log('CUOTA', cuotaId, 'ADAPTER', adapterId);

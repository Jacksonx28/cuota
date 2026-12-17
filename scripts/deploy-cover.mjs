// Deploy Cuota v4 (cover-my-share) + fresh-wallet testnet proof.
// Payer is contributor of record; covered person holds no money rights.
import * as S from '@stellar/stellar-sdk';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
const U = 10_000_000n;
const secrets = JSON.parse(readFileSync(new URL('../.secrets/testnet.json', import.meta.url)));
const issuer = S.Keypair.fromSecret(secrets.issuer);
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const asset = new S.Asset('USDC', issuer.publicKey());
const proof = { network: 'testnet', feature: 'cover-my-share', startedAt: new Date().toISOString(), tokenId: TOKEN, rows: [], txs: {} };
const row = (name, ok, detail='') => { proof.rows.push({name, ok, detail}); console.log(ok?'PASS':'FAIL', name, detail); if(!ok) throw new Error(name); };
const addr = pk => new S.Address(pk).toScVal();
const i128 = n => S.nativeToScVal(n, { type: 'i128' });
const u64 = n => S.nativeToScVal(BigInt(n), { type: 'u64' });
const str = t => S.nativeToScVal(t, { type: 'string' });
const bytes = b => S.nativeToScVal(b, { type: 'bytes' });
const sha = t => createHash('sha256').update(t).digest();

// fresh wallets
const roles = ['organizer','beneficiary','payer','covered','bob','matcher'];
const kp = Object.fromEntries(roles.map(r=>[r, S.Keypair.random()]));
proof.wallets = Object.fromEntries(roles.map(r=>[r, kp[r].publicKey()]));
for (const r of roles) {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${kp[r].publicKey()}`);
  if (!res.ok) throw new Error('friendbot '+r);
}
// trustlines + test USDC for spenders (covered gets trustline only, to prove refunds do not land there)
for (const r of roles) {
  const acct = await horizon.loadAccount(kp[r].publicKey());
  const tx = new S.TransactionBuilder(acct,{fee:'10000',networkPassphrase:PASS})
    .addOperation(S.Operation.changeTrust({asset})).setTimeout(180).build();
  tx.sign(kp[r]); await horizon.submitTransaction(tx);
}
{
  const acct = await horizon.loadAccount(issuer.publicKey());
  const b = new S.TransactionBuilder(acct,{fee:'10000',networkPassphrase:PASS});
  for (const r of ['payer','bob','matcher']) b.addOperation(S.Operation.payment({destination:kp[r].publicKey(),asset,amount:'1000'}));
  const tx=b.setTimeout(180).build(); tx.sign(issuer); await horizon.submitTransaction(tx);
}
async function usdcBalance(pk){ const a=await horizon.loadAccount(pk); const b=a.balances.find(x=>x.asset_code==='USDC'&&x.asset_issuer===issuer.publicKey()); return b?Number(b.balance):0; }

async function sendAssembled(sourceKp, tx) {
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error('sim: ' + sim.error);
  const assembled = S.rpc.assembleTransaction(tx, sim).build();
  const latest = await rpc.getLatestLedger();
  for (const op of assembled.operations) if (op.auth) for (let i=0;i<op.auth.length;i++){
    const cred=op.auth[i].credentials;
    if (cred?.type==='sorobanCredentialsAddress'){
      const who=S.Address.fromScAddress(cred.address.address).toString();
      const signer=Object.values(kp).find(k=>k.publicKey()===who);
      if (signer) op.auth[i]=await S.authorizeEntry(op.auth[i],signer,latest.sequence+100,PASS);
    }
  }
  assembled.sign(sourceKp);
  const sent=await rpc.sendTransaction(assembled);
  if (sent.status==='ERROR') throw new Error('send '+JSON.stringify(sent.errorResult));
  let got; for(let i=0;i<40;i++){got=await rpc.getTransaction(sent.hash); if(got.status!=='NOT_FOUND')break; await new Promise(r=>setTimeout(r,2000));}
  if(got.status!=='SUCCESS') throw new Error('tx '+sent.hash+' '+got.status);
  return {hash:sent.hash, returnValue:got.returnValue};
}
async function invoke(sourceKp, contractId, method, args, expectFail=false){
  const acct=await rpc.getAccount(sourceKp.publicKey());
  const tx=new S.TransactionBuilder(acct,{fee:'1000000',networkPassphrase:PASS})
    .addOperation(new S.Contract(contractId).call(method,...args)).setTimeout(180).build();
  if(expectFail){ const sim=await rpc.simulateTransaction(tx); return {failed:S.rpc.Api.isSimulationError(sim), error:sim.error||''}; }
  return sendAssembled(sourceKp,tx);
}
// deploy
const wasm=readFileSync(new URL('../contracts/target/wasm32v1-none/release/cuota.wasm',import.meta.url));
let wasmHash;
{ const acct=await rpc.getAccount(kp.organizer.publicKey());
  const tx=new S.TransactionBuilder(acct,{fee:'1000000',networkPassphrase:PASS}).addOperation(S.Operation.uploadContractWasm({wasm})).setTimeout(180).build();
  const r=await sendAssembled(kp.organizer,tx); proof.txs.upload_wasm=r.hash; wasmHash=S.scValToNative(r.returnValue); }
{ const acct=await rpc.getAccount(kp.organizer.publicKey());
  const tx=new S.TransactionBuilder(acct,{fee:'1000000',networkPassphrase:PASS})
    .addOperation(S.Operation.createCustomContract({address:new S.Address(kp.organizer.publicKey()),wasmHash,salt:randomBytes(32)})).setTimeout(180).build();
  const r=await sendAssembled(kp.organizer,tx); proof.txs.deploy_cuota=r.hash; proof.contractId=S.Address.fromScVal(r.returnValue).toString(); }
const C=proof.contractId; console.log('contract',C);
const now=Math.floor(Date.now()/1000); const CODE='COVE-R000-0001';
async function createPool(title,target,deadlineSecs=86400){
  const r=await invoke(kp.organizer,C,'create_pool',[addr(kp.organizer.publicKey()),addr(kp.beneficiary.publicKey()),addr(TOKEN),str(title),i128(BigInt(target)*U),u64(Math.floor(Date.now()/1000)+deadlineSecs),bytes(sha(CODE))]);
  return {id:Number(S.scValToNative(r.returnValue)),hash:r.hash};
}
// Pool 0: cover part, match unlocks on covered money, claim full
let p=await createPool('Cover proof bill',100); proof.txs.create_pool=p.hash;
let r=await invoke(kp.matcher,C,'fund_match',[u64(p.id),addr(kp.matcher.publicKey()),i128(40n*U),i128(60n*U),u64(now+43200)]);
proof.txs.fund_match=r.hash;
r=await invoke(kp.payer,C,'contribute_for',[u64(p.id),addr(kp.payer.publicKey()),addr(kp.covered.publicKey()),str('Jackson'),i128(60n*U)]);
proof.txs.cover_contribute=r.hash;
row('cover counts toward match threshold, total 60', Number(S.scValToNative(r.returnValue))/1e7===60);
r=await invoke(kp.payer,C,'get_cover',[u64(p.id),addr(kp.payer.publicKey()),addr(kp.covered.publicKey())]);
const cover=S.scValToNative(r.returnValue);
row('get_cover attribution on-chain', cover && cover.covered_name==='Jackson' && Number(cover.amount)/1e7===60, JSON.stringify(cover,(k,v)=>typeof v==='bigint'?String(v):v));
r=await invoke(kp.payer,C,'get_contribution',[u64(p.id),addr(kp.covered.publicKey())]);
row('covered person holds no contribution', Number(S.scValToNative(r.returnValue))===0);
const selfCover=await invoke(kp.payer,C,'contribute_for',[u64(p.id),addr(kp.payer.publicKey()),addr(kp.payer.publicKey()),str('Tunde'),i128(1n*U)],true);
row('self-cover rejected #23', selfCover.failed && /#23/.test(selfCover.error), selfCover.error.slice(0,80));
const benBefore=await usdcBalance(kp.beneficiary.publicKey());
r=await invoke(kp.beneficiary,C,'claim',[u64(p.id),addr(kp.beneficiary.publicKey()),bytes(Buffer.from(CODE))]);
proof.txs.claim=r.hash;
row('claim pays 100 incl covered 60 + match 40', Number(S.scValToNative(r.returnValue))/1e7===100 && (await usdcBalance(kp.beneficiary.publicKey()))-benBefore===100);
// Pool 1: missed deadline, refund to payer not covered (short deadline)
p=await createPool('Cover refund bill',1000,40); proof.txs.create_refund_pool=p.hash;
r=await invoke(kp.payer,C,'contribute_for',[u64(p.id),addr(kp.payer.publicKey()),addr(kp.covered.publicKey()),str('Jackson'),i128(30n*U)]);
proof.txs.cover_refund_pool=r.hash;
const payerBefore=await usdcBalance(kp.payer.publicKey());
console.log('waiting for deadline...'); await new Promise(r=>setTimeout(r,45000));
r=await invoke(kp.organizer,C,'refund',[u64(p.id),addr(kp.covered.publicKey())]);
row('refund to covered person pays 0', Number(S.scValToNative(r.returnValue))===0 && (await usdcBalance(kp.covered.publicKey()))===0);
r=await invoke(kp.organizer,C,'refund',[u64(p.id),addr(kp.payer.publicKey())]);
proof.txs.refund_payer=r.hash;
row('refund pays payer 30 exact', Number(S.scValToNative(r.returnValue))/1e7===30 && (await usdcBalance(kp.payer.publicKey()))-payerBefore===30);
r=await invoke(kp.organizer,C,'refund',[u64(p.id),addr(kp.payer.publicKey())]);
row('repeat refund pays 0', Number(S.scValToNative(r.returnValue))===0);
// Pool 2: cancel refunds payer
p=await createPool('Cover cancel bill',1000); proof.txs.create_cancel_pool=p.hash;
r=await invoke(kp.bob,C,'contribute_for',[u64(p.id),addr(kp.bob.publicKey()),addr(kp.covered.publicKey()),str('Jackson'),i128(25n*U)]);
proof.txs.cover_cancel_pool=r.hash;
r=await invoke(kp.organizer,C,'cancel_pool',[u64(p.id),addr(kp.organizer.publicKey())]);
proof.txs.cancel_pool=r.hash;
r=await invoke(kp.organizer,C,'refund',[u64(p.id),addr(kp.covered.publicKey())]);
row('cancel refund to covered pays 0', Number(S.scValToNative(r.returnValue))===0);
r=await invoke(kp.organizer,C,'refund',[u64(p.id),addr(kp.bob.publicKey())]);
proof.txs.cancel_refund_payer=r.hash;
row('cancel refunds payer 25', Number(S.scValToNative(r.returnValue))/1e7===25);
// Pool 3: withdrawal vote waiver, payer exits covered money; covered cannot vote
p=await createPool('Cover exit bill',10000,86400*7); proof.txs.create_exit_pool=p.hash;
r=await invoke(kp.payer,C,'contribute_for',[u64(p.id),addr(kp.payer.publicKey()),addr(kp.covered.publicKey()),str('Jackson'),i128(30n*U)]);
proof.txs.cover_exit_pool=r.hash;
r=await invoke(kp.bob,C,'contribute',[u64(p.id),addr(kp.bob.publicKey()),i128(20n*U)]);
proof.txs.bob_exit_pool=r.hash;
r=await invoke(kp.payer,C,'request_withdrawal',[u64(p.id),addr(kp.payer.publicKey())]);
proof.txs.request_withdrawal=r.hash;
const coveredVote=await invoke(kp.covered,C,'approve_withdrawal',[u64(p.id),addr(kp.payer.publicKey()),addr(kp.covered.publicKey())],true);
row('covered person with no own money cannot vote #22', coveredVote.failed && /#22/.test(coveredVote.error));
r=await invoke(kp.bob,C,'approve_withdrawal',[u64(p.id),addr(kp.payer.publicKey()),addr(kp.bob.publicKey())]);
proof.txs.approve_withdrawal=r.hash;
row('sole other contributor vote is majority', Number(S.scValToNative(r.returnValue))===1);
r=await invoke(kp.payer,C,'withdraw',[u64(p.id),addr(kp.payer.publicKey())]);
proof.txs.withdraw=r.hash;
row('payer withdraws covered 30 exact', Number(S.scValToNative(r.returnValue))/1e7===30);
proof.finishedAt=new Date().toISOString();
proof.passed=proof.rows.filter(x=>x.ok).length; proof.total=proof.rows.length;
writeFileSync(new URL('../prep/proof-cover.json',import.meta.url),JSON.stringify(proof,null,2));
console.log(`\n${proof.passed}/${proof.total} rows passed. Contract ${C}`);

import * as S from '@stellar/stellar-sdk';
import { createHash } from 'node:crypto';
const SITE='https://getcuota.vercel.app', CONTRACT='CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E', TOKEN='CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const PASS=S.Networks.TESTNET, rpc=new S.rpc.Server('https://soroban-testnet.stellar.org'), horizon=new S.Horizon.Server('https://horizon-testnet.stellar.org');
const U=10_000_000n, CODE='WRON-GBEN-2026';
const org=S.Keypair.random(), ben=S.Keypair.random(), alice=S.Keypair.random(), random=S.Keypair.random();
async function fund(k){let r=await fetch(SITE+'/api/demo/fund',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:k.publicKey()})}).then(x=>x.json());
 if(r.needsTrustline){const a=await horizon.loadAccount(k.publicKey());const tx=new S.TransactionBuilder(a,{fee:'10000',networkPassphrase:PASS}).addOperation(S.Operation.changeTrust({asset:new S.Asset('USDC',r.assetIssuer)})).setTimeout(180).build();tx.sign(k);await horizon.submitTransaction(tx);
 r=await fetch(SITE+'/api/demo/fund',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:k.publicKey()})}).then(x=>x.json());} return r;}
const addr=p=>new S.Address(p).toScVal();
async function build(k,fn,args){const a=await rpc.getAccount(k.publicKey());const tx=new S.TransactionBuilder(a,{fee:'100000',networkPassphrase:PASS}).addOperation(S.Operation.invokeContractFunction({contract:CONTRACT,function:fn,args})).setTimeout(180).build();const sim=await rpc.simulateTransaction(tx);return{tx,sim};}
async function invoke(k,fn,args){const{tx,sim}=await build(k,fn,args);if(S.rpc.Api.isSimulationError(sim))throw new Error(sim.error);const asm=S.rpc.assembleTransaction(tx,sim).build();asm.sign(k);const sent=await rpc.sendTransaction(asm);
 for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,2000));const g=await rpc.getTransaction(sent.hash);if(g.status==='SUCCESS')return{hash:sent.hash,ret:g.returnValue?S.scValToNative(g.returnValue):undefined};if(g.status==='FAILED')throw new Error('failed '+sent.hash);}throw new Error('timeout');}
await fund(org);await fund(alice);await fund(random);
const created=await invoke(org,'create_pool',[addr(org.publicKey()),addr(ben.publicKey()),addr(TOKEN),S.nativeToScVal('Wrong beneficiary proof',{type:'string'}),S.nativeToScVal(10n*U,{type:'i128'}),S.nativeToScVal(BigInt(Math.floor(Date.now()/1000)+3600),{type:'u64'}),S.nativeToScVal(createHash('sha256').update(CODE).digest(),{type:'bytes'})]);
const poolId=Number(created.ret);
await invoke(alice,'contribute',[S.nativeToScVal(BigInt(poolId),{type:'u64'}),addr(alice.publicKey()),S.nativeToScVal(10n*U,{type:'i128'})]);
// random wallet + CORRECT code, simulation
const{sim}=await build(random,'claim',[S.nativeToScVal(BigInt(poolId),{type:'u64'}),addr(random.publicKey()),S.nativeToScVal(Buffer.from(CODE),{type:'bytes'})]);
console.log('pool',poolId,'createTx',created.hash);
console.log('random+correct-code sim error:',S.rpc.Api.isSimulationError(sim)?sim.error.slice(0,300):'NO ERROR - BAD');
// sponsor endpoint refusal with random-signed claim
const{tx,sim:sim2}=await build(random,'claim',[S.nativeToScVal(BigInt(poolId),{type:'u64'}),addr(random.publicKey()),S.nativeToScVal(Buffer.from(CODE),{type:'bytes'})]);
tx.sign(random);
const res=await fetch(SITE+'/api/sponsor/claim',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({poolId,claimCode:CODE,signedInnerXdr:tx.toXDR(),contractId:CONTRACT})});
console.log('sponsor refusal:',res.status,JSON.stringify(await res.json()));
console.log('beneficiary',ben.publicKey(),'random',random.publicKey());

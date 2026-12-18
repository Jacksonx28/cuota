// Crowd test: 16 fresh wallets fill pool 8 with varied decimal amounts.
// Run: node scripts/crowd-pool8.mjs (writes prep/proof-crowd-pool8.json)
import * as S from '@stellar/stellar-sdk';
import { writeFileSync } from 'node:fs';

const SITE = 'https://getcuota.vercel.app';
const CONTRACT = 'CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E';
const POOL = 8n;
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const proof = { network: 'testnet', feature: 'crowd-pool8', startedAt: new Date().toISOString(), contract: CONTRACT, pool: 8, rows: [], failures: [] };
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now()-t0)/1000).toFixed(1)}s]`, ...a);

// 15 fixed amounts, 16th computed to fill exactly.
const AMOUNTS = ['13','15.7','0.37','7.77','120.5','250','99.99','45.25','180.8','64.64','200.01','88.8','150.15','33.33','60.69'];
const toBase = s => { const [w,f=''] = s.split('.'); return BigInt(w)*10_000_000n + BigInt((f+'0000000').slice(0,7)); };
const fromBase = b => { const w=b/10_000_000n, f=(b%10_000_000n).toString().padStart(7,'0').replace(/0+$/,''); return f?`${w}.${f}`:`${w}`; };

function addLeeway(builder) {
  const data = builder.sorobanData; if (!data) return builder;
  const { resources, resourceFee } = data;
  const bump = (v,m,f) => Math.min(0xffffffff, Math.ceil(v*m)+f);
  const nextFee = (resourceFee*3n+1n)/2n + 100_000n;
  builder.setSorobanData(new S.SorobanDataBuilder(data)
    .setResources(bump(resources.instructions,1.25,100_000), bump(resources.diskReadBytes,1.25,4_096), bump(resources.writeBytes,2,8_192))
    .setResourceFee(nextFee).build());
  builder.baseFee = (BigInt(builder.baseFee)+(nextFee-resourceFee)).toString();
  return builder;
}
async function readPool(readerPk) {
  const acct = await rpc.getAccount(readerPk);
  const tx = new S.TransactionBuilder(acct,{fee:'100000',networkPassphrase:PASS})
    .addOperation(S.Operation.invokeContractFunction({contract:CONTRACT,function:'get_pool',args:[S.nativeToScVal(POOL,{type:'u64'})]}))
    .setTimeout(60).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error('get_pool: '+sim.error);
  return S.scValToNative(sim.result.retval);
}
async function api(path, body) {
  const res = await fetch(SITE+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  return { status: res.status, body: await res.json().catch(()=>({})) };
}
async function demoFund(k) {
  for (let attempt=0; attempt<4; attempt++) {
    let r = await api('/api/demo/fund',{address:k.publicKey()});
    if (r.status===429) { log('demo fund 429, waiting 65s'); await sleep(65_000); continue; }
    if (!r.body.ok) throw new Error('demo fund: '+JSON.stringify(r.body));
    if (r.body.needsTrustline) {
      const acct = await horizon.loadAccount(k.publicKey());
      const tx = new S.TransactionBuilder(acct,{fee:'10000',networkPassphrase:PASS})
        .addOperation(S.Operation.changeTrust({asset:new S.Asset('USDC',r.body.assetIssuer)}))
        .setTimeout(180).build();
      tx.sign(k); await horizon.submitTransaction(tx);
      r = await api('/api/demo/fund',{address:k.publicKey()});
      if (r.status===429) { log('demo fund2 429, waiting 65s'); await sleep(65_000);
        r = await api('/api/demo/fund',{address:k.publicKey()}); }
      if (!r.body.ok) throw new Error('demo fund2: '+JSON.stringify(r.body));
    }
    return r.body;
  }
  throw new Error('demo fund rate limited after retries');
}
async function contribute(k, base) {
  let lastErr;
  for (let attempt=1; attempt<=3; attempt++) {
    try {
      const acct = await rpc.getAccount(k.publicKey());
      const tx0 = new S.TransactionBuilder(acct,{fee:'100000',networkPassphrase:PASS})
        .addOperation(S.Operation.invokeContractFunction({contract:CONTRACT,function:'contribute',
          args:[S.nativeToScVal(POOL,{type:'u64'}), new S.Address(k.publicKey()).toScVal(), S.nativeToScVal(base,{type:'i128'})]}))
        .setTimeout(180).build();
      const sim = await rpc.simulateTransaction(tx0);
      if (S.rpc.Api.isSimulationError(sim)) throw new Error('sim: '+sim.error);
      const tx = addLeeway(S.rpc.assembleTransaction(tx0,sim)).build();
      tx.sign(k);
      const sent = await rpc.sendTransaction(tx);
      if (sent.status==='ERROR') throw new Error('send: '+JSON.stringify(sent.errorResult));
      for (let i=0;i<40;i++) {
        await sleep(2000);
        const got = await rpc.getTransaction(sent.hash);
        if (got.status==='SUCCESS') return { hash: sent.hash, attempt };
        if (got.status==='FAILED') throw new Error('onchain fail '+sent.hash);
      }
      throw new Error('timeout '+sent.hash);
    } catch (e) { lastErr=e; log('contribute retry', k.publicKey().slice(0,8), attempt, e.message.slice(0,120)); await sleep(3000*attempt); }
  }
  throw lastErr;
}

const reader = S.Keypair.random();
await rpc.requestAirdrop(reader.publicKey()).catch(()=>{});
const pool = await readPool(reader.publicKey());
log('pool raw keys', Object.keys(pool));
const target = BigInt(pool.target), raised = BigInt(pool.total_contributed ?? pool.raised ?? 0n);
const deadline = Number(pool.deadline);
proof.poolBefore = { name: pool.name, target: fromBase(target), raised: fromBase(raised),
  deadline: new Date(deadline*1000).toISOString(), token: pool.token, claimed: pool.claimed, cancelled: pool.cancelled,
  organizer: pool.organizer, beneficiary: pool.beneficiary, contributors: (pool.contributors||[]).length };
log('pool before', JSON.stringify(proof.poolBefore));
if (pool.claimed || pool.cancelled || deadline*1000 < Date.now()) { console.log('POOL NOT OPEN'); process.exit(2); }
const remaining = target - raised;
const fixedSum = AMOUNTS.reduce((a,s)=>a+toBase(s),0n);
const last = remaining - fixedSum;
if (last <= 0n) throw new Error('amounts overshoot remaining');
const amounts = [...AMOUNTS, fromBase(last)];
log('amounts', amounts.join(', '), 'sum', fromBase(amounts.reduce((a,s)=>a+toBase(s),0n)), 'remaining', fromBase(remaining));

const wallets = amounts.map(()=>S.Keypair.random());
// Fund in batches of 8 (16 demo-fund calls < 20/min caller limit), wait between.
for (let i=0;i<wallets.length;i+=8) {
  const batch = wallets.slice(i,i+8);
  for (const k of batch) { for(let a=0;;a++){ try{ await demoFund(k); break; }catch(e){ if(a>=3) throw e; log('fund retry',k.publicKey().slice(0,8),e.message.slice(0,80)); await sleep(5000);} } log('funded', k.publicKey().slice(0,8)); }
  if (i+8 < wallets.length) { log('waiting 65s for demo-fund rate window'); await sleep(65_000); }
}
// Contribute in parallel batches of 4.
for (let i=0;i<wallets.length;i+=4) {
  const batch = wallets.slice(i,i+4);
  const started = Date.now();
  const results = await Promise.allSettled(batch.map((k,j)=>contribute(k, toBase(amounts[i+j]))));
  results.forEach((r,j)=>{
    const row = { wallet: batch[j].publicKey(), amount: amounts[i+j],
      tx: r.status==='fulfilled'?r.value.hash:null, attempt: r.status==='fulfilled'?r.value.attempt:null,
      error: r.status==='rejected'?String(r.reason.message||r.reason).slice(0,200):null };
    proof.rows.push(row);
    if (row.error) proof.failures.push(row);
    log('contributed', row.amount, row.wallet.slice(0,8), row.tx?row.tx.slice(0,12):'FAIL '+row.error);
  });
  log(`batch ${i/4+1} took ${((Date.now()-started)/1000).toFixed(1)}s`);
}
const after = await readPool(reader.publicKey());
proof.poolAfter = { raised: fromBase(BigInt(after.total_contributed ?? after.raised ?? 0n)),
  contributors: (after.contributors||[]).length, claimed: after.claimed, cancelled: after.cancelled };
proof.elapsedSec = ((Date.now()-t0)/1000).toFixed(1);
log('pool after', JSON.stringify(proof.poolAfter), 'elapsed', proof.elapsedSec+'s');
writeFileSync(new URL('../prep/proof-crowd-pool8.json', import.meta.url), JSON.stringify(proof,null,2));
console.log('DONE failures=', proof.failures.length);

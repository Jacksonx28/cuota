// Cuota crowd / stress pools A-D on the CURRENT live testnet contract.
// Jackson's direction 2026-12-18: "we just create more and more and we
// handle numbers" for market-fit proof. These are scripted fresh-wallet
// stress tests, honestly named as such on-chain. They are NOT real
// users and must never be described as such. Friendsgiving (3 real
// people, pool 1 on an earlier contract) stays separate in every doc.
//
//   A  match + cover crowd pool, 16 wallets, claimed at zero XLM
//   B  missed-target crowd pool, 14 wallets, all pull refunds +
//      matcher refund after the deadline
//   C  overfund crowd pool, 15 wallets, claimed at exactly target,
//      pro-rata excess returned to every contributor
//   D  cancelled crowd pool, 14 wallets, all refunds + matcher refund
//
// Pool 8 (16 wallets, 1,345/1,345 exact fill, claimed) already exists:
// prep/proof-crowd-pool8.json, scripts/crowd-pool8.mjs. This script
// aggregates pool 8 + A-D in the proof it writes.
//
// Run:  node scripts/crowd-pools.mjs            (all four pools)
//       node scripts/crowd-pools.mjs --dry-run  (plan + sums, no network)
//       node scripts/crowd-pools.mjs --only A,C
// Writes prep/proof-crowd-pools.json (incrementally, after each pool)
// and prep/crowd-aggregate-snippet.md (paste-ready honest numbers).
// Receipt nickname labels: ~65-70% of contributors get a varied
// nickname label in the proof for receipt rendering variety, the rest
// blank (wallet id only). Labels are not identities or real users.
const NICKNAMES = ['mika','junho','sofia.r','leo_m','priya','tomas','zainab','kenji','lucia','omar.f','nina','felix','amara','diego','hana','ivan.p','maya','soren','lila','mateo','yuki','clara','ravi','ines','noah.k','tara','elias','mira','jonas','aisha','pavel','ren','camila','hugo','sana','milo','vera','kofi','lena','arjun','bibi','stefan','yara','otto','nala'];
let nicknameIdx = 0;
const receiptNameFor = i => (i % 3 !== 2 ? NICKNAMES[nicknameIdx++ % NICKNAMES.length] : null);
// Fresh wallet secrets + claim codes go to .secrets/ (gitignored) for
// recovery only; they are never written to the proof or committed.
// Testnet only, own test token, no real money, no Jackson signatures.
import * as S from '@stellar/stellar-sdk';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const SITE = process.env.CUOTA_SITE ?? 'https://getcuota.vercel.app';
const CONTRACT = 'CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E';
const CONTRACT_TAG = 'ccd3zv';
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

const toBase = s => { const [w, f = ''] = String(s).split('.'); return BigInt(w) * 10_000_000n + BigInt((f + '0000000').slice(0, 7)); };
const fromBase = b => { b = BigInt(b); const w = b / 10_000_000n, f = (b % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, ''); return f ? `${w}.${f}` : `${w}`; };
const sumBase = arr => arr.reduce((a, s) => a + toBase(s), 0n);
const addr = pk => new S.Address(pk).toScVal();
const i128 = base => S.nativeToScVal(BigInt(base), { type: 'i128' });
const u64 = n => S.nativeToScVal(BigInt(n), { type: 'u64' });
const str = t => S.nativeToScVal(t, { type: 'string' });
const bytes = b => S.nativeToScVal(b, { type: 'bytes' });
const sha = t => createHash('sha256').update(t).digest();

// ---------------------------------------------------------------- plan
const PLANS = {
  A: {
    key: 'A', scenario: 'match-cover-claim',
    name: 'Crowd stress test: match and cover',
    target: '1000', match: '200', matchThreshold: '650',
    amounts: ['12.34', '25.5', '7.77', '99.99', '45.25', '120.5', '33.33', '64.64',
      '88.8', '150.15', '21.21', '55.55', '9.99', '41.41', '18.18', '5.39'],
    covers: { 3: 'covered share A1 (stress test)', 9: 'covered share A2 (stress test)' },
    deadlineSecs: 7200, claim: true,
  },
  B: {
    key: 'B', scenario: 'missed-target-refunds',
    name: 'Crowd stress test: missed target refunds',
    target: '1500', match: '120', matchThreshold: '900',
    amounts: ['8.88', '19.19', '42.42', '77.77', '15.15', '63.63', '29.29', '91.91',
      '11.11', '54.54', '36.36', '84.84', '23.23', '58.58'],
    covers: {}, deadlineSecs: 360, claim: false, missed: true,
  },
  C: {
    key: 'C', scenario: 'overfund-excess',
    name: 'Crowd stress test: overfund excess',
    target: '700', match: null, matchThreshold: null,
    amounts: ['14.14', '27.27', '5.55', '110.11', '48.48', '135.35', '39.39', '72.72',
      '95.95', '160.16', '24.24', '61.61', '17.17', '52.52', '79.79'],
    covers: { 9: 'covered share C1 (stress test)' },
    deadlineSecs: 7200, claim: true, excess: true,
  },
  D: {
    key: 'D', scenario: 'cancelled-refunds',
    name: 'Crowd stress test: cancelled refunds',
    target: '1200', match: '90', matchThreshold: '800',
    amounts: ['9.09', '21.21', '38.38', '66.66', '13.13', '57.57', '31.31', '82.82',
      '16.16', '49.49', '44.44', '73.73', '26.26', '51.51'],
    covers: {}, deadlineSecs: 7200, claim: false, cancel: true,
  },
};
for (const p of Object.values(PLANS)) {
  p.contributed = fromBase(sumBase(p.amounts));
  p.effective = fromBase(sumBase(p.amounts) + (p.match && p.scenario === 'match-cover-claim' ? toBase(p.match) : 0n));
  if (p.amounts.some(a => toBase(a) <= 0n || toBase(a) >= toBase('500')))
    throw new Error(`plan ${p.key}: amount outside demo-fund range`);
}
if (PLANS.A.effective !== PLANS.A.target) throw new Error('plan A must fill exactly with match');
if (toBase(PLANS.B.contributed) >= toBase(PLANS.B.matchThreshold)) throw new Error('plan B match must stay locked');
if (toBase(PLANS.C.contributed) <= toBase(PLANS.C.target)) throw new Error('plan C must overfund');
if (toBase(PLANS.D.contributed) >= toBase(PLANS.D.target)) throw new Error('plan D must be cancellable');

const POOL8 = { pool: 8, contributorWallets: 16, contributions: 16, contributedTestUsdc: '1345',
  scenario: 'exact-fill-claim', proof: 'prep/proof-crowd-pool8.json',
  url: `${SITE}/pool/8?c=${CONTRACT_TAG}` };

function aggregate(pools) {
  const done = pools.filter(p => p && !p.error);
  const contribWallets = POOL8.contributorWallets + done.reduce((a, p) => a + p.contributorWallets, 0);
  const contributions = POOL8.contributions + done.reduce((a, p) => a + p.contributions.length, 0);
  const contributed = toBase(POOL8.contributedTestUsdc) + done.reduce((a, p) => a + toBase(p.contributedTestUsdc), 0n);
  const matched = done.reduce((a, p) => a + (p.match ? toBase(p.match.amount) : 0n), 0n);
  return {
    crowdPools: 1 + done.length,
    scenarios: [POOL8.scenario, ...done.map(p => p.scenario)],
    contributorWallets: contribWallets,
    contributions,
    matchTranches: done.filter(p => p.match).length,
    contributedTestUsdc: fromBase(contributed),
    matchedTestUsdc: fromBase(matched),
    totalIntoEscrowTestUsdc: fromBase(contributed + matched),
    note: 'Scripted fresh-wallet crowd/stress tests on Stellar testnet with our own test token. Not real users. Friendsgiving (3 real people) is separate and not counted here.',
  };
}

const args = process.argv.slice(2);
if (args.includes('--dry-run')) {
  for (const p of Object.values(PLANS))
    console.log(p.key, p.name, '| target', p.target, '| wallets', p.amounts.length,
      '| contributed', p.contributed, '| match', p.match ?? '-', '| covers', Object.keys(p.covers).length);
  console.log('projected aggregate incl pool 8:', JSON.stringify(aggregate(
    Object.values(PLANS).map(p => ({ scenario: p.scenario, contributorWallets: p.amounts.length,
      contributions: p.amounts, contributedTestUsdc: p.contributed,
      match: p.match ? { amount: p.match } : null }))), null, 2));
  process.exit(0);
}
const onlyIdx = args.indexOf('--only');
const selected = onlyIdx >= 0 ? args[onlyIdx + 1].split(',').map(s => s.trim().toUpperCase()) : ['A', 'B', 'C', 'D'];

// ------------------------------------------------------------ tx helpers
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
async function buildInvoke(kp, method, fnArgs) {
  const acct = await rpc.getAccount(kp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '100000', networkPassphrase: PASS })
    .addOperation(S.Operation.invokeContractFunction({ contract: CONTRACT, function: method, args: fnArgs }))
    .setTimeout(180).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(`sim ${method}: ${sim.error}`);
  return addLeeway(S.rpc.assembleTransaction(tx, sim)).build();
}
// Retries only where the previous attempt provably did not land
// (simulation/send rejection, on-chain FAILED). A poll timeout throws
// with the hash so nothing non-idempotent is ever blindly resubmitted.
async function invoke(kp, method, fnArgs, label) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const tx = await buildInvoke(kp, method, fnArgs);
      tx.sign(kp);
      const sent = await rpc.sendTransaction(tx);
      if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER')
        throw new Error(`send ${method}: ${sent.status} ${JSON.stringify(sent.errorResult ?? '')}`);
      for (let i = 0; i < 45; i++) {
        await sleep(2000);
        const got = await rpc.getTransaction(sent.hash);
        if (got.status === 'SUCCESS')
          return { hash: sent.hash, attempt, ret: got.returnValue ? S.scValToNative(got.returnValue) : undefined };
        if (got.status === 'FAILED') throw new Error(`onchain fail ${method} ${sent.hash}`);
      }
      throw new Error(`timeout ${method} ${sent.hash} (may still land; not resubmitting)`);
    } catch (e) {
      lastErr = e;
      if (/timeout/.test(e.message)) throw e;
      log('invoke retry', label ?? method, attempt, e.message.slice(0, 140));
      await sleep(3000 * attempt);
    }
  }
  throw lastErr;
}
async function read(readerKp, method, fnArgs = []) {
  const acct = await rpc.getAccount(readerKp.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '100000', networkPassphrase: PASS })
    .addOperation(S.Operation.invokeContractFunction({ contract: CONTRACT, function: method, args: fnArgs }))
    .setTimeout(60).build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(`read ${method}: ${sim.error}`);
  return S.scValToNative(sim.result.retval);
}
const poolState = async (readerKp, poolId) => {
  const p = await read(readerKp, 'get_pool', [u64(poolId)]);
  const eff = await read(readerKp, 'effective_total', [u64(poolId)]);
  return {
    name: p.name, target: fromBase(p.target), contributed: fromBase(p.total_contributed),
    effective: fromBase(eff), matchAmount: fromBase(p.match_amount), matchUnlocked: !!p.match_unlocked,
    matchRefunded: !!p.match_refunded, claimed: !!p.claimed, cancelled: !!p.cancelled,
    contributors: (p.contributors || []).length,
    excessRefunded: fromBase(p.excess_refunded_total ?? 0n), excessClaims: Number(p.excess_claims ?? 0),
    deadline: new Date(Number(p.deadline) * 1000).toISOString(),
    organizer: p.organizer, beneficiary: p.beneficiary,
  };
};
async function balances(pk) {
  const a = await horizon.loadAccount(pk).catch(() => null);
  if (!a) return { exists: false, usdc: null, xlm: null };
  const b = a.balances.find(x => x.asset_code === 'USDC');
  return { exists: true, usdc: b ? b.balance : '0',
    xlm: a.balances.find(x => x.asset_type === 'native')?.balance ?? '0' };
}

// ------------------------------------------------------------- API + fund
async function api(path, body) {
  const res = await fetch(SITE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
// Client-side guard for the live 20/min demo-fund caller limit: stay at
// 14 calls per rolling 65s (parallel batches can overshoot the check
// by up to a batch) so we never eat a 429 window.
const demoCallTimes = [];
async function demoFundCall(pk) {
  for (;;) {
    const cutoff = Date.now() - 65_000;
    while (demoCallTimes.length && demoCallTimes[0] < cutoff) demoCallTimes.shift();
    if (demoCallTimes.length < 14) break;
    const wait = demoCallTimes[0] + 65_000 - Date.now();
    log('demo-fund rate guard, waiting', Math.ceil(wait / 1000) + 's');
    await sleep(Math.max(wait, 1000));
  }
  demoCallTimes.push(Date.now());
  const r = await api('/api/demo/fund', { address: pk });
  if (r.status === 429) { log('demo fund 429 despite guard, waiting 65s'); await sleep(65_000); return demoFundCall(pk); }
  if (!r.body.ok) throw new Error('demo fund: ' + JSON.stringify(r.body).slice(0, 200));
  return r.body;
}
let assetIssuer = null;
async function getAssetIssuer() {
  if (assetIssuer) return assetIssuer;
  const r = await fetch(`${SITE}/api/sponsor/onboard`).then(x => x.json());
  if (!r.assetIssuer) throw new Error('sponsor onboard GET gave no assetIssuer');
  assetIssuer = r.assetIssuer;
  return assetIssuer;
}
async function friendbot(kp) {
  for (let a = 1; a <= 4; a++) {
    const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`).catch(() => null);
    if (res?.ok) return;
    if (await horizon.loadAccount(kp.publicKey()).catch(() => null)) return;
    log('friendbot retry', kp.publicKey().slice(0, 8), a);
    await sleep(4000 * a);
  }
  throw new Error('friendbot failed ' + kp.publicKey());
}
// Fund spenders: friendbot + trustline ourselves (parallel, distinct
// accounts), then ONE demo-fund call each (parallel batches of 6; the
// issuer queue server-side serialises the top-up, proven in
// scripts/parallel-demo-test.mjs). Falls back to the classic two-step
// demo flow per wallet if anything looks off.
async function fundSpenders(wallets, label) {
  const issuer = await getAssetIssuer();
  const asset = new S.Asset('USDC', issuer);
  for (let i = 0; i < wallets.length; i += 8)
    await Promise.all(wallets.slice(i, i + 8).map(friendbot));
  for (let i = 0; i < wallets.length; i += 8) {
    await Promise.all(wallets.slice(i, i + 8).map(async kp => {
      const acct = await horizon.loadAccount(kp.publicKey());
      if (acct.balances.some(b => b.asset_code === 'USDC' && b.asset_issuer === issuer)) return;
      const tx = new S.TransactionBuilder(acct, { fee: '10000', networkPassphrase: PASS })
        .addOperation(S.Operation.changeTrust({ asset })).setTimeout(180).build();
      tx.sign(kp);
      await horizon.submitTransaction(tx);
    }));
  }
  for (let i = 0; i < wallets.length; i += 6) {
    const batch = wallets.slice(i, i + 6);
    const results = await Promise.allSettled(batch.map(kp => demoFundCall(kp.publicKey())));
    for (let j = 0; j < batch.length; j++) {
      if (results[j].status === 'rejected' || results[j].value?.needsTrustline) {
        log('demo fund fallback (two-step)', label, batch[j].publicKey().slice(0, 8));
        let r = await demoFundCall(batch[j].publicKey());
        if (r.needsTrustline) throw new Error('trustline still missing after setup ' + batch[j].publicKey());
      }
    }
    log('funded batch', label, `${Math.min(i + 6, wallets.length)}/${wallets.length}`);
  }
  for (const kp of wallets) {
    const b = await balances(kp.publicKey());
    if (!b.exists || Number(b.usdc) < 499) throw new Error(`funding incomplete ${kp.publicKey()} ${JSON.stringify(b)}`);
  }
}

// ---------------------------------------------------------- zero-XLM claim
async function zeroXlmClaim(poolId, beneficiary, code) {
  const status = await fetch(`${SITE}/api/sponsor/onboard?poolId=${poolId}`).then(r => r.json());
  if (!status.sponsorAddress || !status.assetIssuer) throw new Error('sponsor onboard GET incomplete');
  const sponsorAcct = await horizon.loadAccount(status.sponsorAddress);
  const onboardTx = new S.TransactionBuilder(sponsorAcct, { fee: '10000', networkPassphrase: PASS })
    .addOperation(S.Operation.beginSponsoringFutureReserves({ sponsoredId: beneficiary.publicKey() }))
    .addOperation(S.Operation.createAccount({ destination: beneficiary.publicKey(), startingBalance: '0' }))
    .addOperation(S.Operation.changeTrust({ asset: new S.Asset('USDC', status.assetIssuer), source: beneficiary.publicKey() }))
    .addOperation(S.Operation.endSponsoringFutureReserves({ source: beneficiary.publicKey() }))
    .setTimeout(180).build();
  onboardTx.sign(beneficiary);
  let r = await api('/api/sponsor/onboard', { poolId, claimCode: code, signedXdr: onboardTx.toXDR(), contractId: CONTRACT });
  if (!r.body.ok) throw new Error('sponsor onboard: ' + JSON.stringify(r.body).slice(0, 200));
  const onboardTxHash = r.body.txHash ?? null;
  const pre = await balances(beneficiary.publicKey());
  const claimTx = await buildInvoke(beneficiary, 'claim',
    [u64(poolId), addr(beneficiary.publicKey()), bytes(Buffer.from(code, 'utf8'))]);
  claimTx.sign(beneficiary);
  r = await api('/api/sponsor/claim', { poolId, claimCode: code, signedInnerXdr: claimTx.toXDR(), contractId: CONTRACT });
  if (!r.body.ok) throw new Error('sponsor claim: ' + JSON.stringify(r.body).slice(0, 200));
  await sleep(3000);
  const post = await balances(beneficiary.publicKey());
  return { onboardTx: onboardTxHash, claimTx: r.body.txHash ?? null,
    beneficiaryXlmBeforeClaim: pre.xlm, beneficiaryUsdcAfterClaim: post.usdc,
    beneficiaryXlmAfterClaim: post.xlm };
}

// ------------------------------------------------------------ page checks
async function checkPages(poolId, plan) {
  const url = `${SITE}/pool/${poolId}?c=${CONTRACT_TAG}`;
  const receiptUrl = `${SITE}/pool/${poolId}/receipt?c=${CONTRACT_TAG}`;
  const fetchRetry = async u => {
    let last = { status: 0, text: '' };
    for (let i = 0; i < 5; i++) {
      const res = await fetch(u).catch(() => null);
      if (res) { last = { status: res.status, text: await res.text() }; if (res.status === 200) return last; }
      await sleep(8000);
    }
    return last;
  };
  const page = await fetchRetry(url);
  const receipt = await fetchRetry(receiptUrl);
  const statusWords = ['Paid', 'Cancelled', 'Refunded', 'Expired', 'Open', 'Collecting'];
  const found = statusWords.filter(w => new RegExp(w, 'i').test(page.text));
  return {
    url, receiptUrl,
    poolPageStatus: page.status, receiptStatus: receipt.status,
    titleOnPage: page.text.includes(plan.name),
    statusWordsOnPage: found,
    receiptHasDate: /\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 2026/.test(receipt.text),
    targetOnReceipt: receipt.text.includes(plan.target) || receipt.text.includes(Number(plan.target).toLocaleString('en-US')),
  };
}

// ------------------------------------------------------------------- pools
const proof = {
  network: 'testnet', feature: 'crowd-stress-pools',
  honesty: 'Scripted fresh-wallet crowd/stress tests. Not real users, not strangers, no real money. Own test token (not Circle USDC). Friendsgiving (3 real people) is separate and excluded from these totals.',
  startedAt: new Date().toISOString(), site: SITE, contract: CONTRACT, contractTag: CONTRACT_TAG, token: TOKEN,
  pool8: POOL8, pools: [], failures: [],
};
const proofUrl = new URL('../prep/proof-crowd-pools.json', import.meta.url);
const snippetUrl = new URL('../prep/crowd-aggregate-snippet.md', import.meta.url);
function saveProof() {
  proof.aggregate = aggregate(proof.pools);
  proof.updatedAt = new Date().toISOString();
  writeFileSync(proofUrl, JSON.stringify(proof, null, 2));
  const a = proof.aggregate;
  const lines = proof.pools.filter(p => !p.error).map(p =>
    `- Pool ${p.poolId} (${p.scenario}): ${p.contributorWallets} wallets, ${p.contributedTestUsdc} contributed` +
    `${p.match ? ` + ${p.match.amount} match` : ''} test USDC, target ${p.target}. ${p.pages?.url ?? ''}`).join('\n');
  writeFileSync(snippetUrl, `# Crowd/stress aggregate (generated ${proof.updatedAt})

${a.note}

Across ${a.crowdPools} scripted crowd/stress pools on the current testnet
contract (${CONTRACT}), including pool 8:
${a.contributorWallets} fresh contributor wallets, ${a.contributions} contributions,
${a.matchTranches} conditional match tranches, ${a.contributedTestUsdc} test USDC
contributed + ${a.matchedTestUsdc} matched = ${a.totalIntoEscrowTestUsdc} test USDC
into escrow. Scenarios completed: ${a.scenarios.join(', ')}.
Friendsgiving (3 real people, 981 of 690, claimed) is separate and not
counted in any number above. Full hashes: prep/proof-crowd-pools.json
and prep/proof-crowd-pool8.json.

${lines}
`);
}
function saveSecrets(planKey, data) {
  const dir = new URL('../.secrets/', import.meta.url);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(new URL(`crowd-pool-${planKey}.json`, dir), JSON.stringify(data, null, 2));
}

async function runPool(plan) {
  const started = Date.now();
  const organizer = S.Keypair.random();
  const beneficiary = S.Keypair.random(); // no account: zero-XLM claim path
  const matcher = plan.match ? S.Keypair.random() : null;
  const contributors = plan.amounts.map(() => S.Keypair.random());
  const covered = Object.keys(plan.covers).map(() => S.Keypair.random());
  const code = `CRWD-${plan.key}${plan.scenario.slice(0, 3).toUpperCase()}-2026`.slice(0, 14);
  saveSecrets(plan.key, { code, organizer: organizer.secret(), beneficiary: beneficiary.secret(),
    matcher: matcher?.secret() ?? null, contributors: contributors.map(k => k.secret()) });
  const rec = {
    key: plan.key, scenario: plan.scenario, name: plan.name, target: plan.target,
    contributorWallets: contributors.length, contributedTestUsdc: plan.contributed,
    match: plan.match ? { amount: plan.match, threshold: plan.matchThreshold, matcher: matcher.publicKey() } : null,
    organizer: organizer.publicKey(), beneficiary: beneficiary.publicKey(),
    covers: Object.entries(plan.covers).map(([idx, name], i) => ({
      payer: contributors[Number(idx)].publicKey(), coveredFor: covered[i].publicKey(),
      coveredName: name, amount: plan.amounts[Number(idx)] })),
    contributions: [], txs: {}, checks: [], startedAt: new Date().toISOString(),
  };
  const check = (name, ok, detail = '') => { rec.checks.push({ name, ok, detail }); log(ok ? 'PASS' : 'FAIL', plan.key, name, detail); if (!ok) proof.failures.push({ pool: plan.key, name, detail }); };

  await friendbot(organizer);
  await fundSpenders([...contributors, ...(matcher ? [matcher] : [])], plan.key);

  const deadline = now() + plan.deadlineSecs;
  const created = await invoke(organizer, 'create_pool',
    [addr(organizer.publicKey()), addr(beneficiary.publicKey()), addr(TOKEN), str(plan.name),
     i128(toBase(plan.target)), u64(deadline), bytes(sha(code))], `${plan.key} create`);
  const poolId = Number(created.ret);
  rec.poolId = poolId; rec.txs.create_pool = created.hash;
  rec.deadline = new Date(deadline * 1000).toISOString();
  log(plan.key, 'pool', poolId, plan.name, 'target', plan.target);

  if (matcher) {
    const m = await invoke(matcher, 'fund_match',
      [u64(poolId), addr(matcher.publicKey()), i128(toBase(plan.match)), i128(toBase(plan.matchThreshold)), u64(deadline)],
      `${plan.key} match`);
    rec.txs.fund_match = m.hash;
  }

  // Contributions in parallel batches of 4 (proven in crowd-pool8.mjs).
  const coverIdx = Object.keys(plan.covers).map(Number);
  for (let i = 0; i < contributors.length; i += 4) {
    const batch = contributors.slice(i, i + 4);
    const results = await Promise.allSettled(batch.map((kp, j) => {
      const idx = i + j;
      if (coverIdx.includes(idx)) {
        const ci = coverIdx.indexOf(idx);
        return invoke(kp, 'contribute_for',
          [u64(poolId), addr(kp.publicKey()), addr(covered[ci].publicKey()), str(plan.covers[idx]), i128(toBase(plan.amounts[idx]))],
          `${plan.key} cover ${idx}`);
      }
      return invoke(kp, 'contribute', [u64(poolId), addr(kp.publicKey()), i128(toBase(plan.amounts[idx]))],
        `${plan.key} contrib ${idx}`);
    }));
    results.forEach((r, j) => {
      const idx = i + j;
      const row = { wallet: batch[j].publicKey(), amount: plan.amounts[idx],
        cover: coverIdx.includes(idx), receiptName: receiptNameFor(idx), tx: r.status === 'fulfilled' ? r.value.hash : null,
        attempt: r.status === 'fulfilled' ? r.value.attempt : null,
        error: r.status === 'rejected' ? String(r.reason.message || r.reason).slice(0, 200) : null };
      rec.contributions.push(row);
      if (row.error) proof.failures.push({ pool: plan.key, name: `contribution ${idx}`, detail: row.error });
      log(plan.key, 'contributed', row.amount, row.tx ? row.tx.slice(0, 12) : 'FAIL ' + row.error);
    });
  }
  let state = await poolState(organizer, poolId);
  rec.stateAfterContributions = state;
  check('contributed total', state.contributed === plan.contributed, `${state.contributed} vs ${plan.contributed}`);
  check('contributor count', state.contributors === contributors.length, String(state.contributors));

  if (plan.claim) {
    check('effective reaches target', toBase(state.effective) >= toBase(plan.target), state.effective);
    if (plan.match) check('match unlocked', state.matchUnlocked === true);
    const claim = await zeroXlmClaim(poolId, beneficiary, code);
    rec.txs.sponsor_onboard = claim.onboardTx;
    rec.txs.claim = claim.claimTx;
    rec.claim = claim;
    check('beneficiary claimed exactly target', Number(claim.beneficiaryUsdcAfterClaim) === Number(plan.target),
      claim.beneficiaryUsdcAfterClaim);
    check('beneficiary zero XLM before and after claim',
      Number(claim.beneficiaryXlmBeforeClaim) === 0 && Number(claim.beneficiaryXlmAfterClaim) === 0,
      `${claim.beneficiaryXlmBeforeClaim} -> ${claim.beneficiaryXlmAfterClaim}`);
  }

  if (plan.excess) {
    const excess = toBase(plan.contributed) - toBase(plan.target);
    rec.excessTestUsdc = fromBase(excess);
    rec.excessRefunds = [];
    // Sequential: each excess_refund writes pool excess accounting, and
    // the last source sweeps rounding dust. Anyone may trigger; each
    // contributor triggers their own so the tx source is distinct.
    let paid = 0n;
    for (let i = 0; i < contributors.length; i++) {
      const r = await invoke(contributors[i], 'excess_refund', [u64(poolId), addr(contributors[i].publicKey())],
        `${plan.key} excess ${i}`);
      const amt = BigInt(r.ret ?? 0n); paid += amt;
      rec.excessRefunds.push({ wallet: contributors[i].publicKey(), contributed: plan.amounts[i],
        excessReturned: fromBase(amt), tx: r.hash });
      log(plan.key, 'excess', plan.amounts[i], '->', fromBase(amt));
    }
    rec.excessReturnedTotal = fromBase(paid);
    check('excess refunds sum exactly to overfund', paid === excess, `${fromBase(paid)} vs ${fromBase(excess)}`);
    const again = await invoke(organizer, 'excess_refund', [u64(poolId), addr(contributors[0].publicKey())], `${plan.key} excess repeat`);
    check('repeat excess refund pays 0', BigInt(again.ret ?? 0n) === 0n);
  }

  if (plan.missed) {
    check('match stayed locked', state.matchUnlocked === false);
    const waitMs = deadline * 1000 + 5000 - Date.now();
    if (waitMs > 0) { log(plan.key, 'waiting for deadline', Math.ceil(waitMs / 1000) + 's'); await sleep(waitMs); }
  }
  if (plan.cancel) {
    const c = await invoke(organizer, 'cancel_pool', [u64(poolId), addr(organizer.publicKey())], `${plan.key} cancel`);
    rec.txs.cancel_pool = c.hash;
  }
  if (plan.missed || plan.cancel) {
    rec.refunds = [];
    for (let i = 0; i < contributors.length; i += 4) {
      const batch = contributors.slice(i, i + 4);
      const results = await Promise.allSettled(batch.map((kp, j) =>
        invoke(kp, 'refund', [u64(poolId), addr(kp.publicKey())], `${plan.key} refund ${i + j}`)));
      results.forEach((r, j) => {
        const idx = i + j;
        const amt = r.status === 'fulfilled' ? BigInt(r.value.ret ?? 0n) : null;
        rec.refunds.push({ wallet: batch[j].publicKey(), contributed: plan.amounts[idx],
          refunded: amt === null ? null : fromBase(amt),
          tx: r.status === 'fulfilled' ? r.value.hash : null,
          error: r.status === 'rejected' ? String(r.reason.message || r.reason).slice(0, 200) : null });
      });
    }
    const refundedTotal = rec.refunds.reduce((a, r) => a + (r.refunded ? toBase(r.refunded) : 0n), 0n);
    rec.refundedTotal = fromBase(refundedTotal);
    check('every contributor refunded in full',
      rec.refunds.every(r => r.refunded === r.contributed) && refundedTotal === toBase(plan.contributed),
      `${fromBase(refundedTotal)} vs ${plan.contributed}`);
    const again = await invoke(organizer, 'refund', [u64(poolId), addr(contributors[0].publicKey())], `${plan.key} refund repeat`);
    check('repeat refund pays 0', BigInt(again.ret ?? 0n) === 0n);
    if (matcher) {
      const mr = await invoke(matcher, 'match_refund', [u64(poolId)], `${plan.key} match refund`);
      rec.txs.match_refund = mr.hash;
      rec.matchRefunded = fromBase(BigInt(mr.ret ?? 0n));
      check('matcher refunded in full', rec.matchRefunded === plan.match, rec.matchRefunded);
    }
  }

  state = await poolState(organizer, poolId);
  rec.finalState = state;
  if (plan.claim) check('final state claimed', state.claimed === true);
  if (plan.cancel) check('final state cancelled', state.cancelled === true);
  if (plan.excess) check('excess accounting on pool', state.excessRefunded === rec.excessTestUsdc, state.excessRefunded);

  rec.pages = await checkPages(poolId, plan);
  check('pool page 200 + title', rec.pages.poolPageStatus === 200 && rec.pages.titleOnPage,
    `${rec.pages.poolPageStatus} ${rec.pages.statusWordsOnPage.join('/')}`);
  check('receipt 200 + date', rec.pages.receiptStatus === 200 && rec.pages.receiptHasDate,
    String(rec.pages.receiptStatus));

  rec.elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
  rec.finishedAt = new Date().toISOString();
  return rec;
}

log('crowd/stress pools', selected.join(','), 'on', CONTRACT, '(testnet, scripted, not real users)');
for (const key of selected) {
  const plan = PLANS[key];
  if (!plan) { proof.failures.push({ pool: key, name: 'unknown plan' }); continue; }
  try {
    const rec = await runPool(plan);
    proof.pools.push(rec);
    log(key, 'DONE pool', rec.poolId, rec.elapsedSec + 's');
  } catch (e) {
    log(key, 'FAILED', e.message);
    proof.pools.push({ key, scenario: plan.scenario, name: plan.name, error: e.message.slice(0, 500) });
    proof.failures.push({ pool: key, name: 'pool aborted', detail: e.message.slice(0, 300) });
  }
  saveProof();
  log('proof saved, aggregate so far:', JSON.stringify(proof.aggregate));
}
proof.finishedAt = new Date().toISOString();
proof.elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
saveProof();
console.log('\nAGGREGATE', JSON.stringify(proof.aggregate, null, 2));
console.log('failures:', proof.failures.length);
process.exit(proof.failures.length ? 1 : 0);

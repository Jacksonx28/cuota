// Live proof for scripts/refund-keeper.mjs on the current contract.
// Creates fresh pools with fresh wallets, then lets the KEEPER (not
// the contributors) settle them:
//   missed    target missed at deadline -> keeper refunds every
//             contributor + locked match
//   cancelled organiser cancels -> keeper refunds everyone + match
//   excess    claimed overfund -> keeper returns excess pro-rata
//   open      deadline in the future -> keeper must not touch it
// Then a second keeper run must no-op on all four pools.
// Writes prep/proof-refund-keeper.json. Secrets (fresh wallet keys,
// claim code) go to .secrets/ only, never the proof.
// Testnet only, own test token, no real money.
// Run: node scripts/prove-refund-keeper.mjs
import * as S from '@stellar/stellar-sdk';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { runKeeper } from './refund-keeper.mjs';

const SITE = process.env.CUOTA_SITE ?? 'https://getcuota.vercel.app';
const CONTRACT = 'CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E';
const TOKEN = 'CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK';
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');
const horizon = new S.Horizon.Server('https://horizon-testnet.stellar.org');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);
const toBase = (s) => {
  const [w, f = ''] = String(s).split('.');
  return BigInt(w) * 10_000_000n + BigInt((f + '0000000').slice(0, 7));
};
const fromBase = (b) => {
  b = BigInt(b);
  const w = b / 10_000_000n;
  const f = (b % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
  return f ? `${w}.${f}` : `${w}`;
};
const addr = (pk) => new S.Address(pk).toScVal();
const i128 = (b) => S.nativeToScVal(BigInt(b), { type: 'i128' });
const u64 = (n) => S.nativeToScVal(BigInt(n), { type: 'u64' });
const str = (t) => S.nativeToScVal(t, { type: 'string' });
const bytes = (b) => S.nativeToScVal(b, { type: 'bytes' });
const sha = (t) => createHash('sha256').update(t).digest();
const log = (...a) => console.log('[proof]', ...a);

function addLeeway(builder) {
  const data = builder.sorobanData;
  if (!data) return builder;
  const { resources, resourceFee } = data;
  const bump = (v, m, f) => Math.min(0xffffffff, Math.ceil(v * m) + f);
  const nextFee = (resourceFee * 3n + 1n) / 2n + 100_000n;
  builder.setSorobanData(
    new S.SorobanDataBuilder(data)
      .setResources(bump(resources.instructions, 1.25, 100_000), bump(resources.diskReadBytes, 1.25, 4_096), bump(resources.writeBytes, 2, 8_192))
      .setResourceFee(nextFee)
      .build(),
  );
  builder.baseFee = (BigInt(builder.baseFee) + (nextFee - resourceFee)).toString();
  return builder;
}
async function invoke(kp, method, args) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const acct = await rpc.getAccount(kp.publicKey());
      const tx = new S.TransactionBuilder(acct, { fee: '100000', networkPassphrase: PASS })
        .addOperation(S.Operation.invokeContractFunction({ contract: CONTRACT, function: method, args }))
        .setTimeout(180)
        .build();
      const sim = await rpc.simulateTransaction(tx);
      if (S.rpc.Api.isSimulationError(sim)) throw new Error(`sim ${method}: ${sim.error}`);
      const built = addLeeway(S.rpc.assembleTransaction(tx, sim)).build();
      built.sign(kp);
      const sent = await rpc.sendTransaction(built);
      if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') throw new Error(`send ${method}: ${sent.status}`);
      for (let i = 0; i < 45; i++) {
        await sleep(2000);
        const got = await rpc.getTransaction(sent.hash);
        if (got.status === 'SUCCESS') return { hash: sent.hash, ret: got.returnValue ? S.scValToNative(got.returnValue) : undefined };
        if (got.status === 'FAILED') throw new Error(`onchain fail ${method} ${sent.hash}`);
      }
      throw new Error(`timeout ${method} ${sent.hash}`);
    } catch (e) {
      if (/timeout/.test(e.message) || attempt === 3) throw e;
      log('retry', method, attempt, e.message.slice(0, 120));
      await sleep(3000 * attempt);
    }
  }
}
async function usdcBalance(pk) {
  const a = await horizon.loadAccount(pk).catch(() => null);
  if (!a) return null;
  return a.balances.find((b) => b.asset_code === 'USDC')?.balance ?? '0';
}
async function friendbot(kp) {
  for (let a = 1; a <= 4; a++) {
    const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`).catch(() => null);
    if (res?.ok) return;
    if (await horizon.loadAccount(kp.publicKey()).catch(() => null)) return;
    await sleep(4000 * a);
  }
  throw new Error('friendbot failed');
}
async function fundSpenders(wallets) {
  const status = await fetch(`${SITE}/api/sponsor/onboard`).then((r) => r.json());
  const asset = new S.Asset('USDC', status.assetIssuer);
  for (const kp of wallets) await friendbot(kp);
  for (const kp of wallets) {
    const acct = await horizon.loadAccount(kp.publicKey());
    if (!acct.balances.some((b) => b.asset_code === 'USDC' && b.asset_issuer === status.assetIssuer)) {
      const tx = new S.TransactionBuilder(acct, { fee: '10000', networkPassphrase: PASS })
        .addOperation(S.Operation.changeTrust({ asset }))
        .setTimeout(180)
        .build();
      tx.sign(kp);
      await horizon.submitTransaction(tx);
    }
  }
  // Sequential demo-fund: server queue serialises, rate limit 20/min.
  for (const kp of wallets) {
    for (let a = 1; a <= 4; a++) {
      const res = await fetch(`${SITE}/api/demo/fund`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ address: kp.publicKey() }),
      });
      const body = await res.json().catch(() => ({}));
      if (body.ok) break;
      if (res.status === 429) { await sleep(65_000); continue; }
      if (a === 4) throw new Error('demo fund: ' + JSON.stringify(body).slice(0, 160));
      await sleep(5000);
    }
  }
  for (const kp of wallets) {
    const b = await usdcBalance(kp.publicKey());
    if (Number(b) < 499) throw new Error(`funding incomplete ${kp.publicKey()} ${b}`);
  }
}

const proof = {
  network: 'testnet',
  feature: 'auto-refund-keeper',
  honesty: 'Scripted fresh-wallet proof on Stellar testnet with our own test token. Not real users, no real money.',
  startedAt: new Date().toISOString(),
  contract: CONTRACT,
  pools: {},
  checks: [],
};
const check = (name, ok, detail = '') => {
  proof.checks.push({ name, ok, detail });
  log(ok ? 'PASS' : 'FAIL', name, detail);
  if (!ok) proof.failed = true;
};

const organizer = S.Keypair.random();
const code = 'RFND-KEEPER-2026';
const mk = (n) => Array.from({ length: n }, () => S.Keypair.random());
const missedContribs = mk(3);
const missedMatcher = S.Keypair.random();
const cancelContribs = mk(3);
const cancelMatcher = S.Keypair.random();
const excessContribs = mk(2);
const excessBeneficiary = S.Keypair.random();
const openContribs = mk(2);
const spenders = [...missedContribs, missedMatcher, ...cancelContribs, cancelMatcher, ...excessContribs, ...openContribs];

const secretsDir = new URL('../.secrets/', import.meta.url);
if (!existsSync(secretsDir)) mkdirSync(secretsDir, { recursive: true });
writeFileSync(
  new URL('refund-keeper-proof.json', secretsDir),
  JSON.stringify({ code, organizer: organizer.secret(), spenders: spenders.map((k) => k.secret()), excessBeneficiary: excessBeneficiary.secret() }, null, 2),
);

await friendbot(organizer);
await friendbot(excessBeneficiary);
await fundSpenders(spenders);
// Excess beneficiary needs a trustline to claim directly.
{
  const status = await fetch(`${SITE}/api/sponsor/onboard`).then((r) => r.json());
  const acct = await horizon.loadAccount(excessBeneficiary.publicKey());
  const tx = new S.TransactionBuilder(acct, { fee: '10000', networkPassphrase: PASS })
    .addOperation(S.Operation.changeTrust({ asset: new S.Asset('USDC', status.assetIssuer) }))
    .setTimeout(180)
    .build();
  tx.sign(excessBeneficiary);
  await horizon.submitTransaction(tx);
}

async function createPool(name, target, deadlineSecs, beneficiary = S.Keypair.random()) {
  const deadline = now() + deadlineSecs;
  const created = await invoke(organizer, 'create_pool', [
    addr(organizer.publicKey()), addr(beneficiary.publicKey()), addr(TOKEN),
    str(name), i128(toBase(target)), u64(deadline), bytes(sha(code)),
  ]);
  return { poolId: Number(created.ret), deadline, createTx: created.hash, beneficiary: beneficiary.publicKey() };
}
async function contributeAll(poolId, wallets, amounts) {
  const rows = [];
  for (let i = 0; i < wallets.length; i++) {
    const r = await invoke(wallets[i], 'contribute', [u64(poolId), addr(wallets[i].publicKey()), i128(toBase(amounts[i]))]);
    rows.push({ wallet: wallets[i].publicKey(), amount: amounts[i], tx: r.hash, balanceAfterContribute: await usdcBalance(wallets[i].publicKey()) });
  }
  return rows;
}

// --- missed pool: deadline 90s, contributions far below target
const missed = await createPool('Refund keeper proof: missed target', '500', 90);
await invoke(missedMatcher, 'fund_match', [u64(missed.poolId), addr(missedMatcher.publicKey()), i128(toBase('30')), i128(toBase('100')), u64(missed.deadline)]);
missed.contributions = await contributeAll(missed.poolId, missedContribs, ['10.5', '20.25', '7.77']);
missed.matcher = { wallet: missedMatcher.publicKey(), amount: '30', balanceAfterFund: await usdcBalance(missedMatcher.publicKey()) };
proof.pools.missed = missed;
log('missed pool', missed.poolId);

// --- cancelled pool
const cancelled = await createPool('Refund keeper proof: cancelled', '400', 3600);
await invoke(cancelMatcher, 'fund_match', [u64(cancelled.poolId), addr(cancelMatcher.publicKey()), i128(toBase('25')), i128(toBase('90')), u64(cancelled.deadline)]);
cancelled.contributions = await contributeAll(cancelled.poolId, cancelContribs, ['15', '9.99', '33.33']);
cancelled.matcher = { wallet: cancelMatcher.publicKey(), amount: '25', balanceAfterFund: await usdcBalance(cancelMatcher.publicKey()) };
const cancelTx = await invoke(organizer, 'cancel_pool', [u64(cancelled.poolId), addr(organizer.publicKey())]);
cancelled.cancelTx = cancelTx.hash;
proof.pools.cancelled = cancelled;
log('cancelled pool', cancelled.poolId);

// --- excess pool: claimed overfund
const excess = await createPool('Refund keeper proof: excess', '50', 3600, excessBeneficiary);
excess.contributions = await contributeAll(excess.poolId, excessContribs, ['40', '35']);
const claim = await invoke(excessBeneficiary, 'claim', [u64(excess.poolId), addr(excessBeneficiary.publicKey()), bytes(Buffer.from(code, 'utf8'))]);
excess.claimTx = claim.hash;
excess.claimedAmount = fromBase(claim.ret ?? 0n);
proof.pools.excess = excess;
log('excess pool', excess.poolId, 'claimed', excess.claimedAmount);

// --- open pool: keeper must not touch
const open = await createPool('Refund keeper proof: still open', '300', 3600);
open.contributions = await contributeAll(open.poolId, openContribs, ['12', '8.5']);
proof.pools.open = open;
log('open pool', open.poolId);

// Wait out the missed deadline.
const waitMs = missed.deadline * 1000 + 6000 - Date.now();
if (waitMs > 0) { log('waiting for missed deadline', Math.ceil(waitMs / 1000) + 's'); await sleep(waitMs); }

const proofPoolIds = [missed.poolId, cancelled.poolId, excess.poolId, open.poolId];
const summarize = (s) => ({
  poolsScanned: s.poolsScanned,
  actionsSent: s.actionsSent,
  skippedZero: s.skippedZero,
  deferredFeeCap: s.deferredFeeCap,
  errors: s.errors,
  totalFeeStroops: s.totalFeeStroops.toString(),
  totalFeeXlm: Number(s.totalFeeStroops) / 10_000_000,
  refundedTestUsdc: fromBase(s.refundedBase),
  proofPools: s.pools.filter((p) => proofPoolIds.includes(p.poolId)),
  otherPoolsTouched: s.pools.filter((p) => !proofPoolIds.includes(p.poolId)).map((p) => ({ poolId: p.poolId, phase: p.phase, actions: p.actions.length })),
});

log('keeper run 1 (current contract)');
const run1 = await runKeeper({ onlyTag: 'ccd3zv' });
proof.keeperRun1 = summarize(run1);

for (const row of missed.contributions) {
  row.balanceAfterKeeper = await usdcBalance(row.wallet);
  check(`missed refund ${row.amount}`, Number(row.balanceAfterKeeper) === 500, `${row.balanceAfterContribute} -> ${row.balanceAfterKeeper}`);
}
missed.matcher.balanceAfterKeeper = await usdcBalance(missed.matcher.wallet);
check('missed match refund 30', Number(missed.matcher.balanceAfterKeeper) === 500, missed.matcher.balanceAfterKeeper);
for (const row of cancelled.contributions) {
  row.balanceAfterKeeper = await usdcBalance(row.wallet);
  check(`cancelled refund ${row.amount}`, Number(row.balanceAfterKeeper) === 500, `${row.balanceAfterContribute} -> ${row.balanceAfterKeeper}`);
}
cancelled.matcher.balanceAfterKeeper = await usdcBalance(cancelled.matcher.wallet);
check('cancelled match refund 25', Number(cancelled.matcher.balanceAfterKeeper) === 500, cancelled.matcher.balanceAfterKeeper);
let excessPaid = 0n;
for (const row of excess.contributions) {
  row.balanceAfterKeeper = await usdcBalance(row.wallet);
  const back = toBase(row.balanceAfterKeeper) - toBase(row.balanceAfterContribute);
  excessPaid += back;
  row.excessReturned = fromBase(back);
  log('excess back', row.amount, '->', row.excessReturned);
}
check('excess refunds sum to 25 overfund', excessPaid === toBase('25'), fromBase(excessPaid));
check('beneficiary claimed exactly target 50', excess.claimedAmount === '50', excess.claimedAmount);
for (const row of open.contributions) {
  row.balanceAfterKeeper = await usdcBalance(row.wallet);
  check(`open pool untouched ${row.amount}`, row.balanceAfterKeeper === row.balanceAfterContribute, `${row.balanceAfterContribute} -> ${row.balanceAfterKeeper}`);
}
check('keeper sent no action on open pool', !run1.pools.some((p) => p.poolId === open.poolId));

log('keeper run 2 (idempotence)');
const run2 = await runKeeper({ onlyTag: 'ccd3zv' });
proof.keeperRun2 = summarize(run2);
check('second run sends nothing on proof pools', !run2.pools.some((p) => proofPoolIds.includes(p.poolId) && p.actions.length));
check('second run fee is 0 on current contract', run2.totalFeeStroops === 0n, run2.totalFeeStroops.toString());

proof.finishedAt = new Date().toISOString();
proof.pass = !proof.failed;
writeFileSync(new URL('../prep/proof-refund-keeper.json', import.meta.url), JSON.stringify(proof, null, 2));
log('proof written, pass =', proof.pass, 'run1 fee XLM =', proof.keeperRun1.totalFeeXlm);
if (!proof.pass) process.exit(1);

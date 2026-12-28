// Cuota auto-refund keeper.
//
// Why: refunds in Cuota are pull-based by design. Anyone may trigger
// refund(contributor) / match_refund / excess_refund, funds go only
// to the recorded contributor / matcher / funding source, and repeat
// calls pay 0. But "anyone may" still needs someone to actually tap.
// This keeper is that someone: it scans every known contract
// generation and triggers the refunds that are already owed, so a
// missed or cancelled bill pays everyone back without the organiser
// or contributors having to chase it.
//
// What it does, per pool, gated on phase (same rules as poolPhase
// in app/src/lib/cuota.ts):
//   missed    (deadline passed, effective total < target, unclaimed,
//              uncancelled): refund each contributor with a recorded
//              balance > 0; match_refund once the match deadline has
//              also passed and the tranche never unlocked.
//   cancelled: refund each contributor; match_refund immediately
//              (the contract allows it on cancelled pools).
//   claimed or claimable (deadline passed, target met) on the
//              current contract: excess_refund per funding source
//              (contributors, plus an unlocked matcher combined into
//              one share) that has not claimed its share yet.
//              A locked match tranche left behind by a claim is
//              match_refunded once its deadline passes.
//   open / funded-open: NEVER touched. The keeper does not claim
//              for the beneficiary, ever: claiming needs the
//              beneficiary signature plus claim code, by design.
//
// Safety:
//   - Idempotent: balances and excess_claimed are read from storage
//     views first; zero balances are skipped without sending, and
//     the contract itself pays 0 on repeats. A second run right
//     after a successful one sends nothing.
//   - Every action is simulated before sending; a simulation error
//     skips that action and is reported, never forced.
//   - Per-pool and per-action error isolation: one bad pool or one
//     bad recipient never blocks the rest of the run.
//   - Sponsor pays fees, capped per run (REFUND_FEE_CAP_STROOPS).
//     Actions that would exceed the cap are deferred to the next
//     run and reported, not sent.
//   - Legacy generations: excess_refund only exists on the current
//     contract, so legacy overfunds stay claimable in full by the
//     beneficiary under their original terms. The two oldest
//     generations predate the contributors list in the pool struct;
//     for those, contributors are recovered from contribute events
//     inside RPC retention. If the events have aged out, the pool
//     is reported and left for manual taps (funds are never at
//     risk, refunds stay triggerable by anyone).
//
// Usage:
//   node scripts/refund-keeper.mjs            real run
//   node scripts/refund-keeper.mjs --dry-run  simulate + report only
//   node scripts/refund-keeper.mjs --only ccd3zv --pool 13
// Env:
//   SPONSOR_SECRET          fee payer (else app/.env.local, never printed)
//   CUOTA_RPC_URL           default https://soroban-testnet.stellar.org
//   REFUND_FEE_CAP_STROOPS  per-run fee cap (default 50000000 = 5 XLM)
//
// Suggested cron: hourly through judging, stop after 31 Jan 2027.
// Most runs send nothing and cost 0; a run that refunds a whole
// crowd pool costs roughly one Soroban invoke fee per contributor
// (observed in prep/proof-refund-keeper.json).

import * as S from '@stellar/stellar-sdk';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RPC_URL = process.env.CUOTA_RPC_URL ?? 'https://soroban-testnet.stellar.org';
const PASS = S.Networks.TESTNET;
const FEE_CAP = BigInt(process.env.REFUND_FEE_CAP_STROOPS ?? 50_000_000);

// Mirror of KNOWN_CONTRACTS in app/src/lib/cuota.ts. When a new
// contract ships, add the outgoing one here too: redeploys must
// never orphan bills, and that includes their refunds.
export const CONTRACTS = [
  { id: 'CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E', tag: 'ccd3zv', supportsExcessRefund: true },
  { id: 'CAELUOYAEI4IQRJQJVIC5XCQED2XDDS6QVFNAYSXKEYSNVZUAKY24V5B', tag: 'caeluoya', supportsExcessRefund: false },
  { id: 'CBN7XSNOJHNQT2JSJNCVLVEYJVZSNQ6HWHI4FNFZQWJXBRMY7F5BKCRF', tag: 'cbn7xsno', supportsExcessRefund: false },
  { id: 'CAVUMRCNQ7NZW4UTQZG5L7QDQSFIQHSK2X6VTA43HUNH2YPCTP3HXLG3', tag: 'cavumrcn', supportsExcessRefund: false },
  { id: 'CCU7FMRR5VNOX6Z3PA6UXBHJHH7ISHP3LIMXLBUESY2GSDMZD3UNRFLW', tag: 'ccu7fmrr', supportsExcessRefund: false },
  { id: 'CDWXQ67K5DTYFEZBX67Z6GQJW7YAX7TGIFFIVLSQWSWSOWU34AQLGTHE', tag: 'cdwxq67k', supportsExcessRefund: false },
];

const rpc = new S.rpc.Server(RPC_URL);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const u64 = (n) => S.nativeToScVal(BigInt(n), { type: 'u64' });
const addr = (pk) => new S.Address(pk).toScVal();
const fromBase = (b) => {
  b = BigInt(b);
  const w = b / 10_000_000n;
  const f = (b % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
  return f ? `${w}.${f}` : `${w}`;
};

function sponsorKeypair() {
  let secret = process.env.SPONSOR_SECRET;
  if (!secret) {
    const envPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', '.env.local');
    if (existsSync(envPath)) {
      for (const line of readFileSync(envPath, 'utf8').split('\n')) {
        const m = line.match(/^SPONSOR_SECRET=(.*)$/);
        if (m) secret = m[1].trim().replace(/^["']|["']$/g, '');
      }
    }
  }
  if (!secret) throw new Error('SPONSOR_SECRET not set and not found in app/.env.local');
  return S.Keypair.fromSecret(secret);
}

/** Contributions plus the match tranche if (and only if) it unlocked. */
export function effectiveTotal(pool) {
  return BigInt(pool.total_contributed ?? 0n) + (pool.match_unlocked ? BigInt(pool.match_amount ?? 0n) : 0n);
}

/**
 * Pure phase + action planning for one pool. Contributors may be
 * null when the generation predates the contributors list and event
 * recovery has not run yet; refund/excess actions then carry
 * needsContributors so the caller can recover or report.
 * Returns { phase, actions, skip } where actions are
 * { kind: 'refund'|'match_refund'|'excess_refund', who? }.
 */
export function planPool(pool, contract, nowSec) {
  const target = BigInt(pool.target ?? 0n);
  const effective = effectiveTotal(pool);
  const deadline = Number(pool.deadline ?? 0);
  const matchDeadline = Number(pool.match_deadline ?? 0);
  const contributors = pool.contributors ?? null;
  const actions = [];

  // Contract semantics: an unlocked match on a missed (uncancelled)
  // bill is not refundable until the organiser cancels; once
  // cancelled, match_refund is allowed regardless of unlock state.
  const matchRefundOwed =
    pool.matcher && !pool.match_refunded && BigInt(pool.match_amount ?? 0n) > 0n &&
    (pool.cancelled || !pool.match_unlocked);
  const contributorActions = (kind) => {
    if (contributors === null) return [{ kind, needsContributors: true }];
    return contributors.map((who) => ({ kind, who }));
  };

  if (pool.cancelled) {
    actions.push(...contributorActions('refund'));
    if (matchRefundOwed) actions.push({ kind: 'match_refund', who: pool.matcher });
    return { phase: 'cancelled', actions };
  }
  if (pool.claimed) {
    if (contract.supportsExcessRefund && effective > target) {
      const sources = contributors === null ? null : [...contributors];
      if (sources && pool.match_unlocked && pool.matcher && !sources.includes(pool.matcher)) {
        sources.push(pool.matcher);
      }
      if (sources === null) actions.push({ kind: 'excess_refund', needsContributors: true });
      else actions.push(...sources.map((who) => ({ kind: 'excess_refund', who })));
    }
    // A locked tranche can be left behind when contributions alone
    // met the target; it is refundable after the match deadline.
    if (matchRefundOwed && nowSec > matchDeadline) actions.push({ kind: 'match_refund', who: pool.matcher });
    return { phase: 'claimed', actions, skip: actions.length ? undefined : 'settled, nothing owed' };
  }
  if (nowSec <= deadline) {
    return { phase: effective >= target ? 'funded-open' : 'open', actions: [], skip: 'open, never touched' };
  }
  if (effective < target) {
    actions.push(...contributorActions('refund'));
    if (matchRefundOwed && nowSec > matchDeadline) actions.push({ kind: 'match_refund', who: pool.matcher });
    return { phase: 'missed', actions };
  }
  // Deadline passed, target met, unclaimed: beneficiary claims when
  // ready (never the keeper). Excess is final and refundable now.
  if (contract.supportsExcessRefund && effective > target) {
    const sources = contributors === null ? null : [...contributors];
    if (sources && pool.match_unlocked && pool.matcher && !sources.includes(pool.matcher)) {
      sources.push(pool.matcher);
    }
    if (sources === null) actions.push({ kind: 'excess_refund', needsContributors: true });
    else actions.push(...sources.map((who) => ({ kind: 'excess_refund', who })));
  }
  if (matchRefundOwed && nowSec > matchDeadline) actions.push({ kind: 'match_refund', who: pool.matcher });
  return { phase: 'claimable', actions, skip: actions.length ? undefined : 'awaiting beneficiary claim' };
}

/**
 * Decode an action failure into an actionable reason. Error(Contract,
 * #13) on a refund path is NOT Cuota's MatchAlreadyFunded (only
 * fund_match raises that, and the keeper never calls it): it is the
 * token SAC's "trustline entry is missing for account" — the refund
 * recipient cannot hold the pool's asset yet. Seen live pool 19
 * (2026-12-20): CCTP credited a contributor who had no Circle USDC
 * trustline, so the refund transfer reverted. The money stays
 * recorded in escrow; the account owner adding the trustline (their
 * signature, nobody else can) unblocks the next keeper run.
 */
export function explainActionError(message, action, pool) {
  if (/Error\(Contract, #13\)/.test(message)) {
    return (
      `recipient ${action.who} has no trustline for pool token ${pool?.token ?? '(unknown)'} ` +
      `(SAC #13 trustline missing, not Cuota MatchAlreadyFunded); refund stays in escrow ` +
      `until the account owner adds that USDC trustline, then the keeper retries`
    );
  }
  return message;
}

async function simulate(source, contractId, method, args) {
  const acct = await rpc.getAccount(source);
  const tx = new S.TransactionBuilder(acct, { fee: '100000', networkPassphrase: PASS })
    .addOperation(S.Operation.invokeContractFunction({ contract: contractId, function: method, args }))
    .setTimeout(60)
    .build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return { tx, sim, retval: S.scValToNative(sim.result.retval) };
}

const view = async (source, contractId, method, args) =>
  (await simulate(source, contractId, method, args)).retval;

// Same resource leeway as the app write path: simulation underestimates
// write bytes on first-touch entries, which failed a real contribution
// on 2026-12-18. Refund writes touch pool + contribution entries.
function addLeeway(builder) {
  const data = builder.sorobanData;
  if (!data) return builder;
  const { resources, resourceFee } = data;
  const bump = (v, m, f) => Math.min(0xffffffff, Math.ceil(v * m) + f);
  const nextFee = (resourceFee * 3n + 1n) / 2n + 100_000n;
  builder
    .setSorobanData(
      new S.SorobanDataBuilder(data)
        .setResources(
          bump(resources.instructions, 1.25, 100_000),
          bump(resources.diskReadBytes, 1.25, 4_096),
          bump(resources.writeBytes, 2, 8_192),
        )
        .setResourceFee(nextFee)
        .build(),
    );
  builder.baseFee = (BigInt(builder.baseFee) + (nextFee - resourceFee)).toString();
  return builder;
}

async function sendAction(kp, contractId, method, args) {
  const { tx, sim } = await simulate(kp.publicKey(), contractId, method, args);
  const assembled = addLeeway(S.rpc.assembleTransaction(tx, sim)).build();
  const fee = BigInt(assembled.fee);
  return { assembled, fee };
}

async function submitAndWait(tx, kp) {
  tx.sign(kp);
  const sent = await rpc.sendTransaction(tx);
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
    throw new Error(`send: ${sent.status} ${JSON.stringify(sent.errorResult ?? '')}`);
  }
  for (let i = 0; i < 45; i++) {
    await sleep(2000);
    const got = await rpc.getTransaction(sent.hash);
    if (got.status === 'SUCCESS') {
      return { hash: sent.hash, ret: got.returnValue ? S.scValToNative(got.returnValue) : undefined };
    }
    if (got.status === 'FAILED') throw new Error(`on-chain fail ${sent.hash}`);
  }
  throw new Error(`timeout waiting for ${sent.hash} (may still land; idempotent, next run reconciles)`);
}

/**
 * Recover contributor addresses for generations without a stored
 * contributors list, from contribute events inside RPC retention.
 * Returns null when nothing is recoverable.
 */
const eventContributorCache = new Map();
async function contributorsFromEvents(contractId, poolId) {
  if (!eventContributorCache.has(contractId)) {
    eventContributorCache.set(
      contractId,
      (async () => {
        const latest = await rpc.getLatestLedger();
        const retention = 120_960; // observed testnet RPC retention, ledgers
        const startLedger = Math.max(1, latest.sequence - retention + 100);
        const byPool = new Map();
        let cursor;
        // Each page scans a few thousand ledgers; empty pages still
        // advance the cursor. Stop when the cursor stops moving
        // (end of retention window), cap pages as a belt.
        for (let page = 0; page < 60; page++) {
          const res = await rpc.getEvents({
            filters: [{ type: 'contract', contractIds: [contractId] }],
            limit: 200,
            ...(cursor ? { cursor } : { startLedger }),
          });
          for (const ev of res.events ?? []) {
            try {
              const topics = ev.topic.map((t) => S.scValToNative(t));
              if (topics[0] !== 'contribute' && topics[0] !== 'cover') continue;
              const value = S.scValToNative(ev.value);
              const who = Array.isArray(value) ? value[0] : value?.contributor ?? value?.payer;
              if (typeof who !== 'string' || !who.startsWith('G')) continue;
              const id = Number(topics[1]);
              if (!byPool.has(id)) byPool.set(id, new Set());
              byPool.get(id).add(who);
            } catch {
              // Unparseable event from another generation shape; skip it.
            }
          }
          if (!res.cursor || res.cursor === cursor) break;
          cursor = res.cursor;
        }
        return byPool;
      })(),
    );
  }
  const byPool = await eventContributorCache.get(contractId);
  const found = byPool.get(poolId);
  return found?.size ? [...found] : null;
}

export async function runKeeper({ dryRun = false, onlyTag = null, onlyPool = null, log = console.log } = {}) {
  const kp = sponsorKeypair();
  const nowSec = Math.floor(Date.now() / 1000);
  const summary = {
    dryRun,
    sponsor: kp.publicKey(),
    poolsScanned: 0,
    actionsSent: 0,
    actionsSimulated: 0,
    skippedZero: 0,
    deferredFeeCap: 0,
    errors: [],
    totalFeeStroops: 0n,
    refundedBase: 0n,
    pools: [],
  };
  log(
    `Cuota refund keeper ${dryRun ? '(dry run) ' : ''}sponsor ${kp.publicKey().slice(0, 8)}… feeCap=${FEE_CAP} stroops`,
  );

  for (const contract of CONTRACTS) {
    if (onlyTag && contract.tag !== onlyTag) continue;
    let poolCount;
    try {
      poolCount = Number(await view(kp.publicKey(), contract.id, 'pool_count', []));
    } catch (e) {
      summary.errors.push({ contract: contract.tag, error: `pool_count: ${String(e.message).slice(0, 160)}` });
      log(`\n${contract.tag}: pool_count failed (${String(e.message).slice(0, 120)}), skipping generation`);
      continue;
    }
    log(`\n${contract.tag} ${contract.id} pools=${poolCount}`);

    for (let poolId = 0; poolId < poolCount; poolId++) {
      if (onlyPool !== null && poolId !== onlyPool) continue;
      summary.poolsScanned++;
      try {
        const pool = await view(kp.publicKey(), contract.id, 'get_pool', [u64(poolId)]);
        let plan = planPool(pool, contract, nowSec);
        if (!plan.actions.length) continue;

        // Oldest generations: recover contributors from events.
        if (plan.actions.some((a) => a.needsContributors)) {
          const recovered = await contributorsFromEvents(contract.id, poolId).catch(() => null);
          if (!recovered) {
            summary.errors.push({
              contract: contract.tag,
              poolId,
              error: 'contributors not enumerable (pre-list generation, events aged out); manual refund taps still work',
            });
            log(`  pool ${poolId} [${plan.phase}]: contributors unrecoverable, reported, left for manual taps`);
            continue;
          }
          pool.contributors = recovered;
          plan = planPool(pool, contract, nowSec);
        }

        const poolRec = { contract: contract.tag, poolId, phase: plan.phase, name: pool.name, actions: [] };
        for (const action of plan.actions) {
          try {
            // Skip zero balances from storage views, send nothing.
            if (action.kind === 'refund') {
              const bal = BigInt(await view(kp.publicKey(), contract.id, 'get_contribution', [u64(poolId), addr(action.who)]));
              if (bal <= 0n) {
                summary.skippedZero++;
                continue;
              }
            }
            if (action.kind === 'excess_refund') {
              const claimed = await view(kp.publicKey(), contract.id, 'excess_claimed', [u64(poolId), addr(action.who)]);
              if (claimed) {
                summary.skippedZero++;
                continue;
              }
            }
            const args =
              action.kind === 'match_refund'
                ? [u64(poolId)]
                : [u64(poolId), addr(action.who)];
            const { assembled, fee } = await sendAction(kp, contract.id, action.kind, args);
            summary.actionsSimulated++;
            if (dryRun) {
              poolRec.actions.push({ kind: action.kind, who: action.who, dryRun: true, feeStroops: fee.toString() });
              log(`  pool ${poolId} [${plan.phase}] would ${action.kind} -> ${action.who.slice(0, 8)}… fee=${fee}`);
              continue;
            }
            if (summary.totalFeeStroops + fee > FEE_CAP) {
              summary.deferredFeeCap++;
              poolRec.actions.push({ kind: action.kind, who: action.who, deferred: 'fee cap' });
              log(`  pool ${poolId} [${plan.phase}] ${action.kind} deferred: fee cap ${FEE_CAP} would be exceeded`);
              continue;
            }
            const { hash, ret } = await submitAndWait(assembled, kp);
            const paid = BigInt(ret ?? 0n);
            summary.totalFeeStroops += fee;
            summary.actionsSent++;
            summary.refundedBase += paid;
            poolRec.actions.push({ kind: action.kind, who: action.who, paidBase: paid.toString(), paid: fromBase(paid), tx: hash, feeStroops: fee.toString() });
            log(`  pool ${poolId} [${plan.phase}] ${action.kind} -> ${action.who.slice(0, 8)}… paid=${fromBase(paid)} tx=${hash.slice(0, 12)}… fee=${fee}`);
          } catch (e) {
            const explained = explainActionError(String(e.message), action, pool);
            summary.errors.push({ contract: contract.tag, poolId, action: action.kind, who: action.who, error: explained.slice(0, 300) });
            log(`  pool ${poolId} [${plan.phase}] ${action.kind} failed: ${explained.slice(0, 240)}`);
          }
        }
        if (poolRec.actions.length) summary.pools.push(poolRec);
      } catch (e) {
        // Per-pool isolation: one bad pool never blocks the run.
        summary.errors.push({ contract: contract.tag, poolId, error: String(e.message).slice(0, 200) });
        log(`  pool ${poolId}: failed (${String(e.message).slice(0, 140)}), continuing`);
      }
    }
  }

  log(
    `\nDone. pools scanned=${summary.poolsScanned} actions sent=${summary.actionsSent} ` +
      `skipped(zero/already)=${summary.skippedZero} deferred(fee cap)=${summary.deferredFeeCap} ` +
      `errors=${summary.errors.length} refunded=${fromBase(summary.refundedBase)} test USDC ` +
      `total fee=${summary.totalFeeStroops} stroops (${Number(summary.totalFeeStroops) / 10_000_000} testnet XLM)` +
      `${dryRun ? ' [dry run, nothing sent]' : ''}`,
  );
  return summary;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const onlyIdx = args.indexOf('--only');
  const poolIdx = args.indexOf('--pool');
  runKeeper({
    dryRun: args.includes('--dry-run'),
    onlyTag: onlyIdx >= 0 ? args[onlyIdx + 1] : null,
    onlyPool: poolIdx >= 0 ? Number(args[poolIdx + 1]) : null,
  }).catch((e) => {
    console.error('refund-keeper failed:', e.message);
    process.exit(1);
  });
}

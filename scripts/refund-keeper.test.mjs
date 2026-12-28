// Unit tests for the refund keeper phase/action planning.
// Run: node --test scripts/refund-keeper.test.mjs
// Live-network proof (fresh missed + cancelled pools refunded by the
// keeper, second run no-op, open pool untouched) is in
// prep/proof-refund-keeper.json via scripts/prove-refund-keeper.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPool, effectiveTotal, explainActionError, CONTRACTS } from './refund-keeper.mjs';

const CURRENT = CONTRACTS[0];
const LEGACY = CONTRACTS[1];
const NOW = 1_800_000_000;
const base = (n) => BigInt(n) * 10_000_000n;
const pool = (over = {}) => ({
  organizer: 'GORG',
  beneficiary: 'GBEN',
  target: base(100),
  deadline: NOW - 10,
  total_contributed: base(40),
  claimed: false,
  cancelled: false,
  matcher: null,
  match_amount: 0n,
  match_threshold: 0n,
  match_deadline: NOW - 10,
  match_unlocked: false,
  match_refunded: false,
  contributors: ['GALICE', 'GBOB'],
  ...over,
});
const kinds = (plan) => plan.actions.map((a) => `${a.kind}:${a.who ?? '?'}`);

test('open and funded-open pools are never touched', () => {
  assert.deepEqual(planPool(pool({ deadline: NOW + 100 }), CURRENT, NOW).actions, []);
  const funded = planPool(pool({ deadline: NOW + 100, total_contributed: base(150) }), CURRENT, NOW);
  assert.equal(funded.phase, 'funded-open');
  assert.deepEqual(funded.actions, []);
});

test('missed target refunds every contributor, match after its deadline', () => {
  const plan = planPool(
    pool({ matcher: 'GMATCH', match_amount: base(20), match_threshold: base(90) }),
    CURRENT,
    NOW,
  );
  assert.equal(plan.phase, 'missed');
  assert.deepEqual(kinds(plan), ['refund:GALICE', 'refund:GBOB', 'match_refund:GMATCH']);
});

test('missed target holds match refund until match deadline passes', () => {
  const plan = planPool(
    pool({ matcher: 'GMATCH', match_amount: base(20), match_deadline: NOW + 100 }),
    CURRENT,
    NOW,
  );
  assert.deepEqual(kinds(plan), ['refund:GALICE', 'refund:GBOB']);
});

test('cancelled pool refunds contributors and match immediately', () => {
  const plan = planPool(
    pool({ cancelled: true, deadline: NOW + 1000, matcher: 'GMATCH', match_amount: base(20), match_deadline: NOW + 1000 }),
    CURRENT,
    NOW,
  );
  assert.equal(plan.phase, 'cancelled');
  assert.deepEqual(kinds(plan), ['refund:GALICE', 'refund:GBOB', 'match_refund:GMATCH']);
});

test('cancelled pool with unlocked match queues match_refund', () => {
  const plan = planPool(
    pool({ cancelled: true, deadline: NOW + 1000, matcher: 'GMATCH', match_amount: base(20), match_unlocked: true, match_deadline: NOW + 1000 }),
    CURRENT,
    NOW,
  );
  assert.equal(plan.phase, 'cancelled');
  assert.deepEqual(kinds(plan), ['refund:GALICE', 'refund:GBOB', 'match_refund:GMATCH']);
});

test('missed target with unlocked match does not queue match_refund', () => {
  // Effective total 40 + 20 unlocked match = 60 < 100 target: missed,
  // but the contract returns 0 for match_refund until organiser cancel.
  const plan = planPool(
    pool({ matcher: 'GMATCH', match_amount: base(20), match_unlocked: true }),
    CURRENT,
    NOW,
  );
  assert.equal(plan.phase, 'missed');
  assert.deepEqual(kinds(plan), ['refund:GALICE', 'refund:GBOB']);
});

test('claimed overfund returns excess per source, matcher combined once', () => {
  const plan = planPool(
    pool({
      claimed: true,
      total_contributed: base(120),
      matcher: 'GALICE',
      match_amount: base(30),
      match_unlocked: true,
    }),
    CURRENT,
    NOW,
  );
  assert.equal(plan.phase, 'claimed');
  assert.deepEqual(kinds(plan), ['excess_refund:GALICE', 'excess_refund:GBOB']);
});

test('claimable overfund returns excess but never claims for beneficiary', () => {
  const plan = planPool(pool({ total_contributed: base(130) }), CURRENT, NOW);
  assert.equal(plan.phase, 'claimable');
  assert.deepEqual(kinds(plan), ['excess_refund:GALICE', 'excess_refund:GBOB']);
  assert.ok(!plan.actions.some((a) => a.kind === 'claim'));
});

test('legacy generations get refunds but no excess actions', () => {
  const missed = planPool(pool(), LEGACY, NOW);
  assert.deepEqual(kinds(missed), ['refund:GALICE', 'refund:GBOB']);
  const claimed = planPool(pool({ claimed: true, total_contributed: base(130) }), LEGACY, NOW);
  assert.deepEqual(claimed.actions, []);
});

test('exact target claimed pool is settled, nothing owed', () => {
  const plan = planPool(pool({ claimed: true, total_contributed: base(100) }), CURRENT, NOW);
  assert.deepEqual(plan.actions, []);
});

test('pre-list generation asks for contributor recovery', () => {
  const plan = planPool(pool({ contributors: undefined }), LEGACY, NOW);
  assert.deepEqual(plan.actions, [{ kind: 'refund', needsContributors: true }]);
});

test('effective total counts match only when unlocked', () => {
  assert.equal(effectiveTotal(pool({ match_amount: base(20) })), base(40));
  assert.equal(effectiveTotal(pool({ match_amount: base(20), match_unlocked: true })), base(60));
});

test('SAC #13 on refund decodes as missing trustline, not MatchAlreadyFunded', () => {
  const msg = explainActionError(
    'HostError: Error(Contract, #13)',
    { kind: 'refund', who: 'GAWZFE' },
    { token: 'CBIELTK6' },
  );
  assert.match(msg, /no trustline for pool token CBIELTK6/);
  assert.match(msg, /not Cuota MatchAlreadyFunded/);
  assert.equal(explainActionError('boom', { kind: 'refund', who: 'G' }, {}), 'boom');
});

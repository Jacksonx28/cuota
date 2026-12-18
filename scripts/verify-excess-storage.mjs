// Read-only check of the excess storage views the UI now reads
// (excess_total, get_excess_share, excess_claimed) against the excess
// proof pool: 981 raised against a 690 target on the current contract,
// beneficiary claimed 690 and all three sources took their excess back.
// Expected: excess_total 291, every source excess_claimed true, and
// get_excess_share 0 for each (the view is still-payable, so it reads
// 0 once claimed; the UI keeps its estimate for the returned amount).
import * as S from '@stellar/stellar-sdk';
import { readFileSync } from 'node:fs';

const proof = JSON.parse(
  readFileSync(new URL('../prep/proof-excess.json', import.meta.url)),
);
const CONTRACT = proof.cuotaContractId;
const POOL_ID = proof.poolId;
const rpc = new S.rpc.Server('https://soroban-testnet.stellar.org');

async function callView(fn, args = []) {
  const contract = new S.Contract(CONTRACT);
  const source = new S.Account(
    'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
    '0',
  );
  const tx = new S.TransactionBuilder(source, {
    fee: '100',
    networkPassphrase: S.Networks.TESTNET,
  })
    .addOperation(contract.call(fn, ...args))
    .setTimeout(30)
    .build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim) || !sim.result) {
    throw new Error(`${fn} simulation failed: ${JSON.stringify(sim.error ?? sim)}`);
  }
  return S.scValToNative(sim.result.retval);
}

const u64 = (n) => S.nativeToScVal(BigInt(n), { type: 'u64' });
const addr = (pk) => S.nativeToScVal(pk, { type: 'address' });
const usdc = (base) => Number(base) / 10_000_000;

let failures = 0;
function check(name, ok, detail = '') {
  console.log(ok ? 'PASS' : 'FAIL', name, detail);
  if (!ok) failures++;
}

const pool = await callView('get_pool', [u64(POOL_ID)]);
check('pool target 690', usdc(pool.target) === 690, String(usdc(pool.target)));
check(
  'pool contributed 981',
  usdc(pool.total_contributed) === 981,
  String(usdc(pool.total_contributed)),
);
check('pool claimed', pool.claimed === true);
check(
  'pool excess_refunded_total 291',
  usdc(pool.excess_refunded_total) === 291,
  String(usdc(pool.excess_refunded_total)),
);

const total = await callView('excess_total', [u64(POOL_ID)]);
check('excess_total 291', usdc(total) === 291, String(usdc(total)));

for (const role of ['alice', 'bob', 'carol']) {
  const who = proof.wallets[role];
  const [share, claimed] = await Promise.all([
    callView('get_excess_share', [u64(POOL_ID), addr(who)]),
    callView('excess_claimed', [u64(POOL_ID), addr(who)]),
  ]);
  check(`${role} excess_claimed true`, claimed === true, String(claimed));
  check(
    `${role} get_excess_share 0 after claim (still-payable view)`,
    share === 0n,
    String(share),
  );
}

// A non-source stays unclaimed with a zero share.
const tanjiro = proof.wallets.tanjiro;
const [tShare, tClaimed] = await Promise.all([
  callView('get_excess_share', [u64(POOL_ID), addr(tanjiro)]),
  callView('excess_claimed', [u64(POOL_ID), addr(tanjiro)]),
]);
check('covered person excess_claimed false', tClaimed === false, String(tClaimed));
check('covered person get_excess_share 0', tShare === 0n, String(tShare));

if (failures > 0) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log('All excess storage view checks passed.');

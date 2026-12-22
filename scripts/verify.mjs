// Verify Cuota in 60 seconds. Read-only, no keys, no secrets.
//
//   cd scripts && npm install && node verify.mjs
//
// Re-reads live Stellar testnet contract state by RPC simulation and
// prints PASS/FAIL lines for the claims in the README: the real
// Friendsgiving pool settled, excess returned pro-rata, missed and
// cancelled crowd pools refunded, the CCTP pool credited then
// auto-refunded, and a wrong-wallet claim refused by the contract.
// Nothing is signed or sent. Exit code 0 only if every check passes.
import * as S from '@stellar/stellar-sdk';

const CURRENT = 'CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E';
const FRIENDSGIVING_CONTRACT =
  'CAELUOYAEI4IQRJQJVIC5XCQED2XDDS6QVFNAYSXKEYSNVZUAKY24V5B';
const CIRCLE_USDC_SAC =
  'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const CCTP_CONTRIBUTOR =
  'GAWZFEIEFRX35AEW7FXKJF37RUCYLPEPAVICZOW67DBVALB5WNBVVICF';

const rpc = new S.rpc.Server(
  process.env.CUOTA_RPC_URL || 'https://soroban-testnet.stellar.org',
);
const u64 = (n) => S.nativeToScVal(BigInt(n), { type: 'u64' });
const addr = (pk) => S.nativeToScVal(pk, { type: 'address' });
const usdc = (base) => Number(base) / 10_000_000;

let failures = 0;
function check(name, ok, detail = '') {
  console.log(ok ? 'PASS' : 'FAIL', name, detail);
  if (!ok) failures++;
}

async function simulate(contractId, fn, args = []) {
  const source = new S.Account(
    'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
    '0',
  );
  const tx = new S.TransactionBuilder(source, {
    fee: '100',
    networkPassphrase: S.Networks.TESTNET,
  })
    .addOperation(new S.Contract(contractId).call(fn, ...args))
    .setTimeout(30)
    .build();
  return rpc.simulateTransaction(tx);
}

async function view(contractId, fn, args = []) {
  const sim = await simulate(contractId, fn, args);
  if (S.rpc.Api.isSimulationError(sim) || !sim.result) {
    throw new Error(`${fn} simulation failed: ${JSON.stringify(sim.error ?? sim)}`);
  }
  return S.scValToNative(sim.result.retval);
}

const getPool = (contractId, id) => view(contractId, 'get_pool', [u64(id)]);

async function contributionSum(contractId, pool) {
  let sum = 0n;
  for (const who of pool.contributors) {
    sum += await view(contractId, 'get_contribution', [
      u64(pool.__id),
      addr(who),
    ]);
  }
  return sum;
}

console.log('Cuota verify: read-only testnet state, no keys needed\n');

// 1. Real people: Friendsgiving, legacy contract, original terms.
const fg = await getPool(FRIENDSGIVING_CONTRACT, 1);
console.log('Real people (Friendsgiving, legacy contract, original terms)');
check('target 690', usdc(fg.target) === 690, String(usdc(fg.target)));
check(
  'contributed 981 by 3 real people (312 + 269 + 400 cover)',
  usdc(fg.total_contributed) === 981,
  String(usdc(fg.total_contributed)),
);
check('beneficiary claimed', fg.claimed === true);
check(
  'organiser is not the beneficiary (organiser cannot be paid)',
  fg.organizer !== fg.beneficiary,
);

// 2. Excess refund on the current contract: claim exactly target.
const ex = await getPool(CURRENT, 0);
console.log('\nExcess refund (current contract, fresh-wallet proof pool)');
check('raised 981 against 690 target', usdc(ex.total_contributed) === 981);
check('claimed', ex.claimed === true);
check(
  'excess returned pro-rata totals exactly 291',
  usdc(ex.excess_refunded_total) === 291,
  String(usdc(ex.excess_refunded_total)),
);

// 3. Scripted crowd stress, labelled: missed and cancelled refunds.
const missed = await getPool(CURRENT, 10);
missed.__id = 10;
console.log('\nScripted stress (not real users): missed target pool 10');
check('not claimed', missed.claimed === false);
check(
  'every contributor refunded (recorded balances now 0)',
  (await contributionSum(CURRENT, missed)) === 0n,
);
check('locked match refunded to matcher', missed.match_refunded === true);

const cancelled = await getPool(CURRENT, 12);
cancelled.__id = 12;
console.log('\nScripted stress (not real users): cancelled pool 12');
check('cancelled by organiser', cancelled.cancelled === true);
check(
  'every contributor refunded (recorded balances now 0)',
  (await contributionSum(CURRENT, cancelled)) === 0n,
);
check('match refunded to matcher', cancelled.match_refunded === true);

const over = await getPool(CURRENT, 11);
console.log('\nScripted stress (not real users): overfunded pool 11');
check('raised 944.45 against 700 target', usdc(over.total_contributed) === 944.45);
check('claimed exactly target', over.claimed === true);
check(
  'excess returned pro-rata totals 244.45',
  usdc(over.excess_refunded_total) === 244.45,
  String(usdc(over.excess_refunded_total)),
);

// 4. CCTP loop: Base Sepolia burn credited pool 19, missed, refunded.
const cctp = await getPool(CURRENT, 19);
console.log('\nCross-chain CCTP pool 19 (Circle USDC, testnet)');
check('pool token is Circle USDC SAC', cctp.token === CIRCLE_USDC_SAC);
check('credited exactly 1 USDC from the burn', usdc(cctp.total_contributed) === 1);
check('target missed, not claimed', cctp.claimed === false);
const cctpLeft = await view(CURRENT, 'get_contribution', [
  u64(19),
  addr(CCTP_CONTRIBUTOR),
]);
check(
  'auto-refund landed (contributor balance back to 0)',
  cctpLeft === 0n,
  String(usdc(cctpLeft)),
);

// 5. Refusal: wrong wallet claim is rejected by the contract itself.
// Pool 19 is unclaimed; presenting the organiser as claimant must
// fail with contract error 10 (WrongBeneficiary) in simulation.
console.log('\nRefusal (simulation only, nothing sent)');
const wrong = await simulate(CURRENT, 'claim', [
  u64(19),
  addr(cctp.organizer),
  S.nativeToScVal(Buffer.from('not-the-code'), { type: 'bytes' }),
]);
const wrongText = JSON.stringify(wrong.error ?? wrong);
check(
  'organiser claim refused, contract error 10 WrongBeneficiary',
  S.rpc.Api.isSimulationError(wrong) && wrongText.includes('#10'),
);

console.log(
  failures === 0
    ? '\nAll checks passed. Live app: https://getcuota.vercel.app'
    : `\n${failures} check(s) failed.`,
);
process.exit(failures === 0 ? 0 : 1);

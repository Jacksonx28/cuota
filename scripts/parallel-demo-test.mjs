import { readFileSync } from "node:fs";
import * as S from "@stellar/stellar-sdk";

const BASE = process.env.BASE || "http://localhost:3111";
const horizon = new S.Horizon.Server("https://horizon-testnet.stellar.org");

// Issuer public key derived locally; secret never printed.
const env = readFileSync("/home/hatch/workspace/stellar-hacks/cuota/app/.env.local", "utf8");
const secret = env.match(/^DEMO_ISSUER_SECRET=(.+)$/m)[1].trim();
const issuer = S.Keypair.fromSecret(secret).publicKey();
const asset = new S.Asset("USDC", issuer);

const wallets = Array.from({ length: 6 }, () => S.Keypair.random());

// Friendbot + trustline per wallet (wallet-signed, no issuer sequence involved).
await Promise.all(wallets.map(async (kp) => {
  const fb = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!fb.ok) throw new Error(`friendbot ${fb.status} for ${kp.publicKey()}`);
}));
await Promise.all(wallets.map(async (kp) => {
  const account = await horizon.loadAccount(kp.publicKey());
  const tx = new S.TransactionBuilder(account, {
    fee: "10000",
    networkPassphrase: S.Networks.TESTNET,
  })
    .addOperation(S.Operation.changeTrust({ asset }))
    .setTimeout(180)
    .build();
  tx.sign(kp);
  await horizon.submitTransaction(tx);
}));
console.log("6 wallets friendbotted + trustlines set");

// The crowd moment: all six demo-fund calls at once.
const t0 = Date.now();
const results = await Promise.all(wallets.map(async (kp) => {
  const res = await fetch(`${BASE}/api/demo/fund`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: kp.publicKey() }),
  });
  return { address: kp.publicKey(), status: res.status, body: await res.json() };
}));
console.log(`parallel demo-fund wall time: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
for (const r of results) console.log(r.status, JSON.stringify(r.body));

const balances = await Promise.all(wallets.map(async (kp) => {
  const account = await horizon.loadAccount(kp.publicKey());
  const line = account.balances.find(
    (b) => b.asset_code === "USDC" && b.asset_issuer === issuer,
  );
  return line?.balance;
}));
console.log("balances:", balances.join(", "));

const ok =
  results.every((r) => r.status === 200 && r.body.ok && r.body.toppedUp && r.body.txHash) &&
  balances.every((b) => Number(b) === 500);
console.log(ok ? "PARALLEL_DEMO_FUND_PASS 6/6" : "PARALLEL_DEMO_FUND_FAIL");
process.exit(ok ? 0 : 1);

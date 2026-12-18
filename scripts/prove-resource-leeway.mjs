// Fresh-wallet first-contribution proof for Soroban resource leeway.
// Imports the exact helper the app uses (transpiled from app/src), creates
// a fresh proof pool on testnet, then a brand-new contributor makes their
// first contribution. Public proof only: no secrets are written.
import * as S from "@stellar/stellar-sdk";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import ts from "../app/node_modules/typescript/lib/typescript.js";

const helperSource = readFileSync(
  new URL("../app/src/lib/resource-leeway.ts", import.meta.url),
  "utf8",
);
const helperJs = ts.transpileModule(helperSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { addResourceLeeway } = await import(
  `data:text/javascript;base64,${Buffer.from(helperJs).toString("base64")}`
);

const BASE = process.env.CUOTA_BASE ?? "https://getcuota.vercel.app";
const RPC = "https://soroban-testnet.stellar.org";
const HORIZON = "https://horizon-testnet.stellar.org";
const PASS = S.Networks.TESTNET;
const rpc = new S.rpc.Server(RPC);
const horizon = new S.Horizon.Server(HORIZON);
const U = 10_000_000n;
const CONTRACT = "CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E";
const TOKEN = "CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK";

const proof = {
  network: "testnet",
  startedAt: new Date().toISOString(),
  contractId: CONTRACT,
  tokenId: TOKEN,
  accounts: {},
  txs: {},
  resources: {},
  checks: {},
};

async function post(path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

async function fundDemo(kp) {
  let r = await post("/api/demo/fund", { address: kp.publicKey() });
  if (!r.body.ok) throw new Error(`demo fund: ${JSON.stringify(r.body)}`);
  if (r.body.needsTrustline) {
    const acct = await horizon.loadAccount(kp.publicKey());
    const tx = new S.TransactionBuilder(acct, {
      fee: "10000",
      networkPassphrase: PASS,
    })
      .addOperation(
        S.Operation.changeTrust({
          asset: new S.Asset("USDC", r.body.assetIssuer),
        }),
      )
      .setTimeout(180)
      .build();
    tx.sign(kp);
    await horizon.submitTransaction(tx);
    r = await post("/api/demo/fund", { address: kp.publicKey() });
    if (!r.body.ok) throw new Error(`demo fund 2: ${JSON.stringify(r.body)}`);
  }
  return r.body.txHash;
}

function resourceSnapshot(builder) {
  const data = builder.sorobanData;
  return {
    instructions: data.resources.instructions,
    diskReadBytes: data.resources.diskReadBytes,
    writeBytes: data.resources.writeBytes,
    resourceFee: data.resourceFee.toString(),
    baseFee: builder.baseFee,
  };
}

async function invoke(sourceKp, method, args) {
  const acct = await rpc.getAccount(sourceKp.publicKey());
  const tx = new S.TransactionBuilder(acct, {
    fee: "1000000",
    networkPassphrase: PASS,
  })
    .addOperation(new S.Contract(CONTRACT).call(method, ...args))
    .setTimeout(180)
    .build();
  const sim = await rpc.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) {
    throw new Error(`simulate ${method}: ${sim.error}`);
  }
  const builder = S.rpc.assembleTransaction(tx, sim);
  const simulated = resourceSnapshot(builder);
  addResourceLeeway(builder, S.SorobanDataBuilder);
  const assembled = builder.build();
  const withLeeway = resourceSnapshot(builder);

  const latest = await rpc.getLatestLedger();
  for (const op of assembled.operations) {
    if (!op.auth) continue;
    for (let i = 0; i < op.auth.length; i++) {
      const cred = op.auth[i].credentials;
      if (cred.type !== "sorobanCredentialsAddress") continue;
      const addr = S.Address.fromScAddress(cred.address.address).toString();
      if (addr !== sourceKp.publicKey()) continue;
      op.auth[i] = await S.authorizeEntry(
        op.auth[i],
        sourceKp,
        latest.sequence + 100,
        PASS,
      );
    }
  }
  assembled.sign(sourceKp);
  const sent = await rpc.sendTransaction(assembled);
  if (sent.status === "ERROR") {
    throw new Error(`send ${method}: ${JSON.stringify(sent.errorResult)}`);
  }
  let got;
  for (let i = 0; i < 40; i++) {
    got = await rpc.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (got.status !== "SUCCESS") {
    throw new Error(`tx ${method} ${sent.hash}: ${got.status}`);
  }
  return {
    hash: sent.hash,
    returnValue: got.returnValue,
    simulated,
    withLeeway,
  };
}

const addr = (pk) => new S.Address(pk).toScVal();
const i128 = (n) => S.nativeToScVal(n, { type: "i128" });
const u64 = (n) => S.nativeToScVal(BigInt(n), { type: "u64" });

const organizer = S.Keypair.random();
const contributor = S.Keypair.random();
const beneficiary = S.Keypair.random();
proof.accounts = {
  organizer: organizer.publicKey(),
  contributor: contributor.publicKey(),
  beneficiary: beneficiary.publicKey(),
};

proof.txs.demo_fund_organizer = await fundDemo(organizer);
proof.txs.demo_fund_contributor = await fundDemo(contributor);
console.log("fresh organizer and contributor demo-funded");

const now = Math.floor(Date.now() / 1000);
const code = `LEEWAY-${randomBytes(3).toString("hex").toUpperCase()}`;
const created = await invoke(organizer, "create_pool", [
  addr(organizer.publicKey()),
  addr(beneficiary.publicKey()),
  addr(TOKEN),
  S.nativeToScVal("Resource leeway proof", { type: "string" }),
  i128(10n * U),
  u64(now + 86400),
  S.nativeToScVal(createHash("sha256").update(code).digest(), {
    type: "bytes",
  }),
]);
proof.txs.create_pool = created.hash;
proof.resources.create_pool = {
  simulated: created.simulated,
  withLeeway: created.withLeeway,
};
const poolId = Number(S.scValToNative(created.returnValue));
proof.poolId = poolId;
console.log("proof pool created:", poolId, created.hash);

const contributed = await invoke(contributor, "contribute", [
  u64(poolId),
  addr(contributor.publicKey()),
  i128(1n * U),
]);
proof.txs.first_contribution = contributed.hash;
proof.resources.first_contribution = {
  simulated: contributed.simulated,
  withLeeway: contributed.withLeeway,
};
console.log("fresh contributor first contribution:", contributed.hash);

// Read the pool back from contract storage.
const source = new S.Account(
  "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
  "0",
);
const readTx = new S.TransactionBuilder(source, {
  fee: "100",
  networkPassphrase: PASS,
})
  .addOperation(new S.Contract(CONTRACT).call("get_pool", u64(poolId)))
  .setTimeout(30)
  .build();
const readSim = await rpc.simulateTransaction(readTx);
if (S.rpc.Api.isSimulationError(readSim) || !readSim.result) {
  throw new Error("get_pool readback failed");
}
const pool = S.scValToNative(readSim.result.retval);
proof.checks.totalContributedBaseUnits = String(pool.total_contributed);
proof.checks.contributorListed = (pool.contributors ?? []).includes(
  contributor.publicKey(),
);
proof.checks.firstContributionLanded =
  pool.total_contributed === 1n * U && proof.checks.contributorListed;
proof.finishedAt = new Date().toISOString();

writeFileSync(
  new URL("../prep/proof-resource-leeway.json", import.meta.url),
  `${JSON.stringify(proof, null, 2)}\n`,
);
console.log(JSON.stringify(proof, null, 2));
if (!proof.checks.firstContributionLanded) {
  throw new Error("first contribution did not land as expected");
}

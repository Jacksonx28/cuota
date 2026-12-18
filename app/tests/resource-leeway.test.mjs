import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import * as S from "@stellar/stellar-sdk";

const source = await readFile(
  new URL("../src/lib/resource-leeway.ts", import.meta.url),
  "utf8",
);
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { addResourceLeeway } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
);

test("resource leeway bumps write bytes and fee while preserving inclusion fee", () => {
  const account = new S.Account(
    "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    "0",
  );
  const sorobanData = new S.SorobanDataBuilder()
    .setResources(1_000_000, 10_000, 2_000)
    .setResourceFee(200_000n)
    .build();
  const builder = new S.TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: S.Networks.TESTNET,
    sorobanData,
  });

  addResourceLeeway(builder, S.SorobanDataBuilder);

  assert.equal(builder.sorobanData.resources.instructions, 1_350_000);
  assert.equal(builder.sorobanData.resources.diskReadBytes, 16_596);
  assert.equal(builder.sorobanData.resources.writeBytes, 12_192);
  assert.equal(builder.sorobanData.resourceFee, 400_000n);
  // Base fee rises by exactly the extra resource fee, so the caller's
  // inclusion fee is unchanged.
  assert.equal(builder.baseFee, "1200000");
});

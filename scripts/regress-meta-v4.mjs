// Regression: SDK 13.3 threw "Bad union switch: 4" decoding
// TransactionMeta v4 in rpc.getTransaction polling, so a successful
// Freighter create_pool showed as an error. App SDK is now 17.5.0 (scripts pins the same).
// This decodes Jackson's actual creation tx; run: node regress-meta-v4.mjs
import * as S from "@stellar/stellar-sdk";
const server = new S.rpc.Server("https://soroban-testnet.stellar.org");
const hash = "4de315711c00a5b134a4872a6a70b92d93774dac276185b69b58d0ca3c78c495";
const got = await server.getTransaction(hash);
console.log("status", got.status, "returnValue", got.returnValue ? S.scValToNative(got.returnValue) : null);
if (got.status !== "SUCCESS") process.exit(1);

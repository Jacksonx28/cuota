/**
 * Cuota chain client.
 *
 * Reads go to the Soroban RPC `simulateTransaction` endpoint through
 * @stellar/stellar-sdk. The contract is being built in parallel, so the
 * function names and argument shapes below are the agreed interface with
 * clearly marked TODO binding points. Nothing here invents live data:
 * when the contract id is unset or the RPC does not answer, callers get
 * an explicit failure result and the UI says so.
 */

export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL ?? "https://soroban-testnet.stellar.org";
export const CONTRACT_ID = process.env.NEXT_PUBLIC_CUOTA_CONTRACT_ID ?? "";
export const TOKEN_ID = process.env.NEXT_PUBLIC_TOKEN_ID ?? "";
export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const EXPLORER_TX = "https://stellar.expert/explorer/testnet/tx";
export const EXPLORER_ACCOUNT =
  "https://stellar.expert/explorer/testnet/account";

export type PoolStatus = "open" | "funded" | "paid" | "refunded" | "expired";

export interface Contribution {
  /** Display name if the contributor shared one, else a shortened address. */
  label: string;
  address: string;
  /** USDC amount in whole units, e.g. 25.5 */
  amount: number;
  txHash?: string;
  at?: string;
}

export interface Pool {
  id: string;
  title: string;
  beneficiary: string;
  beneficiaryLabel?: string;
  targetUsdc: number;
  raisedUsdc: number;
  /** Unix seconds. */
  deadline: number;
  status: PoolStatus;
  contributions: Contribution[];
  matching?: {
    /** USDC pledged by the matcher. */
    amountUsdc: number;
    /** Raised amount at which the match unlocks. */
    thresholdUsdc: number;
    unlocked: boolean;
    matcherLabel?: string;
  };
  /** Settlement transaction hash once paid or refunded. */
  settlementTx?: string;
  isDemo?: boolean;
}

export type PoolResult =
  | { ok: true; pool: Pool }
  | {
      ok: false;
      reason: "not-configured" | "not-found" | "chain-unreachable";
      detail: string;
    };

/**
 * TODO(binding): confirm against the deployed contract interface.
 * Expected read: `get_pool(pool_id: u64) -> Pool` where Pool carries
 * title, beneficiary, target, raised, deadline, status, matching terms.
 * Contributions are expected from `get_contributions(pool_id)` or from
 * contract events; the mapping below tolerates both shapes.
 */
export async function fetchPool(id: string): Promise<PoolResult> {
  if (!CONTRACT_ID) {
    return {
      ok: false,
      reason: "not-configured",
      detail:
        "No contract id is configured yet, so there is nothing to read from the chain. Set NEXT_PUBLIC_CUOTA_CONTRACT_ID after the testnet deploy.",
    };
  }
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId < 0) {
    return {
      ok: false,
      reason: "not-found",
      detail: "Pool ids are numbers. Check the link you were sent.",
    };
  }
  try {
    const sdk = await import("@stellar/stellar-sdk");
    const server = new sdk.rpc.Server(RPC_URL);
    const contract = new sdk.Contract(CONTRACT_ID);
    // Read-only simulation needs a source account; the contract account
    // itself works as a stand-in because nothing is signed or submitted.
    const source = new sdk.Account(
      "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      "0",
    );
    const tx = new sdk.TransactionBuilder(source, {
      fee: "100",
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(
        contract.call("get_pool", sdk.nativeToScVal(numericId, { type: "u64" })),
      )
      .setTimeout(30)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (sdk.rpc.Api.isSimulationError(sim) || !sim.result) {
      return {
        ok: false,
        reason: "not-found",
        detail:
          "The contract answered, but it has no pool with this id. Check the link you were sent.",
      };
    }
    const raw = sdk.scValToNative(sim.result.retval) as Record<string, unknown>;
    return { ok: true, pool: mapPool(id, raw) };
  } catch {
    return {
      ok: false,
      reason: "chain-unreachable",
      detail:
        "The Stellar testnet RPC is not answering right now. Your money is not affected by this page failing to load. Try again in a minute.",
    };
  }
}

/** Field names follow the deployed contract Pool struct (prep/contract-notes.md). */
function mapPool(id: string, raw: Record<string, unknown>): Pool {
  const num = (v: unknown) =>
    typeof v === "bigint" ? Number(v) / 10_000_000 : Number(v ?? 0);
  const contributed = num(raw.total_contributed);
  const matchAmount = num(raw.match_amount);
  const matchThreshold = num(raw.match_threshold);
  const matchUnlocked = raw.match_unlocked === true;
  const raised = contributed + (matchUnlocked ? matchAmount : 0);
  const target = num(raw.target);
  const deadline = Number(raw.deadline ?? 0);
  const status: PoolStatus =
    raw.claimed === true
      ? "paid"
      : raised >= target && target > 0
        ? "funded"
        : deadline > 0 && deadline < Math.floor(Date.now() / 1000)
          ? "expired"
          : "open";
  return {
    id,
    title: String(raw.name ?? "Untitled bill"),
    beneficiary: String(raw.beneficiary ?? ""),
    targetUsdc: target,
    raisedUsdc: raised,
    deadline,
    status,
    contributions: [],
    matching:
      matchAmount > 0
        ? {
            amountUsdc: matchAmount,
            thresholdUsdc: matchThreshold,
            unlocked: matchUnlocked,
          }
        : undefined,
  };
}

/**
 * Write paths. Each returns a plain result instead of throwing so forms
 * can show the error next to the button.
 *
 * TODO(binding): `create_pool`, `contribute`, `claim` argument order and
 * the claim-code hash scheme must match the deployed contract. Claim is
 * expected to be submitted as a fee-bump / sponsored transaction so the
 * beneficiary needs zero XLM; that sponsorship service is not wired yet.
 */
export interface WriteResult {
  ok: boolean;
  txHash?: string;
  error?: string;
}

export async function writeNotReady(action: string): Promise<WriteResult> {
  if (!CONTRACT_ID) {
    return {
      ok: false,
      error: `The contract is not deployed to testnet yet, so ${action} cannot be sent. This form is ready to bind once NEXT_PUBLIC_CUOTA_CONTRACT_ID is set.`,
    };
  }
  return {
    ok: false,
    error: `Wallet signing for ${action} is not bound yet. Connect Freighter and try again after the contract binding lands.`,
  };
}

/* ---------- formatting helpers ---------- */

export function fmtUsdc(n: number): string {
  return n.toLocaleString("en-US", {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function shortAddress(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export function shortHash(h: string): string {
  return h.length > 16 ? `${h.slice(0, 8)}…${h.slice(-6)}` : h;
}

export function generateClaimCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8).join("")}`;
}

/* ---------- demo bill (sample data, always labelled) ---------- */

/**
 * Sample data for design review only. Every surface that renders this
 * carries a visible "Demo bill, sample data" badge. It is never mixed
 * with chain reads.
 */
export const DEMO_POOL: Pool = {
  id: "demo",
  title: "Mama's hospital bill, Ward 4",
  beneficiary: "GBDEMO7X4K2M9QWERTYUIOPASDFGHJKLZXCVBNM1234567890ABCDE",
  beneficiaryLabel: "St. Nicholas Hospital account",
  targetUsdc: 600,
  raisedUsdc: 415,
  deadline: Math.floor(Date.now() / 1000) + 3 * 24 * 3600 + 7 * 3600,
  status: "open",
  isDemo: true,
  matching: {
    amountUsdc: 150,
    thresholdUsdc: 400,
    unlocked: true,
    matcherLabel: "Uncle Bayo",
  },
  contributions: [
    { label: "Adaeze", address: "GADA", amount: 120, at: "Mon 9:12" },
    { label: "Tunde", address: "GTUN", amount: 80, at: "Mon 11:40" },
    { label: "Funmi", address: "GFUN", amount: 65, at: "Tue 8:03" },
    { label: "Chidi", address: "GCHI", amount: 50, at: "Tue 19:26" },
    { label: "Mrs Okafor", address: "GOKA", amount: 60, at: "Wed 7:15" },
    { label: "Seun", address: "GSEU", amount: 40, at: "Wed 21:02" },
  ],
};

export const DEMO_PAID_POOL: Pool = {
  ...DEMO_POOL,
  raisedUsdc: 600,
  status: "paid",
};

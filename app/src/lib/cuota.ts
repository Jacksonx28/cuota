/**
 * Cuota chain client: reads, event history, formatting, demo bill.
 *
 * Anyone with a pool link can view and contribute; there is no account
 * system. Reads go to the Soroban RPC through @stellar/stellar-sdk.
 * Nothing here invents live data: when the RPC does not answer, callers
 * get an explicit failure result and the UI says so.
 */

export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL || "https://soroban-testnet.stellar.org";
export const HORIZON_URL =
  process.env.NEXT_PUBLIC_HORIZON_URL || "https://horizon-testnet.stellar.org";
/** Deployed testnet contract (Phase 1 proof); env can override. */
export const CONTRACT_ID =
  process.env.NEXT_PUBLIC_CUOTA_CONTRACT_ID ||
  "CCD3ZVPQMATTAO5QNGYW2IV53S5MDI52N4RVKQTNE6NVRUKALQTOTG2E";
/**
 * Every Cuota contract generation still holding user bills. Redeploys
 * must never orphan bills: My bills enumerates all of these, pool links
 * carry a contract tag (?c=...), and writes route to the pool's own
 * contract under its original terms. When the next contract ships, add
 * the outgoing one here as legacy instead of replacing it.
 */
export interface KnownContract {
  id: string;
  /** Short tag carried in pool links, e.g. /pool/1?c=caeluoya */
  tag: string;
  label: string;
  legacy: boolean;
  supportsCover: boolean;
  supportsCancelExit: boolean;
  supportsRotate: boolean;
  supportsExcessRefund: boolean;
  supportsCctp: boolean;
}

// Note CAEL supportsCctp is false on purpose: its paired adapter is
// superseded and the relayer only credits current-contract pools, so
// enabling the CCTP panel there would credit the wrong contract.
export const KNOWN_CONTRACTS: KnownContract[] = [
  { id: CONTRACT_ID, tag: "ccd3zv", label: "Current contract", legacy: false, supportsCover: true, supportsCancelExit: true, supportsRotate: true, supportsExcessRefund: true, supportsCctp: true },
  { id: "CAELUOYAEI4IQRJQJVIC5XCQED2XDDS6QVFNAYSXKEYSNVZUAKY24V5B", tag: "caeluoya", label: "Earlier contract (before excess refunds)", legacy: true, supportsCover: true, supportsCancelExit: true, supportsRotate: true, supportsExcessRefund: false, supportsCctp: false },
  { id: "CBN7XSNOJHNQT2JSJNCVLVEYJVZSNQ6HWHI4FNFZQWJXBRMY7F5BKCRF", tag: "cbn7xsno", label: "Earlier contract (cover-my-share era)", legacy: true, supportsCover: true, supportsCancelExit: true, supportsRotate: true, supportsExcessRefund: false, supportsCctp: false },
  { id: "CAVUMRCNQ7NZW4UTQZG5L7QDQSFIQHSK2X6VTA43HUNH2YPCTP3HXLG3", tag: "cavumrcn", label: "Earlier contract (cancel and exit era)", legacy: true, supportsCover: false, supportsCancelExit: true, supportsRotate: true, supportsExcessRefund: false, supportsCctp: false },
  { id: "CCU7FMRR5VNOX6Z3PA6UXBHJHH7ISHP3LIMXLBUESY2GSDMZD3UNRFLW", tag: "ccu7fmrr", label: "Earlier contract (claim-code recovery era)", legacy: true, supportsCover: false, supportsCancelExit: false, supportsRotate: true, supportsExcessRefund: false, supportsCctp: false },
  { id: "CDWXQ67K5DTYFEZBX67Z6GQJW7YAX7TGIFFIVLSQWSWSOWU34AQLGTHE", tag: "cdwxq67k", label: "First contract", legacy: true, supportsCover: false, supportsCancelExit: false, supportsRotate: false, supportsExcessRefund: false, supportsCctp: false },
];

export function contractByTag(tag?: string | null): KnownContract | null {
  if (!tag) return null;
  const t = tag.toLowerCase();
  // Exact tag or full id only: prefix matching resolves ambiguous
  // tags to the wrong generation.
  return KNOWN_CONTRACTS.find((c) => c.tag === t || c.id.toLowerCase() === t) ?? null;
}

export function contractById(id?: string | null): KnownContract {
  return KNOWN_CONTRACTS.find((c) => c.id === id) ?? KNOWN_CONTRACTS[0];
}

export function isKnownContractId(id?: string | null): boolean {
  return KNOWN_CONTRACTS.some((c) => c.id === id);
}

/** Canonical pool link: always carries the contract tag so a future
 *  redeploy can never point an old link at a different bill. */
export function poolHref(
  pool: { id: string; contractId?: string; isDemo?: boolean },
  suffix: "" | "/claim" | "/receipt" = "",
): string {
  if (pool.isDemo || pool.id === "demo") return `/pool/demo${suffix}`;
  return `/pool/${pool.id}${suffix}?c=${contractById(pool.contractId).tag}`;
}

/** Test USDC-like SAC issued by our testnet issuer. Not Circle USDC. */
export const TOKEN_ID =
  process.env.NEXT_PUBLIC_TOKEN_ID ||
  "CC7LRA6TKI4P5CLVI6RU6ESGA3LLHTNYMV6JOYYKM6QW6XBQEYVKG4FK";
export const CCTP_ADAPTER_ID =
  process.env.NEXT_PUBLIC_CCTP_ADAPTER_ID || "CALSSBVQM37XP4W6UTOZAZLBYVHA3YOZBS2UKV2JITBFE65VLOC7LXPS";
/** Circle USDC SAC on Stellar testnet: the only token CCTP mints into. */
export const CIRCLE_USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const CIRCLE_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const CCTP_FORWARDER = "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ";
/** Forwarder raw contract id bytes, hex: mintRecipient and
 *  destinationCaller on the source chain, both, or funds strand. */
export const CCTP_FORWARDER_RAW_HEX =
  "3de86ac50b47eaf2840fe23e48179551660fd1072fba6f445d4a6bd7af4ab93e";
export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const EXPLORER_TX = "https://stellar.expert/explorer/testnet/tx";
export const EXPLORER_ACCOUNT =
  "https://stellar.expert/explorer/testnet/account";
export const DECIMALS = 10_000_000n;

export type PoolStatus = "open" | "funded" | "paid" | "refunded" | "expired" | "cancelled";

/** What actions are valid on a bill right now. Status alone is not
 *  enough: a funded bill past its deadline is "funded" by status but
 *  contributions are closed and the beneficiary claim is the action. */
export type PoolPhase =
  | "open" // before deadline, target not met: contribute, cover, match
  | "funded-open" // target met, deadline ahead: extra shares still allowed, labelled
  | "claimable" // deadline passed, target met, unclaimed: beneficiary claims
  | "missed" // deadline passed, target missed: refunds
  | "claimed" // beneficiary claimed: receipt, excess refunds if any
  | "cancelled"; // organiser cancelled pre-target: refunds

export function poolPhase(
  pool: Pick<Pool, "claimed" | "cancelled" | "raisedUsdc" | "targetUsdc" | "deadline">,
  nowSec: number = Math.floor(Date.now() / 1000),
): PoolPhase {
  if (pool.claimed) return "claimed";
  if (pool.cancelled) return "cancelled";
  const targetMet = pool.targetUsdc > 0 && pool.raisedUsdc >= pool.targetUsdc;
  if (nowSec > pool.deadline) return targetMet ? "claimable" : "missed";
  return targetMet ? "funded-open" : "open";
}

/** Contributions (and cover, match, CCTP) only before the deadline on
 *  an unclaimed, uncancelled bill. */
export function contributionsOpen(
  pool: Pick<Pool, "claimed" | "cancelled" | "raisedUsdc" | "targetUsdc" | "deadline">,
  nowSec?: number,
): boolean {
  const phase = poolPhase(pool, nowSec);
  return phase === "open" || phase === "funded-open";
}

export interface Contribution {
  label: string;
  address: string;
  /** USDC amount in whole units, e.g. 25.5 */
  amount: number;
  txHash?: string;
  at?: string;
  /** Cover-my-share: address is the payer (money rights), this is whose
   *  share they covered. Display attribution only. */
  coveredFor?: string;
  coveredName?: string;
}

export interface PoolEvent {
  kind:
    | "create"
    | "contribute"
    | "match_funded"
    | "match_unlock"
    | "match_refund"
    | "claim"
    | "refund"
    | "cancel"
    | "rotate_code"
    | "withdraw_request"
    | "withdraw_approve"
    | "withdraw"
    | "withdraw_cancel"
    | "cover"
    | "excess_refund"
    | "cctp_contribute";
  address?: string;
  coveredFor?: string;
  coveredName?: string;
  amountUsdc?: number;
  txHash: string;
  at: string;
}

export interface Pool {
  id: string;
  /** Contract this bill lives on; writes must route here, not current. */
  contractId: string;
  contractTag: string;
  contractLabel: string;
  legacy: boolean;
  supportsCover: boolean;
  supportsCancelExit: boolean;
  supportsRotate: boolean;
  supportsExcessRefund: boolean;
  supportsCctp: boolean;
  title: string;
  organizer: string;
  beneficiary: string;
  beneficiaryLabel?: string;
  tokenId: string;
  targetUsdc: number;
  /** Non-match contributions only. */
  contributedUsdc: number;
  /** Contributions plus unlocked match: what counts toward the target. */
  raisedUsdc: number;
  /** Unix seconds. */
  deadline: number;
  status: PoolStatus;
  claimed: boolean;
  cancelled?: boolean;
  /** Contributor addresses stored on the pool itself. Unlike contract
   *  events, this survives the RPC retention window (about 7 days). */
  contributorAddresses?: string[];
  contributions: Contribution[];
  events: PoolEvent[];
  matching?: {
    amountUsdc: number;
    thresholdUsdc: number;
    unlocked: boolean;
    refunded: boolean;
    matcher: string;
    matcherLabel?: string;
    /** Unix seconds. */
    deadline: number;
  };
  settlementTx?: string;
  /** Excess already returned pro-rata (base-unit exact from contract). */
  excessRefundedUsdc?: number;
  /** Excess total from contract storage (excess_total view). Only set
   *  on excess-supporting contracts once the total is final; absent
   *  means fall back to raised minus target. */
  excessTotalUsdc?: number;
  /** Per-source still-payable excess share from contract storage
   *  (get_excess_share view), keyed by source address. The contract
   *  returns 0 once a source has claimed, so a claimed row's returned
   *  amount still comes from the local estimate. Absent on legacy
   *  contracts and when the storage read failed. */
  excessShareUsdc?: Record<string, number>;
  /** Per-source excess done state from contract storage
   *  (excess_claimed view), keyed by source address. Unlike
   *  excess_refund events this survives the RPC retention window.
   *  Absent on legacy contracts and when the storage read failed;
   *  callers then fall back to event inference. */
  excessClaimed?: Record<string, boolean>;
  /** Unix seconds, from chain. Used to window event scans. */
  createdAt?: number;
  isDemo?: boolean;
}

export type PoolResult =
  | { ok: true; pool: Pool }
  | {
      ok: false;
      reason: "not-configured" | "not-found" | "chain-unreachable";
      detail: string;
    };

/** Contract error codes (contracts/cuota/src/lib.rs) in plain words. */
export const CONTRACT_ERRORS: Record<number, string> = {
  1: "No bill with this id exists on the contract.",
  2: "The target must be above zero.",
  3: "The deadline must be in the future.",
  4: "The beneficiary cannot be the organiser. The organiser can never receive the pot.",
  5: "The claim code hash was empty. Generate a fresh claim code.",
  6: "The amount must be above zero.",
  7: "The deadline has passed, so this bill no longer accepts contributions.",
  8: "This bill has already been claimed. The claim code is single-use.",
  9: "The target has not been reached yet, so the bill cannot be claimed.",
  10: "Only the named beneficiary can claim this bill. Not the organiser, not anyone else.",
  11: "That claim code does not match this bill. Check it and try again.",
  16: "Only the organiser of this bill can do that.",
  17: "This bill was cancelled by its organiser. Contributions are refundable.",
  18: "This bill cannot be cancelled now. The target has been met, so the money belongs to the beneficiary claim path.",
  19: "No withdrawal request is open for that contributor.",
  20: "Withdrawal is not eligible yet. Wait for the 48 hour delay, or get a majority of the other contributors to approve.",
  21: "The target has been met, so exits are void. The money now belongs to the beneficiary claim path.",
  22: "Only another contributor to this bill can vote on that exit.",
  24: "Only the CCTP adapter can credit a cross-chain mint.",
  25: "That CCTP mint was already credited. It cannot count twice.",
  26: "Cross-chain contributions need a Circle USDC bill. This bill uses the demo token.",
  23: "Covering your own share is just a contribution. Use the normal form, or send the cover link to someone else.",
  12: "Refunds are not available for this bill right now.",
  13: "This bill already has a matching pledge.",
  14: "The matching terms are not valid. Check the amount, threshold, and match deadline.",
  15: "That amount is too large for the contract to add up safely.",
  27: "Excess refunds are not available yet. They open once the beneficiary has claimed, or the deadline has passed with the target met, so the final total is known.",
};

export function plainChainError(raw: string, method?: string): string {
  const m = raw.match(/Error\(Contract, #(\d+)\)/);
  if (m) {
    // #13 is ambiguous: Cuota's MatchAlreadyFunded, but also the
    // token SAC's "trustline entry is missing" when a transfer
    // recipient cannot hold the asset. Only fund_match raises
    // Cuota's #13; on refund/claim/contribute paths it is the SAC
    // one (pool 19, 2026-12-20: CCTP contributor with no Circle
    // USDC trustline, refund transfer reverted #13).
    if (Number(m[1]) === 13 && method && method !== "fund_match")
      return "The receiving account cannot hold this bill's USDC yet: it has no trustline for that asset. The account owner must add the USDC trustline in their wallet first, then this can be retried. No money moved.";
    const text = CONTRACT_ERRORS[Number(m[1])];
    if (text) return text;
  }
  if (/insufficient balance|underfunded|balance is not sufficient/i.test(raw))
    return "That account does not hold enough test USDC for this. Fund the demo wallet or lower the amount.";
  if (/trustline/i.test(raw))
    return "That account cannot receive test USDC yet. On the claim page, tap the setup button first: Cuota sponsors the trustline, so it costs you no XLM.";
  if (/invalid.*address|checksum|strkey/i.test(raw))
    return "That Stellar address is not valid. Check it character by character and try again.";
  if (/tx_bad_seq|bad sequence/i.test(raw))
    return "The account sequence moved under us. Try again once.";
  if (/tx_insufficient_fee|insufficient fee/i.test(raw))
    return "The network fee was too low this time. Try again.";
  return raw.length > 220 ? `${raw.slice(0, 220)}…` : raw;
}

type Sdk = typeof import("@stellar/stellar-sdk");

async function sdk(): Promise<Sdk> {
  return import("@stellar/stellar-sdk");
}

/**
 * Soroban RPC retains a rolling window of ledgers (120,960 on testnet at
 * last check). Asking getEvents for a startLedger older than that window
 * is a hard error, not an empty page, so every scan clamps inside it.
 * Keep a safety margin under the known retention, and if the RPC still
 * rejects the range, parse its stated minimum and retry from there.
 */
export const RPC_RETENTION_LEDGERS = 110_000;

export function clampStartLedger(latest: number, wantedBack: number): number {
  return Math.max(1, latest - Math.min(wantedBack, RPC_RETENTION_LEDGERS));
}

/** The RPC range error names the oldest ledger it still holds. */
export function retentionFloorFromError(err: unknown): number | null {
  const m = String((err as Error)?.message ?? err).match(
    /startLedger must be within the ledger range: (\d+) - (\d+)/,
  );
  return m ? Number(m[1]) : null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry a read with backoff and a per-attempt timeout. Reads only:
 *  never wrap a submission in this, a retried write could double-send. */
export async function rpcRead<T>(
  label: string,
  fn: () => Promise<T>,
  attempts = 3,
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await Promise.race([
        fn(),
        sleep(12_000).then(() => {
          throw new Error(`${label} timed out after 12s`);
        }),
      ]);
    } catch (err) {
      lastErr = err;
      console.warn(`[cuota] ${label} attempt ${i + 1}/${attempts} failed:`, err);
      if (i < attempts - 1) await sleep(500 * 2 ** i);
    }
  }
  throw lastErr;
}

/** getEvents first page, self-healing if the start ledger aged out of
 *  the retention window between getLatestLedger and the scan. */
async function firstEventsPage(
  server: InstanceType<Sdk["rpc"]["Server"]>,
  startLedger: number,
  filters: Parameters<InstanceType<Sdk["rpc"]["Server"]>["getEvents"]>[0]["filters"],
) {
  try {
    return await rpcRead("getEvents", () =>
      server.getEvents({ startLedger, filters, limit: 200 }),
    );
  } catch (err) {
    const floor = retentionFloorFromError(err);
    if (floor === null || floor <= startLedger) throw err;
    console.warn(
      `[cuota] startLedger ${startLedger} before retention floor ${floor}; rescanning from floor`,
    );
    return rpcRead("getEvents", () =>
      server.getEvents({ startLedger: floor, filters, limit: 200 }),
    );
  }
}

/** Simulate a read-only contract view. Returns null when the contract
 *  itself rejects the call (for example, no pool with that id); throws
 *  only when the RPC never answers after retries. */
async function callView(
  fn: string,
  args: Parameters<InstanceType<Sdk["Contract"]>["call"]>[1][] = [],
  contractId: string = CONTRACT_ID,
): Promise<unknown> {
  const S = await sdk();
  const server = new S.rpc.Server(RPC_URL);
  const contract = new S.Contract(contractId);
  const source = new S.Account(
    "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    "0",
  );
  const tx = new S.TransactionBuilder(source, {
    fee: "100",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(fn, ...args))
    .setTimeout(30)
    .build();
  const sim = await rpcRead(`${fn} simulation`, () =>
    server.simulateTransaction(tx),
  );
  if (S.rpc.Api.isSimulationError(sim) || !sim.result) return null;
  return S.scValToNative(sim.result.retval);
}

/**
 * Read one pool. With a contract tag, read exactly that contract.
 * Without one (links shared before tagging existed), resolve across
 * known contracts newest-legacy first: a bare /pool/1 shared before
 * the excess-refund redeploy means Friendsgiving on CAELUOYA, not the
 * unrelated pool 1 later created on the current contract. Every link
 * the site generates now carries ?c=, so bare links are only legacy.
 */
export async function fetchPool(
  id: string,
  contractTag?: string | null,
): Promise<PoolResult> {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId < 0) {
    return {
      ok: false,
      reason: "not-found",
      detail: "Pool ids are numbers. Check the link you were sent.",
    };
  }
  try {
    const S = await sdk();
    const tagged = contractByTag(contractTag);
    const candidates = tagged
      ? [tagged]
      : [
          ...KNOWN_CONTRACTS.filter((c) => c.legacy),
          ...KNOWN_CONTRACTS.filter((c) => !c.legacy),
        ];
    let found: { known: KnownContract; raw: Record<string, unknown> } | null =
      null;
    for (const known of candidates) {
      const raw = await callView(
        "get_pool",
        [S.nativeToScVal(numericId, { type: "u64" })],
        known.id,
      );
      if (raw && typeof raw === "object") {
        found = { known, raw: raw as Record<string, unknown> };
        break;
      }
    }
    if (!found) {
      return {
        ok: false,
        reason: "not-found",
        detail:
          "The contract answered, but it has no pool with this id. Check the link you were sent.",
      };
    }
    const pool = mapPool(id, found.raw, found.known);
    const events = await fetchPoolEvents(
      numericId,
      pool.createdAt,
      pool.contractId,
    ).catch(() => []);
    pool.events = events;
    pool.contributions = events
      .filter((e) => (e.kind === "contribute" || e.kind === "cover" || e.kind === "cctp_contribute") && e.address)
      .map((e) => ({
        label:
          e.kind === "cover"
            ? `${e.coveredName ?? "A friend"}'s share, covered by ${shortAddress(e.address as string)}`
            : e.kind === "cctp_contribute"
              ? `${shortAddress(e.address as string)} via CCTP`
              : shortAddress(e.address as string),
        address: e.address as string,
        amount: e.amountUsdc ?? 0,
        txHash: e.txHash,
        at: formatWhen(e.at),
        coveredFor: e.coveredFor,
        coveredName: e.coveredName,
      }));
    // Events age out of the RPC retention window (about 7 days), so an
    // older bill would lose its contributor lines even though the money
    // and the contributor list are still on the contract. Past that age,
    // read the lines from contract storage instead: current amounts per
    // contributor, without tx hashes or cover attribution.
    const eventsAgedOut =
      pool.createdAt !== undefined &&
      Date.now() / 1000 - pool.createdAt > RPC_RETENTION_LEDGERS * 5.5;
    if (eventsAgedOut && (pool.contributorAddresses?.length ?? 0) > 0) {
      try {
        const S = await sdk();
        const rows = await Promise.all(
          pool.contributorAddresses!.map(async (address) => {
            const rawAmount = await callView(
              "get_contribution",
              [
                S.nativeToScVal(numericId, { type: "u64" }),
                S.nativeToScVal(address, { type: "address" }),
              ],
              pool.contractId,
            );
            const amount =
              typeof rawAmount === "bigint"
                ? Number(rawAmount) / 10_000_000
                : Number(rawAmount ?? 0) / 10_000_000;
            return { label: shortAddress(address), address, amount };
          }),
        );
        const live = rows.filter((r) => r.amount > 0);
        if (live.length > 0) pool.contributions = live;
      } catch (err) {
        console.warn("[cuota] contributor fallback read failed:", err);
      }
    }
    // Excess shares and done state from contract storage, so the
    // excess UI does not depend on excess_refund events that age out
    // of RPC retention. Only on contracts with the excess views, and
    // only once the total is final (claimed, or deadline passed with
    // the target met), which is when PoolActions shows the refunds.
    // Legacy pools never get these fields and keep event inference.
    // A failed read leaves the fields absent rather than failing the
    // whole pool load; the UI then falls back to estimate plus events.
    if (
      pool.supportsExcessRefund &&
      !pool.cancelled &&
      excessUsdc(pool) > 0 &&
      (pool.claimed || Date.now() / 1000 > pool.deadline)
    ) {
      try {
        const S = await sdk();
        const poolArg = S.nativeToScVal(numericId, { type: "u64" });
        const [rawTotal, rows] = await Promise.all([
          callView("excess_total", [poolArg], pool.contractId).catch(
            () => null,
          ),
          Promise.all(
            excessSources(pool).map(async ({ address }) => {
              const whoArg = S.nativeToScVal(address, { type: "address" });
              const [rawShare, rawClaimed] = await Promise.all([
                callView(
                  "get_excess_share",
                  [poolArg, whoArg],
                  pool.contractId,
                ).catch(() => null),
                callView(
                  "excess_claimed",
                  [poolArg, whoArg],
                  pool.contractId,
                ).catch(() => null),
              ]);
              return { address, rawShare, rawClaimed };
            }),
          ),
        ]);
        if (typeof rawTotal === "bigint")
          pool.excessTotalUsdc = Number(rawTotal) / 10_000_000;
        const shareUsdc: Record<string, number> = {};
        const claimed: Record<string, boolean> = {};
        for (const row of rows) {
          if (typeof row.rawShare === "bigint")
            shareUsdc[row.address] = Number(row.rawShare) / 10_000_000;
          if (typeof row.rawClaimed === "boolean")
            claimed[row.address] = row.rawClaimed;
        }
        if (Object.keys(shareUsdc).length > 0)
          pool.excessShareUsdc = shareUsdc;
        if (Object.keys(claimed).length > 0) pool.excessClaimed = claimed;
      } catch (err) {
        console.warn("[cuota] excess storage read failed:", err);
      }
    }
    const claim = events.find((e) => e.kind === "claim");
    if (claim) pool.settlementTx = claim.txHash;
    if (
      pool.status === "expired" &&
      events.some((e) => e.kind === "refund") &&
      pool.contributions.length > 0 &&
      refundedAddresses(events).size >=
        new Set(pool.contributions.map((c) => c.address)).size
    ) {
      pool.status = "refunded";
    }
    return { ok: true, pool };
  } catch (err) {
    console.warn("[cuota] fetchPool failed after retries:", err);
    return {
      ok: false,
      reason: "chain-unreachable",
      detail:
        "The Stellar testnet RPC is not answering right now. Your money is not affected by this page failing to load. Try again in a minute.",
    };
  }
}

export function refundedAddresses(events: PoolEvent[]): Set<string> {
  return new Set(
    events.filter((e) => e.kind === "refund" && e.address).map((e) => e.address as string),
  );
}

/**
 * Contributor and settlement history from real contract events.
 * Soroban RPC retains a rolling window of ledgers; we scan the widest
 * window the RPC accepts and page through with cursors.
 */
export async function fetchPoolEvents(
  poolId: number,
  createdAt?: number,
  contractId: string = CONTRACT_ID,
): Promise<PoolEvent[]> {
  const S = await sdk();
  const server = new S.rpc.Server(RPC_URL);
  const latest = await rpcRead("getLatestLedger", () => server.getLatestLedger());
  // Start before the pool's creation ledger. Ledger close time is
  // about 5s; estimating with 4.5s plus a wide buffer keeps the start
  // safely before creation (5.5s undershot and missed older bills'
  // creation events entirely).
  const ageLedgers = createdAt
    ? Math.ceil((Date.now() / 1000 - createdAt) / 4.5) + 5_000
    : 20_000;
  let startLedger = clampStartLedger(latest.sequence, ageLedgers);
  // Wildcard first topic: every Cuota event carries (kind, pool_id), and
  // the RPC allows at most 5 topic filters, so match on pool_id alone.
  const topics = [["*", S.nativeToScVal(poolId, { type: "u64" }).toXDR("base64")]];
  const filters = [{ type: "contract" as const, contractIds: [contractId], topics }];
  const out: PoolEvent[] = [];
  const seen = new Set<string>();
  // Windowed scan: cursor paging from an old start ledger can stop
  // before reaching the pool's events, so walk explicit 10k-ledger
  // windows from start to latest and collect every match.
  const WINDOW = 10_000;
  for (let from = startLedger; from <= latest.sequence; from += WINDOW) {
    const to = Math.min(from + WINDOW, latest.sequence + 1);
    let res;
    try {
      // Page with cursors: a busy pool can exceed 200 events per window.
      const pages: Awaited<ReturnType<typeof server.getEvents>>[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 10; page++) {
        const r = await rpcRead("getEvents window", () =>
          server.getEvents(
            cursor
              ? { cursor, filters, limit: 200 }
              : { startLedger: from, endLedger: to, filters, limit: 200 },
          ),
        );
        pages.push(r);
        if (r.events.length < 200 || !r.cursor) break;
        cursor = r.cursor;
      }
      res = { events: pages.flatMap((r) => r.events) };
    } catch (err) {
      const floor = retentionFloorFromError(err);
      if (floor === null || floor <= from) throw err;
      console.warn(
        `[cuota] startLedger ${from} before retention floor ${floor}; rescanning from floor`,
      );
      startLedger = floor;
      from = floor - WINDOW;
      continue;
    }
    for (const ev of res.events) {
      const kind = String(S.scValToNative(ev.topic[0])) as PoolEvent["kind"];
      const value = S.scValToNative(ev.value) as unknown[];
      const first = Array.isArray(value) ? value[0] : undefined;
      const second = Array.isArray(value) ? value[1] : undefined;
      // cover event: (payer, covered_for, covered_name, amount, total)
      const isCover = kind === "cover" && Array.isArray(value);
      const event: PoolEvent = {
        kind,
        address: typeof first === "string" ? first : undefined,
        coveredFor: isCover && typeof second === "string" ? second : undefined,
        coveredName:
          isCover && typeof value[2] === "string" ? (value[2] as string) : undefined,
        amountUsdc: isCover
          ? typeof value[3] === "bigint"
            ? Number(value[3]) / 10_000_000
            : undefined
          : kind === "create"
            ? // create: (organizer, beneficiary, target, deadline)
              typeof value[2] === "bigint"
              ? Number(value[2]) / 10_000_000
              : undefined
            : // Only kinds whose second value is truly an amount.
              // withdraw_request carries a timestamp there; rendering
              // it as USDC put a false amount on receipts.
              ["contribute", "match", "claim", "refund", "match_refund", "withdraw", "excess_refund", "cctp_contribute"].includes(kind) &&
              typeof second === "bigint"
              ? Number(second) / 10_000_000
              : undefined,
        txHash: ev.txHash,
        at: ev.ledgerClosedAt,
      };
      const key = `${ev.ledger}:${event.txHash}:${event.kind}:${event.address ?? ""}:${event.amountUsdc ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(event);
    }
  }
  return out;
}

/** Field names follow the deployed contract Pool struct. */
function mapPool(
  id: string,
  raw: Record<string, unknown>,
  known: KnownContract = KNOWN_CONTRACTS[0],
): Pool {
  const num = (v: unknown) =>
    typeof v === "bigint" ? Number(v) / 10_000_000 : Number(v ?? 0);
  const contributed = num(raw.total_contributed);
  const matchAmount = num(raw.match_amount);
  const matchThreshold = num(raw.match_threshold);
  const matchUnlocked = raw.match_unlocked === true;
  const raised = contributed + (matchUnlocked ? matchAmount : 0);
  const target = num(raw.target);
  const deadline = Number(raw.deadline ?? 0);
  const claimed = raw.claimed === true;
  const cancelled = raw.cancelled === true;
  const status: PoolStatus = claimed
    ? "paid"
    : cancelled
      ? "cancelled"
    : raised >= target && target > 0
      ? "funded"
      : deadline > 0 && deadline < Math.floor(Date.now() / 1000)
        ? "expired"
        : "open";
  const matcher = typeof raw.matcher === "string" ? raw.matcher : undefined;
  return {
    id,
    contractId: known.id,
    contractTag: known.tag,
    contractLabel: known.label,
    legacy: known.legacy,
    supportsCover: known.supportsCover,
    supportsCancelExit: known.supportsCancelExit,
    supportsRotate: known.supportsRotate,
    supportsExcessRefund: known.supportsExcessRefund,
    supportsCctp: known.supportsCctp,
    title: String(raw.name ?? "Untitled bill"),
    organizer: String(raw.organizer ?? ""),
    beneficiary: String(raw.beneficiary ?? ""),
    tokenId: String(raw.token ?? TOKEN_ID),
    targetUsdc: target,
    contributedUsdc: contributed,
    raisedUsdc: raised,
    deadline,
    status,
    claimed,
    cancelled,
    excessRefundedUsdc: num(raw.excess_refunded_total),
    createdAt: Number(raw.created_at ?? 0) || undefined,
    contributorAddresses: Array.isArray(raw.contributors)
      ? raw.contributors.filter((a): a is string => typeof a === "string")
      : [],
    contributions: [],
    events: [],
    matching:
      matcher && (matchAmount > 0 || matchUnlocked || raw.match_refunded === true)
        ? {
            amountUsdc: matchAmount,
            thresholdUsdc: matchThreshold,
            unlocked: matchUnlocked,
            refunded: raw.match_refunded === true,
            matcher,
            matcherLabel: shortAddress(matcher),
            deadline: Number(raw.match_deadline ?? 0),
          }
        : undefined,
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

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-GB", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function generateClaimCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8).join("")}`;
}

/** Whole USDC (as typed) to 7-decimal base units, exact via string math.
 *  Rejects exponent notation, signs, and precision beyond 7 decimals by
 *  returning 0n, which every caller treats as an invalid amount. */
export function toBaseUnits(amount: string): bigint {
  const t = amount.trim();
  if (!/^\d+(\.\d{1,7})?$/.test(t) && !/^\.\d{1,7}$/.test(t)) return 0n;
  const [whole, frac = ""] = t.split(".");
  const padded = (frac + "0000000").slice(0, 7);
  return BigInt(whole || "0") * DECIMALS + BigInt(padded || "0");
}

export function isValidAmount(amount: string): boolean {
  return toBaseUnits(amount) > 0n;
}

/** Canonical claim code: uppercase, dashes every 4 of 12 characters.
 *  Accepts codes typed with or without dashes or spaces. */
export function normalizeClaimCode(code: string): string {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length === 12)
    return `${clean.slice(0, 4)}-${clean.slice(4, 8)}-${clean.slice(8)}`;
  return code.trim().toUpperCase();
}

export function shareText(pool: Pool, url: string): string {
  const left = Math.max(0, pool.targetUsdc - pool.raisedUsdc);
  return [
    `Cuota bill: ${pool.title}`,
    `${fmtUsdc(pool.raisedUsdc)} of ${fmtUsdc(pool.targetUsdc)} USDC collected, ${fmtUsdc(left)} to go.`,
    `Anyone with this link can pay their share. The organiser cannot touch the money, and if the target is missed contributors refund via the keeper (an unlocked match needs organiser cancel to release the match refund).`,
    url,
  ].join("\n");
}

/** Share text for a finished bill's receipt, never a pay-your-share ask. */
export function receiptShareText(pool: Pool, url: string): string {
  const phase = poolPhase(pool);
  const outcome =
    phase === "claimed"
      ? `Target reached and claimed by the beneficiary.`
      : phase === "claimable"
        ? `Deadline passed with the target reached. The beneficiary claim is open.`
        : phase === "cancelled"
          ? `This bill was cancelled, so contributions refund to their senders.`
          : `Target missed, so every contribution refunds to its sender.`;
  return [
    `Cuota receipt: ${pool.title}`,
    `${fmtUsdc(pool.raisedUsdc)} of ${fmtUsdc(pool.targetUsdc)} USDC collected. ${outcome}`,
    `Every share is on the record and checkable on Stellar testnet.`,
    url,
  ].join("\n");
}

export function coverShareText(
  pool: Pool,
  url: string,
  name: string,
  amount: string,
): string {
  return [
    `Can you cover my share of this Cuota bill: ${pool.title}?`,
    `My share is ${amount} USDC. Paying through this link credits my line on the bill.`,
    `If the target is missed or the bill is cancelled, the refund goes back to you, the payer, not to me.`,
    url,
  ].join("\n");
}

/** CCTP hook data: Circle frame (forwardRecipient = adapter) plus the
 *  Cuota payload (version, pool, contributor, fallback). The payer signs
 *  this on the source chain, so nobody can redirect the credit later. */
export function buildCctpHookHex(
  poolId: string,
  contributor: string,
  fallback: string,
): string {
  const frame = new Uint8Array(88);
  new DataView(frame.buffer).setUint32(28, 56, false);
  frame.set(new TextEncoder().encode(CCTP_ADAPTER_ID), 32);
  const payload = new Uint8Array(121);
  payload[0] = 1;
  new DataView(payload.buffer).setBigUint64(1, BigInt(poolId), false);
  payload.set(new TextEncoder().encode(contributor), 9);
  payload.set(new TextEncoder().encode(fallback), 65);
  return [...frame, ...payload]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}


/** Overfund above target. The beneficiary claims exactly the target;
 *  this excess returns pro-rata to everyone who funded the pool. */
export function excessUsdc(pool: Pool): number {
  return Math.max(0, pool.raisedUsdc - pool.targetUsdc);
}

/** Expected excess back for one funding amount at the current total.
 *  Display estimate: the contract floors each share and the last
 *  source triggered sweeps the rounding remainder. */
export function expectedExcessShare(pool: Pool, fundedUsdc: number): number {
  const excess = excessUsdc(pool);
  if (excess <= 0 || pool.raisedUsdc <= 0 || fundedUsdc <= 0) return 0;
  return (excess * fundedUsdc) / pool.raisedUsdc;
}

export interface ExcessSource {
  address: string;
  fundedUsdc: number;
  /** Amount to display: the exact still-payable share from contract
   *  storage when that read is present and the source has not claimed
   *  yet, otherwise the local pro-rata estimate. The estimate also
   *  covers claimed rows, whose storage share reads 0 because nothing
   *  is still payable, not because nothing was returned. */
  expectedUsdc: number;
  /** Done state from contract storage when present; undefined means
   *  the caller falls back to excess_refund event inference. */
  claimed?: boolean;
  /** True when expectedUsdc is the storage share, not the estimate. */
  shareFromStorage: boolean;
}

/** Funding sources for excess refunds: contributors aggregated by
 *  payer address (cover money follows the payer), plus an unlocked
 *  matcher combined into their line if they also contributed.
 *  Storage share and claimed state attached by fetchPool win over
 *  the local estimate and event inference when present. */
export function excessSources(pool: Pool): ExcessSource[] {
  const byAddress = new Map<string, number>();
  for (const c of pool.contributions) {
    byAddress.set(c.address, (byAddress.get(c.address) ?? 0) + c.amount);
  }
  if (pool.matching?.unlocked) {
    byAddress.set(
      pool.matching.matcher,
      (byAddress.get(pool.matching.matcher) ?? 0) + pool.matching.amountUsdc,
    );
  }
  return [...byAddress.entries()]
    .filter(([, funded]) => funded > 0)
    .map(([address, fundedUsdc]) => {
      const claimed = pool.excessClaimed?.[address];
      const storageShare = pool.excessShareUsdc?.[address];
      // Pair the two views: only trust the storage share when the
      // claimed read also landed and says not claimed. A lone share
      // of 0 could mean already claimed with the claimed read lost.
      const shareFromStorage = claimed === false && storageShare !== undefined;
      return {
        address,
        fundedUsdc,
        expectedUsdc: shareFromStorage
          ? (storageShare as number)
          : expectedExcessShare(pool, fundedUsdc),
        claimed,
        shareFromStorage,
      };
    });
}

export function excessRefundedAddresses(events: PoolEvent[]): Set<string> {
  return new Set(
    events
      .filter((e) => e.kind === "excess_refund" && e.address)
      .map((e) => e.address as string),
  );
}

/* ---------- demo bill (sample data, always labelled) ---------- */

export const DEMO_POOL: Pool = {
  id: "demo",
  contractId: CONTRACT_ID,
  contractTag: KNOWN_CONTRACTS[0].tag,
  contractLabel: KNOWN_CONTRACTS[0].label,
  legacy: false,
  supportsCover: true,
  supportsCancelExit: true,
  supportsRotate: true,
  supportsExcessRefund: true,
  supportsCctp: true,
  title: "Mama's hospital bill, Ward 4",
  organizer: "GDEMOORGANISER7X4K2M9QWERTYUIOPASDFGHJKLZXCVBNM1234567",
  beneficiary: "GBDEMO7X4K2M9QWERTYUIOPASDFGHJKLZXCVBNM1234567890ABCDE",
  beneficiaryLabel: "St. Nicholas Hospital account",
  tokenId: TOKEN_ID,
  targetUsdc: 600,
  contributedUsdc: 265,
  raisedUsdc: 415,
  deadline: Math.floor(Date.now() / 1000) + 3 * 24 * 3600 + 7 * 3600,
  status: "open",
  claimed: false,
  isDemo: true,
  events: [],
  matching: {
    amountUsdc: 150,
    thresholdUsdc: 250,
    unlocked: true,
    refunded: false,
    matcher: "GDEMOMATCHER7X4K2M9QWERTYUIOPASDFGHJKLZXCVBNM123456789",
    matcherLabel: "Uncle Bayo",
    deadline: Math.floor(Date.now() / 1000) + 2 * 24 * 3600,
  },
  contributions: [
    { label: "Adaeze", address: "GADA", amount: 80, at: "Mon 9:12" },
    { label: "Tunde", address: "GTUN", amount: 60, at: "Mon 11:40" },
    { label: "Funmi", address: "GFUN", amount: 45, at: "Tue 8:03" },
    { label: "Chidi", address: "GCHI", amount: 35, at: "Tue 19:26" },
    { label: "Mrs Okafor", address: "GOKA", amount: 25, at: "Wed 7:15" },
    { label: "Seun's share, covered by GTUN…", address: "GTUN", amount: 20, at: "Wed 21:02", coveredFor: "GSEU", coveredName: "Seun" },
  ],
};

export const DEMO_PAID_POOL: Pool = {
  ...DEMO_POOL,
  contributions: [...DEMO_POOL.contributions, { label: "Adaeze", address: "GADA", amount: 185, at: "Thu 10:15" }],
  contributedUsdc: 450,
  raisedUsdc: 600,
  status: "paid",
  claimed: true,
};

/** Organiser claim-code memory: this browser only, keyed by contract
 *  and pool id (ids repeat across contract generations). */
export function saveClaimCode(poolId: string, code: string, contractId?: string) {
  try {
    window.localStorage.setItem(
      `cuota-claim-code-${contractById(contractId).tag}-${poolId}`,
      code,
    );
  } catch {}
}
export function loadClaimCode(poolId: string, contractId?: string): string | null {
  try {
    return (
      window.localStorage.getItem(
        `cuota-claim-code-${contractById(contractId).tag}-${poolId}`,
      ) ?? window.localStorage.getItem(`cuota-claim-code-${poolId}`)
    );
  } catch { return null; }
}

export interface MyBill {
  pool: Pool;
  roles: string[];
  /** This wallet's own contribution, read from contract storage. */
  myContributionUsdc?: number;
  /** This wallet's transaction receipts on the bill (creation,
   *  contributions, cover, match, claim, refunds) from contract
   *  events. Empty when events aged out of RPC retention; the card
   *  then falls back to storage amounts, labelled as such. */
  receipts: PoolEvent[];
  receiptsAgedOut: boolean;
}

/** Bills a wallet touches, read from contract storage: pool_count plus
 *  get_pool per id, roles from the pool's own organiser, beneficiary,
 *  matcher and contributor list.
 *
 *  This deliberately does not scan contract events. Soroban RPC retains
 *  only about 7 days of events, so an event scan makes older bills
 *  silently vanish from this page (and the old 200,000-ledger scan is
 *  what made My bills fail to connect at all). Storage reads have no
 *  such cliff and need one simulation per pool instead of paging
 *  through the whole retention window. Newest first; the scan covers
 *  the newest MAX_MY_BILLS_SCAN pools, far beyond demo scale. */
const MAX_MY_BILLS_SCAN = 200;

export async function fetchMyBills(address: string): Promise<MyBill[]> {
  const S = await sdk();
  const perContract = await Promise.all(
    KNOWN_CONTRACTS.map(async (known) => {
      const rawCount = await callView("pool_count", [], known.id).catch(
        () => null,
      );
      const count =
        typeof rawCount === "bigint" ? Number(rawCount) : Number(rawCount ?? 0);
      if (!Number.isFinite(count) || count <= 0) return [] as MyBill[];
      const newest = count - 1;
      const oldest = Math.max(0, count - MAX_MY_BILLS_SCAN);
      const ids: number[] = [];
      for (let id = newest; id >= oldest; id--) ids.push(id);
      const out: MyBill[] = [];
      const BATCH = 20;
      for (let i = 0; i < ids.length; i += BATCH) {
        const batch = ids.slice(i, i + BATCH);
        const pools = await Promise.all(
          batch.map(async (id) => {
            const raw = await callView(
              "get_pool",
              [S.nativeToScVal(id, { type: "u64" })],
              known.id,
            ).catch(() => null);
            return raw && typeof raw === "object"
              ? mapPool(String(id), raw as Record<string, unknown>, known)
              : null;
          }),
        );
        for (const pool of pools) {
          if (!pool) continue;
          const roles: string[] = [];
          if (pool.organizer === address) roles.push("Organiser");
          if (pool.beneficiary === address) roles.push("Beneficiary");
          if (pool.matching?.matcher === address) roles.push("Matcher");
          if (pool.contributorAddresses?.includes(address))
            roles.push("Contributor");
          if (roles.length > 0) out.push({ pool, roles, receipts: [], receiptsAgedOut: false });
        }
      }
      return out;
    }),
  );
  const seen = new Set<string>();
  const bills = perContract
    .flat()
    .filter(({ pool }) => {
      const key = `${pool.contractId}:${pool.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (b.pool.createdAt ?? 0) - (a.pool.createdAt ?? 0))
    .slice(0, 30);
  // Own contribution amount per bill, from storage, so the card can
  // show exactly what this wallet put in (e.g. 312 on Friendsgiving).
  await Promise.all(
    bills.map(async (bill) => {
      const events = await fetchPoolEvents(
        Number(bill.pool.id),
        bill.pool.createdAt,
        bill.pool.contractId,
      ).catch(() => [] as PoolEvent[]);
      bill.pool.events = events;
      bill.receipts = events.filter((e) => e.address === address);
      bill.receiptsAgedOut =
        events.length === 0 &&
        bill.pool.createdAt !== undefined &&
        Date.now() / 1000 - bill.pool.createdAt > RPC_RETENTION_LEDGERS * 5.5;
      const raw = await callView(
        "get_contribution",
        [
          S.nativeToScVal(Number(bill.pool.id), { type: "u64" }),
          S.nativeToScVal(address, { type: "address" }),
        ],
        bill.pool.contractId,
      ).catch(() => null);
      if (typeof raw === "bigint" && raw > 0n) {
        bill.myContributionUsdc = Number(raw) / 10_000_000;
        // Older contracts may not list every contributor in storage;
        // a live contribution balance is proof enough for the role.
        if (!bill.roles.includes("Contributor")) bill.roles.push("Contributor");
      }
    }),
  );
  return bills;
}

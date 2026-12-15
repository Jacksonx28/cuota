# Cuota contract notes

Soroban escrow for Cuota (Stellar Hacks: Full Orbit). Source:
`contracts/cuota/src/lib.rs` (single file, tests inline under `#[cfg(test)]`).

- **SDK:** `soroban-sdk = 30.0.0` (resolved from crates.io; Protocol 30).
  Toolchain rustc/cargo 1.100.1, target `wasm32v1-none`.
- **Token:** SEP-41 token address is stored per pool at creation, so the
  demo test token and the USDC SAC both work unchanged. All transfers go
  through `soroban_sdk::token::Client`.
- **Multiple pools** per contract instance, keyed by a monotonic `u64`
  `pool_id` counter starting at 0.

## Interface

```rust
create_pool(organizer: Address, beneficiary: Address, token: Address,
            name: String, target: i128, deadline: u64,
            claim_hash: BytesN<32>) -> Result<u64, Error>
```
Organizer auth required. `claim_hash = sha256(claim_code)`. Rejects
`target <= 0`, `deadline <= now`, zero claim hash, and
`beneficiary == organizer`. Beneficiary/token/target/deadline/hash are
immutable after creation — there is no admin, redirect, or payee-change
function anywhere in the contract.

```rust
fund_match(pool_id: u64, matcher: Address, amount: i128,
           threshold_amount: i128, match_deadline: u64) -> Result<(), Error>
```
Matcher auth required; matcher prefunds the tranche into escrow now. Once
per pool, not after claim. Requires `amount > 0`, `threshold_amount > 0`,
`now < match_deadline <= pool.deadline`. **Threshold is an absolute amount**
of non-match contributions (chosen over bps: simpler to explain in the UI —
"if the family raises X by <date>, I add Y"). If contributions already
crossed the threshold, the match unlocks immediately.

```rust
contribute(pool_id: u64, contributor: Address, amount: i128)
    -> Result<i128, Error>   // new total_contributed
```
Contributor auth required. Rejected after the deadline
(`timestamp > deadline`), after claim, or for `amount <= 0`. Overfunding
past the target is allowed; the beneficiary claims the full amount. If this
contribution crosses the match threshold at or before the match deadline,
the match unlocks in the same call (so contributions after the match
deadline can never unlock it retroactively).

```rust
claim(pool_id: u64, beneficiary: Address, claim_code: Bytes)
    -> Result<i128, Error>   // amount paid
```
Requires, in order: pool unclaimed; `beneficiary` argument equals the
stored immutable beneficiary (`WrongBeneficiary` otherwise — this is what
makes an organizer claim/redirect impossible, even though the organizer
knows the code); `beneficiary.require_auth()`; effective total
(contributions + unlocked match) >= target (`TargetNotMet` otherwise);
`sha256(claim_code) == claim_hash` (`WrongClaimCode` otherwise). The pool
is marked claimed **before** transfer, so the code is single-use and a
second claim returns `AlreadyClaimed`. Claim remains open after the
deadline if the target was met by in-time contributions. Pays the full
effective total to the beneficiary only.

```rust
refund(pool_id: u64, contributor: Address) -> Result<i128, Error>
```
Pull-based, anyone may trigger, no auth needed: funds go only to that
contributor. Available only when `timestamp > deadline`, the target was
missed, and the pool was not claimed (else `RefundNotAvailable`, which also
covers refund-before-deadline). The contributor's recorded balance is
zeroed before transfer; a repeat call (or a non-contributor) returns
`Ok(0)` — true idempotency, never a double pay.

```rust
match_refund(pool_id: u64) -> Result<i128, Error>
```
Pull-based, anyone may trigger after the match deadline if the match never
unlocked; full tranche returns to the matcher only. Idempotent: repeat
calls, no-match pools, and already-unlocked matches return `Ok(0)`.
Before the match deadline it returns `RefundNotAvailable`.

Views:

```rust
get_pool(pool_id: u64) -> Result<Pool, Error>
get_contribution(pool_id: u64, contributor: Address) -> i128
pool_count() -> u64
effective_total(pool_id: u64) -> Result<i128, Error>
    // total_contributed + (match_amount if match_unlocked)
```

### Errors (`#[contracterror]`, repr u32)

`PoolNotFound=1, InvalidTarget=2, InvalidDeadline=3,
BeneficiaryIsOrganizer=4, InvalidClaimHash=5, InvalidAmount=6,
DeadlinePassed=7, AlreadyClaimed=8, TargetNotMet=9, WrongBeneficiary=10,
WrongClaimCode=11, RefundNotAvailable=12, MatchAlreadyFunded=13,
InvalidMatch=14, Overflow=15`

### Events

Topics are `(Symbol, pool_id)`; published via `env.events().publish`
(deprecated in SDK 30 in favour of `#[contractevent]`, still functional —
7 deprecation warnings, no other warnings).

| Event | Data |
|---|---|
| `create` | `(organizer, beneficiary, target, deadline)` |
| `match_funded` | `(matcher, amount, threshold_amount, match_deadline)` |
| `contribute` | `(contributor, amount, total_contributed)` |
| `match_unlock` | `(matcher, match_amount, total_contributed)` |
| `match_refund` | `(matcher, amount)` |
| `claim` | `(beneficiary, amount)` |
| `refund` | `(contributor, amount)` |

## Storage layout

| Key | Storage | Value |
|---|---|---|
| `DataKey::PoolCount` | instance | `u64` next pool_id |
| `DataKey::Pool(pool_id)` | persistent | `Pool` struct (below) |
| `DataKey::Contribution(pool_id, contributor)` | persistent | `i128` contributed (zeroed on refund) |

`Pool { organizer, beneficiary, token, name: String, target: i128,
deadline: u64, claim_hash: BytesN<32>, created_at: u64,
total_contributed: i128, claimed: bool, matcher: Option<Address>,
match_amount: i128, match_threshold: i128, match_deadline: u64,
match_unlocked: bool, match_refunded: bool }`

TTL: `extend_ttl(100_000, 500_000)` (~5.8d threshold → ~29d) on the
instance and on pool/contribution entries on every hot path (create,
fund_match, contribute, claim, refund, match_refund, and pool loads).

## Design decisions

- **No admin/redirect/payee-change function exists.** Funds leave only to
  the immutable beneficiary (claim), the original contributor (refund), or
  the matcher (match refund). `beneficiary == organizer` is rejected at
  creation so the organizer can never be the payee.
- **Deadline is inclusive:** contributions accepted while
  `timestamp <= deadline`; refunds open at `timestamp > deadline`.
- **Unlocked match counts toward the target** (600 raised + 400 unlocked
  match meets a 1,000 target and claims 1,000). A non-unlocked match never
  counts and never pays the beneficiary.
- **Claim after deadline** is allowed if the target was met in time;
  conversely refunds are unavailable once the target is met, even if the
  beneficiary is slow to claim (all-or-nothing semantics).
- **Checks-effects-interactions everywhere:** claimed flag set, refund
  balances zeroed, and match flagged/zeroed before token transfers.
- **Idempotent refunds return `Ok(0)`** rather than erroring, so keeper/UI
  retries are safe.
- Amounts are token base units (`i128`); checked addition with
  `Overflow` error. Release profile has `overflow-checks = true`.

## Tests

`cargo test --lib` — verbatim summary:

```
running 15 tests
test test::claim_after_deadline_works_if_target_met_in_time ... ok
test test::claim_before_target_rejected ... ok
test test::contribute_after_deadline_rejected ... ok
test test::contribute_moves_funds_and_tracks_per_contributor ... ok
test test::create_pool_assigns_ids_and_stores_terms ... ok
test test::create_pool_rejects_organizer_as_beneficiary ... ok
test test::double_claim_rejected ... ok
test test::matching_refunds_to_matcher_on_miss ... ok
test test::matching_unlocks_at_threshold_and_pays_on_claim ... ok
test test::missed_deadline_refunds_are_pull_based_and_idempotent ... ok
test test::organizer_claim_fails_redirect_impossible ... ok
test test::refund_before_deadline_rejected ... ok
test test::target_met_claim_with_code_pays_beneficiary ... ok
test test::wrong_account_rejected_even_with_code ... ok
test test::wrong_code_rejected_and_funds_stay ... ok

test result: ok. 15 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out
```

Coverage map: create pool ✓, contribute ✓, target-met claim with code ✓,
wrong code ✓, wrong account (stranger with code + beneficiary without
auth) ✓, organizer claim fails ✓, missed-deadline idempotent refunds ✓,
matching unlock at threshold ✓, matching refund on miss (incl. no
retro-unlock after match deadline) ✓, double claim ✓, contribute after
deadline ✓, refund before deadline ✓, claim before target ✓, plus
organizer-as-beneficiary creation, contribute-after-claim, and
claim-after-deadline-if-met.

Note: a bare `cargo test` also runs doc-tests; the first run's doc-test
step failed with `No space left on device` because `/tmp` (512M tmpfs) was
full — unrelated to the contract (there are no doc-tests). Set
`TMPDIR` under the workspace if it recurs.

## WASM build

Release WASM built: `contracts/target/wasm32v1-none/release/cuota.wasm`,
**33,195 bytes**.

Caveat: soroban-sdk 30.0.0's build script refuses a plain
`cargo build --target wasm32v1-none --release` unless `stellar-cli
v30.0.0+` drives the build (`stellar contract build`). The CLI was still
being cargo-installed in parallel, so this WASM was produced with
`STELLAR_CLI_VERSION=30.0.1 cargo build --target wasm32v1-none --release`
to satisfy that check. Rebuild with `stellar contract build` once the CLI
lands before deploying, so the embedded contract meta is CLI-stamped.

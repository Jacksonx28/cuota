//! Cuota — all-or-nothing group contribution escrow on Soroban.
//!
//! Family/friends pool a SEP-41 token (USDC SAC or a demo token) toward one
//! named bill. Funds can only ever leave the contract to:
//!   1. the pool's immutable named beneficiary (on claim), or
//!   2. the original contributor (on refund), or
//!   3. the matcher (on match refund).
//! There is deliberately NO admin, redirect, or payee-change function, and
//! the beneficiary can never be the organizer.
//!
//! Claim requires the beneficiary's `require_auth()` plus the preimage of a
//! sha256 claim-code hash fixed at creation; the code is single-use because
//! the pool is marked claimed before any transfer.
//!
//! CCTP: `credit_cctp` records a contribution already minted into this
//! contract by Circle CCTP and forwarded by the immutable adapter
//! contract fixed in the constructor. Only that adapter may call it,
//! each CCTP nonce credits once, and the pool token must be the Circle
//! USDC SAC fixed in the constructor. The adapter transfers the minted
//! USDC here in the same invocation before crediting; if the pool cannot
//! accept it, the adapter returns it to the contributor fallback instead
//! and never calls this. No person or server holds the money: it moves
//! forwarder -> adapter -> escrow inside one Stellar transaction.
//!
//! Cover-my-share: `contribute_for` lets a payer cover another person's
//! share. The PAYER is the contributor of record: refund, withdrawal and
//! vote rights follow the money, never the covered person. The covered
//! address and display name are attribution only, stored on-chain and
//! emitted in the `cover` event, so the bill can show whose share it is
//! and who actually paid.
//!
//! Overfunding: the beneficiary claims exactly the target, never more.
//! Anything raised above the target is excess and returns pro-rata to
//! everyone who funded the pool (contributors by contribution, an
//! unlocked matcher by match amount, cover payers as contributors of
//! record) via pull-based `excess_refund`, once the total is final:
//! after claim, or after the deadline with the target met. Rounding
//! dust (under one base unit per funding source) goes to whichever
//! source's excess refund is triggered last, so no dust locks.
//!
//! A matcher may prefund a conditional matching tranche via `fund_match`.
//! It unlocks only if non-match contributions reach an absolute
//! `threshold_amount` at or before the match deadline (checked inside
//! `contribute` and `fund_match`, so late contributions cannot unlock it
//! retroactively). Otherwise it is refundable to the matcher, pull-based.

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token, Address, Bytes, BytesN, Env,
    String, Symbol, Vec,
};

/// Extend storage TTL when remaining life drops below ~5.8 days of ledgers,
/// out to ~29 days. Applied on hot paths (instance + pool + contribution).
const TTL_THRESHOLD: u32 = 100_000;
const TTL_EXTEND_TO: u32 = 500_000;
/// Contributor exit delay: 48 hours unless other contributors vote to waive.
pub const WITHDRAWAL_DELAY_SECS: u64 = 48 * 3600;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    PoolNotFound = 1,
    InvalidTarget = 2,
    InvalidDeadline = 3,
    BeneficiaryIsOrganizer = 4,
    InvalidClaimHash = 5,
    InvalidAmount = 6,
    DeadlinePassed = 7,
    AlreadyClaimed = 8,
    TargetNotMet = 9,
    WrongBeneficiary = 10,
    WrongClaimCode = 11,
    RefundNotAvailable = 12,
    MatchAlreadyFunded = 13,
    InvalidMatch = 14,
    Overflow = 15,
    WrongOrganizer = 16,
    PoolCancelled = 17,
    CancelNotAvailable = 18,
    NoWithdrawalRequest = 19,
    WithdrawalNotEligible = 20,
    ExitVoidTargetMet = 21,
    InvalidVoter = 22,
    InvalidCover = 23,
    WrongAdapter = 24,
    CctpNonceUsed = 25,
    WrongToken = 26,
    ExcessNotAvailable = 27,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pool {
    /// Creator of the pool. Can never receive pool funds.
    pub organizer: Address,
    /// Immutable named beneficiary. The only possible claim recipient.
    pub beneficiary: Address,
    /// SEP-41 token for this pool (USDC SAC, demo token, ...).
    pub token: Address,
    /// Human-readable bill name, e.g. "Mum's hospital bill".
    pub name: String,
    /// All-or-nothing target, in token base units.
    pub target: i128,
    /// Contributions accepted while ledger timestamp <= deadline.
    pub deadline: u64,
    /// sha256(claim code), fixed at creation.
    pub claim_hash: BytesN<32>,
    pub created_at: u64,
    /// Sum of non-match contributions (refunds are tracked per contributor).
    pub total_contributed: i128,
    pub claimed: bool,
    pub cancelled: bool,
    // --- conditional matching tranche (all zero/None until fund_match) ---
    pub matcher: Option<Address>,
    pub match_amount: i128,
    /// Absolute non-match contribution total required to unlock the match.
    pub match_threshold: i128,
    pub match_deadline: u64,
    pub match_unlocked: bool,
    pub match_refunded: bool,
    /// Excess already returned via `excess_refund` (base units).
    pub excess_refunded_total: i128,
    /// Funding sources that have claimed their excess share; the last
    /// one sweeps the rounding remainder.
    pub excess_claims: u32,
    /// Distinct contributors, for withdrawal vote denominators.
    pub contributors: Vec<Address>,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    PoolCount,
    Pool(u64),
    Contribution(u64, Address),
    WithdrawalRequest(u64, Address),
    WithdrawalVote(u64, Address, Address),
    Cover(u64, Address, Address),
    ExcessClaimed(u64, Address),
    CctpAdapter,
    UsdcSac,
    CctpNonce(BytesN<32>),
}

/// Cover-my-share attribution for one (payer, covered-for) pair.
/// Money rights stay with the payer's Contribution record; this record
/// only says whose share the payer covered, and how much of it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Cover {
    pub covered_name: String,
    pub amount: i128,
}

#[contract]
pub struct Cuota;

#[contractimpl]
impl Cuota {
    /// Immutable wiring: the only adapter allowed to credit CCTP mints,
    /// and the Circle USDC SAC those mints arrive in. Set once at deploy;
    /// there is no setter, so nobody can repoint crediting later.
    pub fn __constructor(env: Env, cctp_adapter: Address, usdc_sac: Address) {
        env.storage().instance().set(&DataKey::CctpAdapter, &cctp_adapter);
        env.storage().instance().set(&DataKey::UsdcSac, &usdc_sac);
        extend_instance_ttl(&env);
    }

    pub fn cctp_adapter(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::CctpAdapter)
    }

    /// Create a pool. Returns its pool_id (monotonic u64 counter from 0).
    ///
    /// `claim_hash` is sha256 of the claim code the beneficiary will present.
    /// The beneficiary is immutable and must differ from the organizer.
    pub fn create_pool(
        env: Env,
        organizer: Address,
        beneficiary: Address,
        token: Address,
        name: String,
        target: i128,
        deadline: u64,
        claim_hash: BytesN<32>,
    ) -> Result<u64, Error> {
        organizer.require_auth();
        if target <= 0 {
            return Err(Error::InvalidTarget);
        }
        if deadline <= env.ledger().timestamp() {
            return Err(Error::InvalidDeadline);
        }
        if beneficiary == organizer {
            return Err(Error::BeneficiaryIsOrganizer);
        }
        if claim_hash == BytesN::from_array(&env, &[0u8; 32]) {
            return Err(Error::InvalidClaimHash);
        }

        let pool_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PoolCount)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&DataKey::PoolCount, &(pool_id + 1));
        extend_instance_ttl(&env);

        let pool = Pool {
            organizer: organizer.clone(),
            beneficiary: beneficiary.clone(),
            token,
            name,
            target,
            deadline,
            claim_hash,
            created_at: env.ledger().timestamp(),
            total_contributed: 0,
            claimed: false,
            cancelled: false,
            matcher: None,
            match_amount: 0,
            match_threshold: 0,
            match_deadline: 0,
            match_unlocked: false,
            match_refunded: false,
            excess_refunded_total: 0,
            excess_claims: 0,
            contributors: Vec::new(&env),
        };
        save_pool(&env, pool_id, &pool);

        env.events().publish(
            (Symbol::new(&env, "create"), pool_id),
            (organizer, beneficiary, target, deadline),
        );
        Ok(pool_id)
    }

    /// Prefund a conditional matching tranche for a pool (once per pool).
    ///
    /// The matcher transfers `amount` into escrow now. It unlocks — counting
    /// toward the target and paying out to the beneficiary on claim — only
    /// if non-match contributions reach `threshold_amount` at or before
    /// `match_deadline`. Otherwise anyone may trigger `match_refund` after
    /// the match deadline and the full amount returns to the matcher.
    pub fn fund_match(
        env: Env,
        pool_id: u64,
        matcher: Address,
        amount: i128,
        threshold_amount: i128,
        match_deadline: u64,
    ) -> Result<(), Error> {
        matcher.require_auth();
        let mut pool = load_pool(&env, pool_id)?;
        if pool.cancelled {
            return Err(Error::PoolCancelled);
        }
        if pool.claimed {
            return Err(Error::AlreadyClaimed);
        }
        if pool.matcher.is_some() {
            return Err(Error::MatchAlreadyFunded);
        }
        let now = env.ledger().timestamp();
        if amount <= 0
            || threshold_amount <= 0
            || match_deadline <= now
            || match_deadline > pool.deadline
        {
            return Err(Error::InvalidMatch);
        }

        // Record before transfer (checks-effects-interactions).
        pool.matcher = Some(matcher.clone());
        pool.match_amount = amount;
        pool.match_threshold = threshold_amount;
        pool.match_deadline = match_deadline;
        // Contributions may already have crossed the threshold.
        let unlocked_now = maybe_unlock_match(&env, pool_id, &mut pool);
        save_pool(&env, pool_id, &pool);

        token::Client::new(&env, &pool.token).transfer(
            &matcher,
            &env.current_contract_address(),
            &amount,
        );

        env.events().publish(
            (Symbol::new(&env, "match_funded"), pool_id),
            (matcher, amount, threshold_amount, match_deadline),
        );
        if unlocked_now {
            publish_match_unlock(&env, pool_id, &pool);
        }
        Ok(())
    }

    /// Contribute to a pool. Rejected after the deadline or after claim.
    /// Overfunding past the target is allowed; the excess above target
    /// returns pro-rata via `excess_refund`, it does not go to the
    /// beneficiary.
    pub fn contribute(
        env: Env,
        pool_id: u64,
        contributor: Address,
        amount: i128,
    ) -> Result<i128, Error> {
        contributor.require_auth();
        contribute_inner(&env, pool_id, &contributor, amount, None)
    }

    /// Cover another person's share: the payer pays, the bill credits the
    /// covered person's line, and every money right (refund, withdrawal,
    /// exit vote) stays with the payer, because the contribution is
    /// recorded under the payer exactly like a plain contribution. The
    /// covered person gains no claim on the money and cannot pocket a
    /// refund. Attribution (covered address + display name) is stored
    /// on-chain and emitted in the `cover` event. Covered money counts
    /// toward the target and the match threshold like any contribution.
    pub fn contribute_for(
        env: Env,
        pool_id: u64,
        payer: Address,
        covered_for: Address,
        covered_name: String,
        amount: i128,
    ) -> Result<i128, Error> {
        payer.require_auth();
        if covered_for == payer || covered_name.len() == 0 || covered_name.len() > 40 {
            return Err(Error::InvalidCover);
        }
        contribute_inner(
            &env,
            pool_id,
            &payer,
            amount,
            Some((covered_for, covered_name)),
        )
    }

    /// Credit a CCTP-minted contribution. Adapter-only: the adapter has
    /// already transferred `amount` of Circle USDC into this contract in
    /// the same invocation (minted by Circle's forwarder, balance-delta
    /// measured by the adapter). Records the contribution exactly like
    /// `contribute`, so refund, withdrawal, vote, and match rules follow
    /// the contributor. Each CCTP nonce credits at most once.
    pub fn credit_cctp(
        env: Env,
        pool_id: u64,
        contributor: Address,
        amount: i128,
        source_domain: u32,
        nonce: BytesN<32>,
    ) -> Result<i128, Error> {
        let adapter: Address = env
            .storage()
            .instance()
            .get(&DataKey::CctpAdapter)
            .ok_or(Error::WrongAdapter)?;
        adapter.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let pool = load_pool(&env, pool_id)?;
        let usdc_sac: Address = env
            .storage()
            .instance()
            .get(&DataKey::UsdcSac)
            .ok_or(Error::WrongToken)?;
        if pool.token != usdc_sac {
            return Err(Error::WrongToken);
        }
        if pool.cancelled {
            return Err(Error::PoolCancelled);
        }
        if pool.claimed {
            return Err(Error::AlreadyClaimed);
        }
        if env.ledger().timestamp() > pool.deadline {
            return Err(Error::DeadlinePassed);
        }
        let nonce_key = DataKey::CctpNonce(nonce.clone());
        if env.storage().persistent().get::<_, bool>(&nonce_key).unwrap_or(false) {
            return Err(Error::CctpNonceUsed);
        }
        env.storage().persistent().set(&nonce_key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&nonce_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        // Record without pulling a transfer: funds already arrived.
        let total = record_contribution(&env, pool_id, &contributor, amount)?;
        env.events().publish(
            (Symbol::new(&env, "cctp_contribute"), pool_id),
            (contributor, amount, total, source_domain, nonce),
        );
        Ok(total)
    }

    /// Claim the pool to its immutable beneficiary.
    ///
    /// Requires: caller address == beneficiary, beneficiary `require_auth()`,
    /// effective total (contributions + unlocked match) >= target, and the
    /// claim-code preimage matching the stored sha256 hash. Single-use: the
    /// pool is marked claimed before transfer, so a second claim (or any
    /// replay of the code) is rejected. Claim stays open after the deadline
    /// as long as the target was met by contributions made in time.
    /// Returns the amount paid.
    pub fn claim(
        env: Env,
        pool_id: u64,
        beneficiary: Address,
        claim_code: Bytes,
    ) -> Result<i128, Error> {
        let mut pool = load_pool(&env, pool_id)?;
        if pool.cancelled {
            return Err(Error::PoolCancelled);
        }
        if pool.claimed {
            return Err(Error::AlreadyClaimed);
        }
        if beneficiary != pool.beneficiary {
            return Err(Error::WrongBeneficiary);
        }
        beneficiary.require_auth();
        if effective_total(&pool) < pool.target {
            return Err(Error::TargetNotMet);
        }
        let presented = env.crypto().sha256(&claim_code).to_bytes();
        if presented != pool.claim_hash {
            return Err(Error::WrongClaimCode);
        }

        // Exactly the target. Any excess above it stays in escrow for
        // pro-rata `excess_refund` to the funding sources.
        let amount = pool.target;
        // Burn the claim before transferring: single-use code, no double pay.
        pool.claimed = true;
        save_pool(&env, pool_id, &pool);

        token::Client::new(&env, &pool.token).transfer(
            &env.current_contract_address(),
            &pool.beneficiary,
            &amount,
        );

        env.events().publish(
            (Symbol::new(&env, "claim"), pool_id),
            (pool.beneficiary.clone(), amount),
        );
        Ok(amount)
    }

    /// Rotate the claim code. Organiser-only recovery if the code is lost:
    /// replaces only the claim-code hash, only before claim. It cannot
    /// change the beneficiary, target, deadline, or move any funds, so the
    /// no-custody promise holds. The old code stops working immediately.
    pub fn rotate_claim_code(
        env: Env,
        pool_id: u64,
        organizer: Address,
        new_claim_hash: BytesN<32>,
    ) -> Result<(), Error> {
        let mut pool = load_pool(&env, pool_id)?;
        if organizer != pool.organizer {
            return Err(Error::WrongOrganizer);
        }
        organizer.require_auth();
        if pool.cancelled {
            return Err(Error::PoolCancelled);
        }
        if pool.claimed {
            return Err(Error::AlreadyClaimed);
        }
        if new_claim_hash == BytesN::from_array(&env, &[0u8; 32]) {
            return Err(Error::InvalidClaimHash);
        }
        pool.claim_hash = new_claim_hash;
        save_pool(&env, pool_id, &pool);
        env.events().publish(
            (Symbol::new(&env, "rotate_code"), pool_id),
            (organizer,),
        );
        Ok(())
    }

    /// Cancel a pool before its target is met. Organiser-only; the
    /// organiser receives nothing. After cancel, contributions and
    /// claim are blocked and every contributor and the matcher can be
    /// refunded pull-based via `refund` / `match_refund`, idempotently.
    /// Cannot cancel after the target is met or after claim: at that
    /// point the money belongs to the beneficiary's claim path.
    pub fn cancel_pool(env: Env, pool_id: u64, organizer: Address) -> Result<(), Error> {
        let mut pool = load_pool(&env, pool_id)?;
        if organizer != pool.organizer {
            return Err(Error::WrongOrganizer);
        }
        organizer.require_auth();
        if pool.cancelled {
            return Err(Error::PoolCancelled);
        }
        if pool.claimed {
            return Err(Error::AlreadyClaimed);
        }
        if effective_total(&pool) >= pool.target {
            return Err(Error::CancelNotAvailable);
        }
        pool.cancelled = true;
        save_pool(&env, pool_id, &pool);
        env.events().publish(
            (Symbol::new(&env, "cancel"), pool_id),
            (organizer,),
        );
        Ok(())
    }


    /// Request to exit: records the request time. The contributor may
    /// withdraw after WITHDRAWAL_DELAY_SECS, or sooner if a majority of
    /// the other contributors vote to waive the delay. Exit auto-voids
    /// if the target is met: at that point the money is the
    /// beneficiary's claim path, not an exit path. Idempotent: a repeat
    /// request keeps the original timestamp.
    pub fn request_withdrawal(env: Env, pool_id: u64, contributor: Address) -> Result<u64, Error> {
        contributor.require_auth();
        let pool = load_pool(&env, pool_id)?;
        if pool.cancelled { return Err(Error::PoolCancelled); }
        if pool.claimed { return Err(Error::AlreadyClaimed); }
        if effective_total(&pool) >= pool.target { return Err(Error::ExitVoidTargetMet); }
        let amount: i128 = env.storage().persistent()
            .get(&DataKey::Contribution(pool_id, contributor.clone())).unwrap_or(0);
        if amount <= 0 { return Err(Error::InvalidAmount); }
        let key = DataKey::WithdrawalRequest(pool_id, contributor.clone());
        if let Some(existing) = env.storage().persistent().get::<_, u64>(&key) {
            return Ok(existing);
        }
        let now = env.ledger().timestamp();
        env.storage().persistent().set(&key, &now);
        env.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events().publish((Symbol::new(&env, "withdraw_request"), pool_id), (contributor, now));
        Ok(now)
    }

    pub fn cancel_withdrawal_request(env: Env, pool_id: u64, contributor: Address) -> Result<(), Error> {
        contributor.require_auth();
        load_pool(&env, pool_id)?;
        env.storage().persistent().remove(&DataKey::WithdrawalRequest(pool_id, contributor.clone()));
        env.events().publish((Symbol::new(&env, "withdraw_cancel"), pool_id), (contributor,));
        Ok(())
    }

    /// Vote to waive another contributor's exit delay. One vote per
    /// contributor address; voter must currently hold a contribution
    /// and cannot vote on their own exit.
    pub fn approve_withdrawal(env: Env, pool_id: u64, contributor: Address, voter: Address) -> Result<u32, Error> {
        voter.require_auth();
        load_pool(&env, pool_id)?;
        if voter == contributor { return Err(Error::InvalidVoter); }
        let voter_amount: i128 = env.storage().persistent()
            .get(&DataKey::Contribution(pool_id, voter.clone())).unwrap_or(0);
        if voter_amount <= 0 { return Err(Error::InvalidVoter); }
        if env.storage().persistent()
            .get::<_, u64>(&DataKey::WithdrawalRequest(pool_id, contributor.clone())).is_none() {
            return Err(Error::NoWithdrawalRequest);
        }
        let key = DataKey::WithdrawalVote(pool_id, contributor.clone(), voter.clone());
        env.storage().persistent().set(&key, &true);
        env.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        let votes = withdrawal_vote_count(&env, pool_id, &contributor);
        env.events().publish((Symbol::new(&env, "withdraw_approve"), pool_id), (contributor, voter, votes));
        Ok(votes)
    }

    /// Withdraw the exact share once eligible: delay elapsed, or a
    /// majority of other contributors waived it. A hostile group cannot
    /// trap a contributor past the delay. Match unlock is recalculated
    /// on the current non-match total: dropping below threshold
    /// re-locks an unlocked match until it is crossed again in time.
    pub fn withdraw(env: Env, pool_id: u64, contributor: Address) -> Result<i128, Error> {
        contributor.require_auth();
        let mut pool = load_pool(&env, pool_id)?;
        if pool.cancelled { return Err(Error::PoolCancelled); }
        if pool.claimed { return Err(Error::AlreadyClaimed); }
        if effective_total(&pool) >= pool.target { return Err(Error::ExitVoidTargetMet); }
        let req_key = DataKey::WithdrawalRequest(pool_id, contributor.clone());
        let requested_at: u64 = env.storage().persistent().get(&req_key)
            .ok_or(Error::NoWithdrawalRequest)?;
        let now = env.ledger().timestamp();
        let others = pool.contributors.iter()
            .filter(|a| *a != contributor)
            .filter(|a| env.storage().persistent()
                .get::<_, i128>(&DataKey::Contribution(pool_id, a.clone())).unwrap_or(0) > 0)
            .count() as u32;
        let votes = withdrawal_vote_count(&env, pool_id, &contributor);
        let waived = others > 0 && votes * 2 > others;
        if now < requested_at + WITHDRAWAL_DELAY_SECS && !waived {
            return Err(Error::WithdrawalNotEligible);
        }
        let key = DataKey::Contribution(pool_id, contributor.clone());
        let amount: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if amount <= 0 { return Ok(0); }
        env.storage().persistent().set(&key, &0i128);
        env.storage().persistent().remove(&req_key);
        pool.total_contributed -= amount;
        if pool.match_unlocked && pool.total_contributed < pool.match_threshold {
            pool.match_unlocked = false;
        }
        save_pool(&env, pool_id, &pool);
        token::Client::new(&env, &pool.token).transfer(
            &env.current_contract_address(), &contributor, &amount);
        env.events().publish((Symbol::new(&env, "withdraw"), pool_id), (contributor, amount));
        Ok(amount)
    }

    /// Refund one contributor after a missed target. Pull-based and
    /// idempotent: anyone may trigger it, funds go only to that contributor,
    /// their recorded contribution is zeroed before transfer, and a repeat
    /// call pays 0. Rejected before the deadline, after a claim, or when the
    /// target was met. Returns the amount paid (0 if nothing to refund).
    pub fn refund(env: Env, pool_id: u64, contributor: Address) -> Result<i128, Error> {
        let pool = load_pool(&env, pool_id)?;
        if pool.claimed {
            return Err(Error::RefundNotAvailable);
        }
        if !pool.cancelled {
            if effective_total(&pool) >= pool.target {
                return Err(Error::RefundNotAvailable);
            }
            if env.ledger().timestamp() <= pool.deadline {
                return Err(Error::RefundNotAvailable);
            }
        }

        let key = DataKey::Contribution(pool_id, contributor.clone());
        let amount: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        if amount == 0 {
            return Ok(0);
        }
        // Zero before transfer: a second call can never double-pay.
        env.storage().persistent().set(&key, &0i128);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        extend_pool_ttl(&env, pool_id);

        token::Client::new(&env, &pool.token).transfer(
            &env.current_contract_address(),
            &contributor,
            &amount,
        );

        env.events().publish(
            (Symbol::new(&env, "refund"), pool_id),
            (contributor, amount),
        );
        Ok(amount)
    }

    /// Refund the matching tranche to the matcher if it never unlocked.
    /// Pull-based and idempotent like `refund`: anyone may trigger it after
    /// the match deadline, funds go only to the matcher, repeat calls pay 0.
    /// An unlocked match is never refundable here — it pays the beneficiary
    /// on claim. Returns the amount paid.
    pub fn match_refund(env: Env, pool_id: u64) -> Result<i128, Error> {
        let mut pool = load_pool(&env, pool_id)?;
        let matcher = match &pool.matcher {
            Some(m) => m.clone(),
            None => return Ok(0),
        };
        if pool.match_refunded || pool.match_amount == 0 {
            return Ok(0);
        }
        if !pool.cancelled {
            if pool.match_unlocked {
                return Ok(0);
            }
            if env.ledger().timestamp() <= pool.match_deadline {
                return Err(Error::RefundNotAvailable);
            }
        }

        let amount = pool.match_amount;
        // Zero/flag before transfer: idempotent, no double pay.
        pool.match_refunded = true;
        pool.match_amount = 0;
        save_pool(&env, pool_id, &pool);

        token::Client::new(&env, &pool.token).transfer(
            &env.current_contract_address(),
            &matcher,
            &amount,
        );

        env.events().publish(
            (Symbol::new(&env, "match_refund"), pool_id),
            (matcher, amount),
        );
        Ok(amount)
    }

    /// Return one funding source's pro-rata share of the overfund.
    ///
    /// Excess = effective total (contributions + unlocked match) minus
    /// target. Every source shares it in proportion to what they put
    /// in: contributors by contribution (cover payers are contributors
    /// of record, so excess follows the payer), and an unlocked matcher
    /// by match amount, combined into one share if the matcher also
    /// contributed. The beneficiary claims exactly the target, so
    /// claim + all excess refunds == effective total, always.
    ///
    /// Available once the total is final: the pool is claimed (which
    /// closes contributions), or the deadline has passed with the
    /// target met. Before that the total can still grow, so shares
    /// would move under people. Pull-based and idempotent like
    /// `refund`: anyone may trigger it, funds go only to that source,
    /// a repeat call pays 0. Shares floor; the last source triggered
    /// sweeps the remainder, so rounding dust never locks.
    /// Returns the amount paid.
    pub fn excess_refund(env: Env, pool_id: u64, who: Address) -> Result<i128, Error> {
        let mut pool = load_pool(&env, pool_id)?;
        if pool.cancelled || effective_total(&pool) <= pool.target {
            return Err(Error::ExcessNotAvailable);
        }
        if !pool.claimed && env.ledger().timestamp() <= pool.deadline {
            return Err(Error::ExcessNotAvailable);
        }
        let funded = funded_by(&env, pool_id, &pool, &who);
        if funded <= 0 {
            return Ok(0);
        }
        let key = DataKey::ExcessClaimed(pool_id, who.clone());
        if env.storage().persistent().get::<_, bool>(&key).unwrap_or(false) {
            return Ok(0);
        }
        let excess = effective_total(&pool) - pool.target;
        let sources = excess_source_count(&env, pool_id, &pool);
        let amount = if pool.excess_claims + 1 >= sources {
            // Last source sweeps the rounding remainder.
            excess - pool.excess_refunded_total
        } else {
            excess
                .checked_mul(funded)
                .ok_or(Error::Overflow)?
                / effective_total(&pool)
        };
        // Flag and account before transfer: no double pay.
        env.storage().persistent().set(&key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        pool.excess_claims += 1;
        pool.excess_refunded_total += amount;
        save_pool(&env, pool_id, &pool);
        if amount > 0 {
            token::Client::new(&env, &pool.token).transfer(
                &env.current_contract_address(),
                &who,
                &amount,
            );
        }
        env.events().publish(
            (Symbol::new(&env, "excess_refund"), pool_id),
            (who, amount),
        );
        Ok(amount)
    }

    // --- views ---

    pub fn get_pool(env: Env, pool_id: u64) -> Result<Pool, Error> {
        load_pool(&env, pool_id)
    }

    pub fn get_contribution(env: Env, pool_id: u64, contributor: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::Contribution(pool_id, contributor))
            .unwrap_or(0)
    }

    /// Cover attribution for a (payer, covered-for) pair, if any.
    pub fn get_cover(
        env: Env,
        pool_id: u64,
        payer: Address,
        covered_for: Address,
    ) -> Option<Cover> {
        env.storage()
            .persistent()
            .get(&DataKey::Cover(pool_id, payer, covered_for))
    }

    pub fn get_withdrawal_request(env: Env, pool_id: u64, contributor: Address) -> u64 {
        env.storage().persistent()
            .get(&DataKey::WithdrawalRequest(pool_id, contributor)).unwrap_or(0)
    }

    pub fn withdrawal_votes(env: Env, pool_id: u64, contributor: Address) -> u32 {
        withdrawal_vote_count(&env, pool_id, &contributor)
    }

    pub fn pool_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::PoolCount)
            .unwrap_or(0)
    }

    /// Contributions plus the match tranche if (and only if) it unlocked.
    pub fn effective_total(env: Env, pool_id: u64) -> Result<i128, Error> {
        let pool = load_pool(&env, pool_id)?;
        Ok(effective_total(&pool))
    }

    /// Overfund above target right now (0 when not overfunded). Final
    /// once claimed or past the deadline; before that it can still grow.
    pub fn excess_total(env: Env, pool_id: u64) -> Result<i128, Error> {
        let pool = load_pool(&env, pool_id)?;
        Ok((effective_total(&pool) - pool.target).max(0))
    }

    /// One source's expected excess share at the current total: floor
    /// of excess * funded / effective total. The last source triggered
    /// may receive a few base units more (the rounding remainder).
    /// Zero once that source has claimed.
    pub fn get_excess_share(env: Env, pool_id: u64, who: Address) -> i128 {
        let pool = match load_pool(&env, pool_id) { Ok(p) => p, Err(_) => return 0 };
        let total = effective_total(&pool);
        if pool.cancelled || total <= pool.target {
            return 0;
        }
        if env.storage().persistent()
            .get::<_, bool>(&DataKey::ExcessClaimed(pool_id, who.clone()))
            .unwrap_or(false)
        {
            return 0;
        }
        let funded = funded_by(&env, pool_id, &pool, &who);
        if funded <= 0 {
            return 0;
        }
        (total - pool.target) * funded / total
    }

    pub fn excess_claimed(env: Env, pool_id: u64, who: Address) -> bool {
        env.storage().persistent()
            .get(&DataKey::ExcessClaimed(pool_id, who)).unwrap_or(false)
    }
}

fn contribute_inner(
    env: &Env,
    pool_id: u64,
    contributor: &Address,
    amount: i128,
    cover: Option<(Address, String)>,
) -> Result<i128, Error> {
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    let mut pool = load_pool(env, pool_id)?;
    if pool.cancelled {
        return Err(Error::PoolCancelled);
    }
    if pool.claimed {
        return Err(Error::AlreadyClaimed);
    }
    if env.ledger().timestamp() > pool.deadline {
        return Err(Error::DeadlinePassed);
    }

    let key = DataKey::Contribution(pool_id, contributor.clone());
    let previous: i128 = env.storage().persistent().get(&key).unwrap_or(0);
    let new_contribution = previous.checked_add(amount).ok_or(Error::Overflow)?;
    pool.total_contributed = pool
        .total_contributed
        .checked_add(amount)
        .ok_or(Error::Overflow)?;
    if previous == 0 && !pool.contributors.contains(contributor) {
        pool.contributors.push_back(contributor.clone());
    }

    // Effects before interaction.
    env.storage().persistent().set(&key, &new_contribution);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    if let Some((covered_for, covered_name)) = &cover {
        let cover_key = DataKey::Cover(pool_id, contributor.clone(), covered_for.clone());
        let prior: Option<Cover> = env.storage().persistent().get(&cover_key);
        let prior_amount = prior.map(|c| c.amount).unwrap_or(0);
        env.storage().persistent().set(
            &cover_key,
            &Cover {
                covered_name: covered_name.clone(),
                amount: prior_amount.checked_add(amount).ok_or(Error::Overflow)?,
            },
        );
        env.storage()
            .persistent()
            .extend_ttl(&cover_key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
    let unlocked_now = maybe_unlock_match(env, pool_id, &mut pool);
    save_pool(env, pool_id, &pool);

    token::Client::new(env, &pool.token).transfer(
        contributor,
        &env.current_contract_address(),
        &amount,
    );

    match cover {
        Some((covered_for, covered_name)) => {
            env.events().publish(
                (Symbol::new(env, "cover"), pool_id),
                (
                    contributor.clone(),
                    covered_for,
                    covered_name,
                    amount,
                    pool.total_contributed,
                ),
            );
        }
        None => {
            env.events().publish(
                (Symbol::new(env, "contribute"), pool_id),
                (contributor.clone(), amount, pool.total_contributed),
            );
        }
    }
    if unlocked_now {
        publish_match_unlock(env, pool_id, &pool);
    }
    Ok(pool.total_contributed)
}

/// Record a contribution whose funds are already in the contract
/// (CCTP credit path). Same accounting and match-unlock as contribute.
fn record_contribution(
    env: &Env,
    pool_id: u64,
    contributor: &Address,
    amount: i128,
) -> Result<i128, Error> {
    let mut pool = load_pool(env, pool_id)?;
    let key = DataKey::Contribution(pool_id, contributor.clone());
    let previous: i128 = env.storage().persistent().get(&key).unwrap_or(0);
    let new_contribution = previous.checked_add(amount).ok_or(Error::Overflow)?;
    pool.total_contributed = pool
        .total_contributed
        .checked_add(amount)
        .ok_or(Error::Overflow)?;
    if previous == 0 && !pool.contributors.contains(contributor) {
        pool.contributors.push_back(contributor.clone());
    }
    env.storage().persistent().set(&key, &new_contribution);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    let unlocked_now = maybe_unlock_match(env, pool_id, &mut pool);
    save_pool(env, pool_id, &pool);
    if unlocked_now {
        publish_match_unlock(env, pool_id, &pool);
    }
    Ok(pool.total_contributed)
}

/// What one address put into the pool: its contribution (cover money
/// included, payer is contributor of record) plus the match amount if
/// it is the matcher and the match unlocked.
fn funded_by(env: &Env, pool_id: u64, pool: &Pool, who: &Address) -> i128 {
    let contribution: i128 = env.storage().persistent()
        .get(&DataKey::Contribution(pool_id, who.clone())).unwrap_or(0);
    let match_part = if pool.match_unlocked
        && pool.matcher.as_ref() == Some(who)
    {
        pool.match_amount
    } else {
        0
    };
    contribution + match_part
}

/// Distinct funding sources with money in: contributors holding a
/// contribution, plus the unlocked matcher if not already counted.
fn excess_source_count(env: &Env, pool_id: u64, pool: &Pool) -> u32 {
    let mut count = pool.contributors.iter()
        .filter(|a| env.storage().persistent()
            .get::<_, i128>(&DataKey::Contribution(pool_id, a.clone())).unwrap_or(0) > 0)
        .count() as u32;
    if pool.match_unlocked && pool.match_amount > 0 {
        if let Some(matcher) = &pool.matcher {
            let matcher_contribution: i128 = env.storage().persistent()
                .get(&DataKey::Contribution(pool_id, matcher.clone())).unwrap_or(0);
            if matcher_contribution <= 0 {
                count += 1;
            }
        }
    }
    count
}

fn withdrawal_vote_count(env: &Env, pool_id: u64, contributor: &Address) -> u32 {
    let pool = match load_pool(env, pool_id) { Ok(p) => p, Err(_) => return 0 };
    pool.contributors.iter()
        .filter(|voter| voter != contributor)
        .filter(|voter| env.storage().persistent()
            .get::<_, bool>(&DataKey::WithdrawalVote(pool_id, contributor.clone(), voter.clone()))
            .unwrap_or(false))
        .count() as u32
}

fn effective_total(pool: &Pool) -> i128 {
    if pool.match_unlocked {
        pool.total_contributed + pool.match_amount
    } else {
        pool.total_contributed
    }
}

/// Unlock the match if the threshold has been crossed in time.
/// Returns true only on the transition, so the event fires exactly once.
fn maybe_unlock_match(env: &Env, _pool_id: u64, pool: &mut Pool) -> bool {
    if pool.matcher.is_some()
        && !pool.match_unlocked
        && !pool.match_refunded
        && env.ledger().timestamp() <= pool.match_deadline
        && pool.total_contributed >= pool.match_threshold
    {
        pool.match_unlocked = true;
        return true;
    }
    false
}

fn publish_match_unlock(env: &Env, pool_id: u64, pool: &Pool) {
    if let Some(matcher) = &pool.matcher {
        env.events().publish(
            (Symbol::new(env, "match_unlock"), pool_id),
            (matcher.clone(), pool.match_amount, pool.total_contributed),
        );
    }
}

fn load_pool(env: &Env, pool_id: u64) -> Result<Pool, Error> {
    let key = DataKey::Pool(pool_id);
    let pool: Pool = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(Error::PoolNotFound)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    extend_instance_ttl(env);
    Ok(pool)
}

fn save_pool(env: &Env, pool_id: u64, pool: &Pool) {
    let key = DataKey::Pool(pool_id);
    env.storage().persistent().set(&key, pool);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    extend_instance_ttl(env);
}

fn extend_pool_ttl(env: &Env, pool_id: u64) {
    env.storage().persistent().extend_ttl(
        &DataKey::Pool(pool_id),
        TTL_THRESHOLD,
        TTL_EXTEND_TO,
    );
    extend_instance_ttl(env);
}

fn extend_instance_ttl(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger as _};

    const NOW: u64 = 1_000;
    const DEADLINE: u64 = 2_000;
    const MATCH_DEADLINE: u64 = 1_500;
    const CODE: &[u8] = b"family-code-7421";

    struct Setup {
        env: Env,
        contract_id: Address,
        token_id: Address,
        organizer: Address,
        beneficiary: Address,
        alice: Address,
        bob: Address,
        matcher: Address,
        adapter: Address,
    }

    fn setup() -> Setup {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(NOW);

        let token_admin = Address::generate(&env);
        let token_id = env
            .register_stellar_asset_contract_v2(token_admin)
            .address();
        let adapter = Address::generate(&env);
        let contract_id = env.register(Cuota, (adapter.clone(), token_id.clone()));

        let s = Setup {
            organizer: Address::generate(&env),
            beneficiary: Address::generate(&env),
            alice: Address::generate(&env),
            bob: Address::generate(&env),
            matcher: Address::generate(&env),
            adapter,
            env,
            contract_id,
            token_id,
        };
        for who in [&s.alice, &s.bob, &s.matcher, &s.organizer] {
            mint(&s, who, 10_000);
        }
        s
    }

    fn mint(s: &Setup, to: &Address, amount: i128) {
        token::StellarAssetClient::new(&s.env, &s.token_id).mint(to, &amount);
    }

    fn balance(s: &Setup, who: &Address) -> i128 {
        token::Client::new(&s.env, &s.token_id).balance(who)
    }

    fn client(s: &Setup) -> CuotaClient<'_> {
        CuotaClient::new(&s.env, &s.contract_id)
    }

    fn claim_hash(s: &Setup) -> BytesN<32> {
        s.env
            .crypto()
            .sha256(&Bytes::from_slice(&s.env, CODE))
            .to_bytes()
    }

    fn code(s: &Setup) -> Bytes {
        Bytes::from_slice(&s.env, CODE)
    }

    fn create(s: &Setup, target: i128) -> u64 {
        client(s).create_pool(
            &s.organizer,
            &s.beneficiary,
            &s.token_id,
            &String::from_str(&s.env, "Mum's hospital bill"),
            &target,
            &DEADLINE,
            &claim_hash(s),
        )
    }

    #[test]
    fn create_pool_assigns_ids_and_stores_terms() {
        let s = setup();
        let id0 = create(&s, 1_000);
        let id1 = create(&s, 500);
        assert_eq!(id0, 0);
        assert_eq!(id1, 1);
        assert_eq!(client(&s).pool_count(), 2);

        let pool = client(&s).get_pool(&id0);
        assert_eq!(pool.organizer, s.organizer);
        assert_eq!(pool.beneficiary, s.beneficiary);
        assert_eq!(pool.token, s.token_id);
        assert_eq!(pool.target, 1_000);
        assert_eq!(pool.deadline, DEADLINE);
        assert_eq!(pool.claim_hash, claim_hash(&s));
        assert_eq!(pool.total_contributed, 0);
        assert!(!pool.claimed);
        assert_eq!(pool.matcher, None);
    }

    #[test]
    fn create_pool_rejects_organizer_as_beneficiary() {
        let s = setup();
        let res = client(&s).try_create_pool(
            &s.organizer,
            &s.organizer,
            &s.token_id,
            &String::from_str(&s.env, "Redirect attempt"),
            &1_000,
            &DEADLINE,
            &claim_hash(&s),
        );
        assert_eq!(res, Err(Ok(Error::BeneficiaryIsOrganizer)));
    }

    #[test]
    fn contribute_moves_funds_and_tracks_per_contributor() {
        let s = setup();
        let id = create(&s, 1_000);
        let total = client(&s).contribute(&id, &s.alice, &400);
        assert_eq!(total, 400);
        let total = client(&s).contribute(&id, &s.bob, &250);
        assert_eq!(total, 650);
        let total = client(&s).contribute(&id, &s.alice, &50);
        assert_eq!(total, 700);

        assert_eq!(client(&s).get_contribution(&id, &s.alice), 450);
        assert_eq!(client(&s).get_contribution(&id, &s.bob), 250);
        assert_eq!(balance(&s, &s.contract_id), 700);
        assert_eq!(balance(&s, &s.alice), 10_000 - 450);
    }

    #[test]
    fn target_met_claim_with_code_pays_beneficiary() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &600);
        client(&s).contribute(&id, &s.bob, &400);

        let paid = client(&s).claim(&id, &s.beneficiary, &code(&s));
        assert_eq!(paid, 1_000);
        assert_eq!(balance(&s, &s.beneficiary), 1_000);
        assert_eq!(balance(&s, &s.contract_id), 0);
        assert!(client(&s).get_pool(&id).claimed);
    }

    #[test]
    fn wrong_code_rejected_and_funds_stay() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &1_000);

        let wrong = Bytes::from_slice(&s.env, b"not-the-code");
        let res = client(&s).try_claim(&id, &s.beneficiary, &wrong);
        assert_eq!(res, Err(Ok(Error::WrongClaimCode)));
        assert_eq!(balance(&s, &s.beneficiary), 0);
        assert_eq!(balance(&s, &s.contract_id), 1_000);
        assert!(!client(&s).get_pool(&id).claimed);

        // Correct code still works afterwards.
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 1_000);
    }

    #[test]
    fn wrong_account_rejected_even_with_code() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &1_000);

        // A random third party holding the code cannot claim.
        let stranger = Address::generate(&s.env);
        let res = client(&s).try_claim(&id, &stranger, &code(&s));
        assert_eq!(res, Err(Ok(Error::WrongBeneficiary)));

        // Nor can anyone claim as the beneficiary without beneficiary auth:
        // drop all mocked auths and the require_auth must fail the call.
        s.env.set_auths(&[]);
        let res = client(&s).try_claim(&id, &s.beneficiary, &code(&s));
        assert!(res.is_err());
        assert_eq!(balance(&s, &s.beneficiary), 0);
        assert_eq!(balance(&s, &s.contract_id), 1_000);
    }

    #[test]
    fn organizer_claim_fails_redirect_impossible() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &1_000);

        // Organizer knows the code (they set the hash) and still cannot claim.
        let res = client(&s).try_claim(&id, &s.organizer, &code(&s));
        assert_eq!(res, Err(Ok(Error::WrongBeneficiary)));
        assert_eq!(balance(&s, &s.organizer), 10_000);
        assert_eq!(balance(&s, &s.contract_id), 1_000);
    }

    #[test]
    fn missed_deadline_refunds_are_pull_based_and_idempotent() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &300);
        client(&s).contribute(&id, &s.bob, &200);

        s.env.ledger().set_timestamp(DEADLINE + 1);

        // Anyone can trigger; funds go only to the contributor.
        let paid = client(&s).refund(&id, &s.alice);
        assert_eq!(paid, 300);
        assert_eq!(balance(&s, &s.alice), 10_000);
        assert_eq!(client(&s).get_contribution(&id, &s.alice), 0);

        // Second refund pays 0, no double pay.
        let paid_again = client(&s).refund(&id, &s.alice);
        assert_eq!(paid_again, 0);
        assert_eq!(balance(&s, &s.alice), 10_000);

        assert_eq!(client(&s).refund(&id, &s.bob), 200);
        assert_eq!(balance(&s, &s.bob), 10_000);
        assert_eq!(balance(&s, &s.contract_id), 0);

        // Beneficiary gets nothing from a missed pool.
        let res = client(&s).try_claim(&id, &s.beneficiary, &code(&s));
        assert_eq!(res, Err(Ok(Error::TargetNotMet)));
    }

    #[test]
    fn matching_unlocks_at_threshold_and_pays_on_claim() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).fund_match(&id, &s.matcher, &400, &600, &MATCH_DEADLINE);
        assert_eq!(balance(&s, &s.contract_id), 400);
        assert!(!client(&s).get_pool(&id).match_unlocked);

        client(&s).contribute(&id, &s.alice, &599);
        assert!(!client(&s).get_pool(&id).match_unlocked);
        assert_eq!(client(&s).effective_total(&id), 599);

        // Crossing the absolute threshold unlocks the tranche.
        client(&s).contribute(&id, &s.bob, &1);
        let pool = client(&s).get_pool(&id);
        assert!(pool.match_unlocked);
        assert_eq!(client(&s).effective_total(&id), 1_000);

        // Unlocked match is not refundable to the matcher.
        s.env.ledger().set_timestamp(MATCH_DEADLINE + 1);
        assert_eq!(client(&s).match_refund(&id), 0);

        // Match counts toward the target: 600 + 400 claims in full.
        let paid = client(&s).claim(&id, &s.beneficiary, &code(&s));
        assert_eq!(paid, 1_000);
        assert_eq!(balance(&s, &s.beneficiary), 1_000);
        assert_eq!(balance(&s, &s.contract_id), 0);
    }

    #[test]
    fn matching_refunds_to_matcher_on_miss() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).fund_match(&id, &s.matcher, &400, &600, &MATCH_DEADLINE);
        client(&s).contribute(&id, &s.alice, &500);

        // Too early: match deadline not reached.
        let res = client(&s).try_match_refund(&id);
        assert_eq!(res, Err(Ok(Error::RefundNotAvailable)));

        // Threshold crossed only after the match deadline: no retro-unlock.
        s.env.ledger().set_timestamp(MATCH_DEADLINE + 1);
        client(&s).contribute(&id, &s.bob, &200);
        assert!(!client(&s).get_pool(&id).match_unlocked);
        assert_eq!(client(&s).effective_total(&id), 700);

        // Pull-based refund to the matcher only, idempotent.
        assert_eq!(client(&s).match_refund(&id), 400);
        assert_eq!(balance(&s, &s.matcher), 10_000);
        assert_eq!(client(&s).match_refund(&id), 0);
        assert_eq!(balance(&s, &s.matcher), 10_000);

        // Contributors still refund in full after the pool deadline.
        s.env.ledger().set_timestamp(DEADLINE + 1);
        assert_eq!(client(&s).refund(&id, &s.alice), 500);
        assert_eq!(client(&s).refund(&id, &s.bob), 200);
        assert_eq!(balance(&s, &s.contract_id), 0);
    }

    #[test]
    fn rotate_claim_code_recovery() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &1_000);
        let new_code = Bytes::from_slice(&s.env, b"recovered-code-99");
        let new_hash = s.env.crypto().sha256(&new_code).to_bytes();
        // Non-organiser cannot rotate.
        let res = client(&s).try_rotate_claim_code(&id, &s.alice, &new_hash);
        assert_eq!(res, Err(Ok(Error::WrongOrganizer)));
        // Organiser rotates; old code dies, new code claims, beneficiary unchanged.
        client(&s).rotate_claim_code(&id, &s.organizer, &new_hash);
        let res = client(&s).try_claim(&id, &s.beneficiary, &code(&s));
        assert_eq!(res, Err(Ok(Error::WrongClaimCode)));
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &new_code), 1_000);
        assert_eq!(balance(&s, &s.beneficiary), 1_000);
        // No rotation after claim.
        let res = client(&s).try_rotate_claim_code(&id, &s.organizer, &new_hash);
        assert_eq!(res, Err(Ok(Error::AlreadyClaimed)));
    }

    #[test]
    fn cancel_pool_refunds_everyone_and_blocks_claim() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).fund_match(&id, &s.matcher, &400, &600, &MATCH_DEADLINE);
        client(&s).contribute(&id, &s.alice, &300);
        client(&s).contribute(&id, &s.bob, &200);
        // Non-organiser cannot cancel.
        let res = client(&s).try_cancel_pool(&id, &s.alice);
        assert_eq!(res, Err(Ok(Error::WrongOrganizer)));
        // Organiser cancels before target: receives nothing.
        client(&s).cancel_pool(&id, &s.organizer);
        assert!(client(&s).get_pool(&id).cancelled);
        assert_eq!(balance(&s, &s.organizer), 10_000);
        // Contributions and claim blocked.
        let res = client(&s).try_contribute(&id, &s.alice, &10);
        assert_eq!(res, Err(Ok(Error::PoolCancelled)));
        let res = client(&s).try_claim(&id, &s.beneficiary, &code(&s));
        assert_eq!(res, Err(Ok(Error::PoolCancelled)));
        // Refunds exact and idempotent, before deadline.
        assert_eq!(client(&s).refund(&id, &s.alice), 300);
        assert_eq!(client(&s).refund(&id, &s.alice), 0);
        assert_eq!(client(&s).refund(&id, &s.bob), 200);
        assert_eq!(balance(&s, &s.alice), 10_000);
        assert_eq!(balance(&s, &s.bob), 10_000);
        // Matcher refunded in full, idempotent.
        assert_eq!(client(&s).match_refund(&id), 400);
        assert_eq!(client(&s).match_refund(&id), 0);
        assert_eq!(balance(&s, &s.matcher), 10_000);
        assert_eq!(balance(&s, &s.contract_id), 0);
        // Double cancel rejected.
        let res = client(&s).try_cancel_pool(&id, &s.organizer);
        assert_eq!(res, Err(Ok(Error::PoolCancelled)));
    }

    #[test]
    fn cancel_after_target_met_or_claim_rejected() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &1_000);
        let res = client(&s).try_cancel_pool(&id, &s.organizer);
        assert_eq!(res, Err(Ok(Error::CancelNotAvailable)));
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 1_000);
        let res = client(&s).try_cancel_pool(&id, &s.organizer);
        assert_eq!(res, Err(Ok(Error::AlreadyClaimed)));
    }

    #[test]
    fn withdrawal_after_delay_hostile_group_cannot_trap() {
        let s = setup();
        let id = create(&s, 10_000);
        client(&s).contribute(&id, &s.alice, &300);
        client(&s).contribute(&id, &s.bob, &200);
        // No request yet.
        let res = client(&s).try_withdraw(&id, &s.alice);
        assert_eq!(res, Err(Ok(Error::NoWithdrawalRequest)));
        let at = client(&s).request_withdrawal(&id, &s.alice);
        assert_eq!(at, NOW);
        // Repeat request keeps original timestamp.
        s.env.ledger().set_timestamp(NOW + 3600);
        assert_eq!(client(&s).request_withdrawal(&id, &s.alice), NOW);
        // Too early, no votes: bob refuses to approve.
        let res = client(&s).try_withdraw(&id, &s.alice);
        assert_eq!(res, Err(Ok(Error::WithdrawalNotEligible)));
        // After 48h the exit cannot be trapped.
        s.env.ledger().set_timestamp(NOW + WITHDRAWAL_DELAY_SECS);
        assert_eq!(client(&s).withdraw(&id, &s.alice), 300);
        assert_eq!(balance(&s, &s.alice), 10_000);
        assert_eq!(client(&s).get_pool(&id).total_contributed, 200);
        // Idempotent: request consumed.
        let res = client(&s).try_withdraw(&id, &s.alice);
        assert_eq!(res, Err(Ok(Error::NoWithdrawalRequest)));
    }

    #[test]
    fn withdrawal_vote_waiver_majority() {
        let s = setup();
        let id = create(&s, 10_000);
        client(&s).contribute(&id, &s.alice, &300);
        client(&s).contribute(&id, &s.bob, &200);
        let carol = Address::generate(&s.env);
        mint(&s, &carol, 10_000);
        client(&s).contribute(&id, &carol, &100);
        client(&s).request_withdrawal(&id, &s.alice);
        // Self-vote and stranger vote rejected.
        let res = client(&s).try_approve_withdrawal(&id, &s.alice, &s.alice);
        assert_eq!(res, Err(Ok(Error::InvalidVoter)));
        let stranger = Address::generate(&s.env);
        let res = client(&s).try_approve_withdrawal(&id, &s.alice, &stranger);
        assert_eq!(res, Err(Ok(Error::InvalidVoter)));
        // One of two others is not a majority.
        assert_eq!(client(&s).approve_withdrawal(&id, &s.alice, &s.bob), 1);
        let res = client(&s).try_withdraw(&id, &s.alice);
        assert_eq!(res, Err(Ok(Error::WithdrawalNotEligible)));
        // Second vote waives the delay immediately.
        assert_eq!(client(&s).approve_withdrawal(&id, &s.alice, &carol), 2);
        assert_eq!(client(&s).withdraw(&id, &s.alice), 300);
        assert_eq!(balance(&s, &s.alice), 10_000);
    }

    #[test]
    fn withdrawal_voids_when_target_met_and_cancel_request() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &400);
        client(&s).request_withdrawal(&id, &s.alice);
        // Contributor can cancel own request.
        client(&s).cancel_withdrawal_request(&id, &s.alice);
        assert_eq!(client(&s).get_withdrawal_request(&id, &s.alice), 0);
        client(&s).request_withdrawal(&id, &s.alice);
        // Target met: exit auto-voids even after delay.
        client(&s).contribute(&id, &s.bob, &600);
        s.env.ledger().set_timestamp(NOW + WITHDRAWAL_DELAY_SECS + 10);
        let res = client(&s).try_withdraw(&id, &s.alice);
        assert_eq!(res, Err(Ok(Error::ExitVoidTargetMet)));
        // New requests also void at target.
        let res = client(&s).try_request_withdrawal(&id, &s.bob);
        assert_eq!(res, Err(Ok(Error::ExitVoidTargetMet)));
        // Claim path unaffected.
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 1_000);
    }

    #[test]
    fn withdrawal_relocks_match_below_threshold() {
        let s = setup();
        // Deadline must outlive the 48h delay for this scenario.
        let id = client(&s).create_pool(
            &s.organizer, &s.beneficiary, &s.token_id,
            &String::from_str(&s.env, "Match exit bill"), &10_000,
            &(NOW + WITHDRAWAL_DELAY_SECS + 10_000), &claim_hash(&s));
        client(&s).fund_match(&id, &s.matcher, &400, &600, &(NOW + WITHDRAWAL_DELAY_SECS + 5_000));
        client(&s).contribute(&id, &s.alice, &400);
        client(&s).contribute(&id, &s.bob, &200);
        assert!(client(&s).get_pool(&id).match_unlocked);
        client(&s).request_withdrawal(&id, &s.alice);
        s.env.ledger().set_timestamp(NOW + WITHDRAWAL_DELAY_SECS);
        assert_eq!(client(&s).withdraw(&id, &s.alice), 400);
        // Non-match total 200 < threshold 600: match re-locks.
        let pool = client(&s).get_pool(&id);
        assert!(!pool.match_unlocked);
        assert_eq!(client(&s).effective_total(&id), 200);
        // Crossing again in time re-unlocks.
        client(&s).contribute(&id, &s.bob, &400);
        assert!(client(&s).get_pool(&id).match_unlocked);
        assert_eq!(client(&s).effective_total(&id), 1_000);
    }

    #[test]
    fn double_claim_rejected() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &1_000);
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 1_000);

        let res = client(&s).try_claim(&id, &s.beneficiary, &code(&s));
        assert_eq!(res, Err(Ok(Error::AlreadyClaimed)));
        assert_eq!(balance(&s, &s.beneficiary), 1_000);

        // Contributing to a claimed pool is also rejected.
        let res = client(&s).try_contribute(&id, &s.alice, &10);
        assert_eq!(res, Err(Ok(Error::AlreadyClaimed)));
    }

    #[test]
    fn contribute_after_deadline_rejected() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &100);

        s.env.ledger().set_timestamp(DEADLINE + 1);
        let res = client(&s).try_contribute(&id, &s.alice, &100);
        assert_eq!(res, Err(Ok(Error::DeadlinePassed)));
        assert_eq!(balance(&s, &s.contract_id), 100);
    }

    #[test]
    fn refund_before_deadline_rejected() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &100);

        let res = client(&s).try_refund(&id, &s.alice);
        assert_eq!(res, Err(Ok(Error::RefundNotAvailable)));
        assert_eq!(balance(&s, &s.contract_id), 100);
        assert_eq!(client(&s).get_contribution(&id, &s.alice), 100);
    }

    #[test]
    fn claim_before_target_rejected() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &999);

        let res = client(&s).try_claim(&id, &s.beneficiary, &code(&s));
        assert_eq!(res, Err(Ok(Error::TargetNotMet)));
        assert_eq!(balance(&s, &s.beneficiary), 0);
        assert_eq!(balance(&s, &s.contract_id), 999);
    }

    #[test]
    fn claim_after_deadline_works_if_target_met_in_time() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &1_000);

        s.env.ledger().set_timestamp(DEADLINE + 500);
        // Refunds are not available once the target was met.
        let res = client(&s).try_refund(&id, &s.alice);
        assert_eq!(res, Err(Ok(Error::RefundNotAvailable)));
        // Beneficiary can still claim with the code.
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 1_000);
        assert_eq!(balance(&s, &s.beneficiary), 1_000);
    }
    #[test]
    fn cover_share_credits_line_but_rights_follow_payer() {
        let s = setup();
        let jackson = Address::generate(&s.env);
        let id = create(&s, 1_000);
        client(&s).fund_match(&id, &s.matcher, &400, &600, &MATCH_DEADLINE);
        // Alice covers part of Jackson's share; covered money counts
        // toward the match threshold like any contribution.
        let total = client(&s).contribute_for(
            &id, &s.alice, &jackson, &String::from_str(&s.env, "Jackson"), &600);
        assert_eq!(total, 600);
        assert!(client(&s).get_pool(&id).match_unlocked);
        assert_eq!(client(&s).effective_total(&id), 1_000);
        // Payer is contributor of record; covered person holds nothing.
        assert_eq!(client(&s).get_contribution(&id, &s.alice), 600);
        assert_eq!(client(&s).get_contribution(&id, &jackson), 0);
        let cover = client(&s).get_cover(&id, &s.alice, &jackson).unwrap();
        assert_eq!(cover.amount, 600);
        assert_eq!(cover.covered_name, String::from_str(&s.env, "Jackson"));
        // Self-cover and empty name rejected.
        let res = client(&s).try_contribute_for(
            &id, &s.alice, &s.alice, &String::from_str(&s.env, "Alice"), &10);
        assert_eq!(res, Err(Ok(Error::InvalidCover)));
        let res = client(&s).try_contribute_for(
            &id, &s.alice, &jackson, &String::from_str(&s.env, ""), &10);
        assert_eq!(res, Err(Ok(Error::InvalidCover)));
        // Claim pays beneficiary the full amount incl. covered money + match.
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 1_000);
        assert_eq!(balance(&s, &jackson), 0);
    }

    #[test]
    fn cover_refund_and_cancel_pay_payer_never_covered_person() {
        let s = setup();
        let jackson = Address::generate(&s.env);
        // Missed target: refund goes to payer Alice, Jackson gets nothing.
        let id = create(&s, 1_000);
        client(&s).contribute_for(
            &id, &s.alice, &jackson, &String::from_str(&s.env, "Jackson"), &300);
        client(&s).contribute(&id, &s.bob, &200);
        s.env.ledger().set_timestamp(DEADLINE + 1);
        assert_eq!(client(&s).refund(&id, &jackson), 0);
        assert_eq!(balance(&s, &jackson), 0);
        assert_eq!(client(&s).refund(&id, &s.alice), 300);
        assert_eq!(balance(&s, &s.alice), 10_000);
        assert_eq!(client(&s).refund(&id, &s.alice), 0);
        // Cancelled pool: same rule.
        s.env.ledger().set_timestamp(NOW);
        let id2 = create(&s, 1_000);
        client(&s).contribute_for(
            &id2, &s.bob, &jackson, &String::from_str(&s.env, "Jackson"), &250);
        client(&s).cancel_pool(&id2, &s.organizer);
        assert_eq!(client(&s).refund(&id2, &jackson), 0);
        assert_eq!(client(&s).refund(&id2, &s.bob), 250);
        // Bob still has 200 locked in the first pool, unrefunded here.
        assert_eq!(balance(&s, &s.bob), 9_800);
        assert_eq!(balance(&s, &jackson), 0);
    }

    #[test]
    fn cover_withdrawal_and_votes_follow_payer() {
        let s = setup();
        let jackson = Address::generate(&s.env);
        mint(&s, &jackson, 10_000);
        let id = create(&s, 10_000);
        // Alice covers Jackson 300; Bob contributes 200; Jackson also
        // contributes 100 of his own, so he is a voter in his own right.
        client(&s).contribute_for(
            &id, &s.alice, &jackson, &String::from_str(&s.env, "Jackson"), &300);
        client(&s).contribute(&id, &s.bob, &200);
        client(&s).contribute(&id, &jackson, &100);
        // Covered person cannot exit Alice's money: his own request only
        // covers his own 100.
        client(&s).request_withdrawal(&id, &jackson);
        s.env.ledger().set_timestamp(NOW + WITHDRAWAL_DELAY_SECS);
        assert_eq!(client(&s).withdraw(&id, &jackson), 100);
        assert_eq!(client(&s).get_contribution(&id, &s.alice), 300);
        // Payer exits the covered amount after delay.
        client(&s).request_withdrawal(&id, &s.alice);
        s.env.ledger().set_timestamp(NOW + 2 * WITHDRAWAL_DELAY_SECS);
        assert_eq!(client(&s).withdraw(&id, &s.alice), 300);
        assert_eq!(balance(&s, &s.alice), 10_000);
        // Vote counting: payer counts once in the denominator; a covered
        // person with no own contribution cannot vote.
        let id2 = client(&s).create_pool(
            &s.organizer, &s.beneficiary, &s.token_id,
            &String::from_str(&s.env, "Vote bill"), &10_000,
            &(NOW + 4 * WITHDRAWAL_DELAY_SECS), &claim_hash(&s));
        let stranger_covered = Address::generate(&s.env);
        client(&s).contribute_for(
            &id2, &s.alice, &stranger_covered, &String::from_str(&s.env, "Funmi"), &300);
        client(&s).contribute(&id2, &s.bob, &200);
        client(&s).request_withdrawal(&id2, &s.alice);
        let res = client(&s).try_approve_withdrawal(&id2, &s.alice, &stranger_covered);
        assert_eq!(res, Err(Ok(Error::InvalidVoter)));
        // Bob is the only other contributor: his vote is a majority.
        assert_eq!(client(&s).approve_withdrawal(&id2, &s.alice, &s.bob), 1);
        assert_eq!(client(&s).withdraw(&id2, &s.alice), 300);
    }
    #[test]
    fn credit_cctp_records_like_contribution_and_replay_rejected() {
        let s = setup();
        let id = create(&s, 1_000);
        client(&s).fund_match(&id, &s.matcher, &400, &600, &MATCH_DEADLINE);
        let nonce = BytesN::from_array(&s.env, &[7u8; 32]);
        // Adapter has already transferred the minted USDC in; simulate by
        // minting straight to the contract, as the adapter transfer would.
        mint(&s, &s.contract_id, 600);
        let total = client(&s).credit_cctp(&id, &s.alice, &600, &6, &nonce);
        assert_eq!(total, 600);
        assert_eq!(client(&s).get_contribution(&id, &s.alice), 600);
        assert!(client(&s).get_pool(&id).match_unlocked);
        assert_eq!(client(&s).effective_total(&id), 1_000);
        // Replay of the same nonce credits nothing.
        let res = client(&s).try_credit_cctp(&id, &s.alice, &600, &6, &nonce);
        assert_eq!(res, Err(Ok(Error::CctpNonceUsed)));
        assert_eq!(client(&s).get_contribution(&id, &s.alice), 600);
        // Claim pays beneficiary incl. CCTP money and match.
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 1_000);
    }

    #[test]
    fn credit_cctp_requires_adapter_auth_and_open_usdc_pool() {
        let s = setup();
        let id = create(&s, 1_000);
        let nonce = BytesN::from_array(&s.env, &[9u8; 32]);
        // Without adapter auth the credit fails.
        s.env.set_auths(&[]);
        let res = client(&s).try_credit_cctp(&id, &s.alice, &100, &5, &nonce);
        assert!(res.is_err());
        s.env.mock_all_auths();
        // Cancelled pool rejects credit, nonce not consumed by the failure
        // path check order: cancel first, then credit.
        client(&s).cancel_pool(&id, &s.organizer);
        let res = client(&s).try_credit_cctp(&id, &s.alice, &100, &5, &nonce);
        assert_eq!(res, Err(Ok(Error::PoolCancelled)));
        assert_eq!(client(&s).get_contribution(&id, &s.alice), 0);
    }

    #[test]
    fn excess_refund_pro_rata_981_over_690() {
        // Friendsgiving shape: 312 + 269 + 400 (cover) = 981, target 690.
        let s = setup();
        let carol = Address::generate(&s.env);
        let tanjiro = Address::generate(&s.env);
        mint(&s, &carol, 10_000);
        let id = create(&s, 690);
        client(&s).contribute(&id, &s.alice, &312);
        client(&s).contribute(&id, &s.bob, &269);
        client(&s).contribute_for(
            &id, &carol, &tanjiro, &String::from_str(&s.env, "Tanjiro"), &400);
        assert_eq!(client(&s).excess_total(&id), 291);
        // Not available while total can still grow (pre-claim, pre-deadline).
        let res = client(&s).try_excess_refund(&id, &s.alice);
        assert_eq!(res, Err(Ok(Error::ExcessNotAvailable)));
        // Claim pays exactly the target, not 981.
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 690);
        assert_eq!(balance(&s, &s.beneficiary), 690);
        // Expected floor shares: 291*312/981=92, 291*269/981=79, 291*400/981=118.
        assert_eq!(client(&s).get_excess_share(&id, &s.alice), 92);
        assert_eq!(client(&s).get_excess_share(&id, &s.bob), 79);
        assert_eq!(client(&s).get_excess_share(&id, &carol), 118);
        // Covered person gets nothing; payer Carol gets the cover share.
        assert_eq!(client(&s).excess_refund(&id, &tanjiro), 0);
        assert_eq!(balance(&s, &tanjiro), 0);
        assert_eq!(client(&s).excess_refund(&id, &s.alice), 92);
        assert_eq!(client(&s).excess_refund(&id, &s.bob), 79);
        // Double excess refund pays 0.
        assert_eq!(client(&s).excess_refund(&id, &s.alice), 0);
        // Last source sweeps rounding dust: 291-92-79=120.
        assert_eq!(client(&s).excess_refund(&id, &carol), 120);
        assert_eq!(balance(&s, &s.alice), 10_000 - 312 + 92);
        assert_eq!(balance(&s, &s.bob), 10_000 - 269 + 79);
        assert_eq!(balance(&s, &carol), 10_000 - 400 + 120);
        // Invariant: claim 690 + excess 291 == 981, contract empty.
        assert_eq!(balance(&s, &s.contract_id), 0);
        let pool = client(&s).get_pool(&id);
        assert_eq!(pool.excess_refunded_total, 291);
        assert_eq!(pool.excess_claims, 3);
    }

    #[test]
    fn excess_exact_target_and_missed_and_cancel_unchanged() {
        let s = setup();
        // Exact target: no excess.
        let id = create(&s, 1_000);
        client(&s).contribute(&id, &s.alice, &600);
        client(&s).contribute(&id, &s.bob, &400);
        assert_eq!(client(&s).excess_total(&id), 0);
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 1_000);
        let res = client(&s).try_excess_refund(&id, &s.alice);
        assert_eq!(res, Err(Ok(Error::ExcessNotAvailable)));
        // Missed target: full refunds unchanged, excess unavailable.
        let id2 = create(&s, 1_000);
        client(&s).contribute(&id2, &s.alice, &300);
        s.env.ledger().set_timestamp(DEADLINE + 1);
        let res = client(&s).try_excess_refund(&id2, &s.alice);
        assert_eq!(res, Err(Ok(Error::ExcessNotAvailable)));
        assert_eq!(client(&s).refund(&id2, &s.alice), 300);
        // Cancelled: full refunds, excess unavailable.
        s.env.ledger().set_timestamp(NOW);
        let id3 = create(&s, 1_000);
        client(&s).contribute(&id3, &s.bob, &1_500);
        // Over target cannot cancel; use a fresh under-target pool.
        let id4 = create(&s, 1_000);
        client(&s).contribute(&id4, &s.bob, &100);
        client(&s).cancel_pool(&id4, &s.organizer);
        let res = client(&s).try_excess_refund(&id4, &s.bob);
        assert_eq!(res, Err(Ok(Error::ExcessNotAvailable)));
        assert_eq!(client(&s).refund(&id4, &s.bob), 100);
        let _ = id3;
    }

    #[test]
    fn excess_with_unlocked_match_shares_pro_rata() {
        let s = setup();
        let id = create(&s, 690);
        // Match 200 unlocks at 500; contributions 600. Total 800, excess 110.
        client(&s).fund_match(&id, &s.matcher, &200, &500, &MATCH_DEADLINE);
        client(&s).contribute(&id, &s.alice, &350);
        client(&s).contribute(&id, &s.bob, &250);
        assert!(client(&s).get_pool(&id).match_unlocked);
        assert_eq!(client(&s).effective_total(&id), 800);
        assert_eq!(client(&s).excess_total(&id), 110);
        // Unlocked match still not refundable via match_refund.
        assert_eq!(client(&s).match_refund(&id), 0);
        // Past deadline, target met, unclaimed: excess available.
        s.env.ledger().set_timestamp(DEADLINE + 1);
        // Floor shares: alice 110*350/800=48, bob 34, matcher 27. Dust 1 to last.
        assert_eq!(client(&s).get_excess_share(&id, &s.alice), 48);
        assert_eq!(client(&s).get_excess_share(&id, &s.bob), 34);
        assert_eq!(client(&s).get_excess_share(&id, &s.matcher), 27);
        assert_eq!(client(&s).excess_refund(&id, &s.alice), 48);
        assert_eq!(client(&s).excess_refund(&id, &s.bob), 34);
        assert_eq!(client(&s).excess_refund(&id, &s.matcher), 28);
        // Claim still pays exactly target afterwards.
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 690);
        assert_eq!(balance(&s, &s.contract_id), 0);
        // Withdrawal exit stays void at/over target.
        let res = client(&s).try_request_withdrawal(&id, &s.alice);
        assert!(res.is_err());
    }

    #[test]
    fn excess_matcher_who_also_contributed_combined_share() {
        let s = setup();
        let id = create(&s, 500);
        client(&s).fund_match(&id, &s.matcher, &200, &300, &MATCH_DEADLINE);
        client(&s).contribute(&id, &s.matcher, &100);
        client(&s).contribute(&id, &s.alice, &300);
        // Total 600, excess 100. Matcher funded 300 (100+200), alice 300.
        assert_eq!(client(&s).excess_total(&id), 100);
        assert_eq!(client(&s).claim(&id, &s.beneficiary, &code(&s)), 500);
        assert_eq!(client(&s).excess_refund(&id, &s.matcher), 50);
        assert_eq!(client(&s).excess_refund(&id, &s.alice), 50);
        assert_eq!(balance(&s, &s.contract_id), 0);
    }
}

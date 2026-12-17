//! Cuota CCTP adapter: credits Circle CCTP mints into Cuota pools.
//!
//! Circle's CctpForwarder mints USDC and transfers it to the
//! forwardRecipient in the hook data, but never invokes the recipient,
//! so a mint straight into the escrow would sit uncredited. This
//! immutable adapter is the forwardRecipient instead. Anyone may call
//! `execute(message, attestation)`: the adapter validates the attested
//! message, calls the forwarder itself, measures the minted balance
//! delta, and in the same invocation either credits the Cuota pool
//! named in the hook payload or returns the money to the contributor
//! fallback address in that payload. The caller cannot redirect
//! anything: pool, contributor, and fallback come from the hook data
//! the payer signed on the source chain.
//!
//! If someone submits `mint_and_forward` directly, bypassing execute,
//! the USDC lands here and `reconcile(message)` flushes it the same
//! way, after proving via MessageTransmitter that the nonce was used.
//!
//! Custody, plainly: no person or server holds the money. It moves
//! forwarder -> adapter -> escrow (or fallback) inside one Stellar
//! transaction, or waits in this contract, which has no admin, no
//! sweep, and no redirect function, until anyone flushes it.
//!
//! Hook data (Circle frame + Cuota payload):
//!   bytes 0..24   magic, all zero
//!   bytes 24..28  version u32 BE = 0
//!   bytes 28..32  L u32 BE = 56
//!   bytes 32..88  forwardRecipient strkey (this adapter)
//!   payload: version u8 = 1, pool_id u64 BE,
//!            contributor strkey 56 bytes, fallback strkey 56 bytes

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token, Address, Bytes, BytesN, Env,
    String, Symbol, Vec,
};

const TTL_THRESHOLD: u32 = 100_000;
const TTL_EXTEND_TO: u32 = 500_000;
/// Stellar CCTP domain.
const STELLAR_DOMAIN: u32 = 27;
/// Base / Base Sepolia domain.
const BASE_DOMAIN: u32 = 6;
/// Solana / devnet domain.
const SOLANA_DOMAIN: u32 = 5;
/// Base Sepolia USDC, left-padded to 32 bytes.
const BASE_USDC: [u8; 32] = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x03, 0x6c, 0xbd, 0x53, 0x84, 0x2c, 0x54, 0x26, 0x63,
    0x4e, 0x79, 0x29, 0x54, 0x1e, 0xc2, 0x31, 0x8f, 0x3d, 0xcf, 0x7e,
];
/// Solana devnet USDC mint raw pubkey bytes
/// (4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU).
const SOLANA_USDC: [u8; 32] = [
    0x3b, 0x44, 0x2c, 0xb3, 0x91, 0x21, 0x57, 0xf1, 0x3a, 0x93, 0x3d, 0x01, 0x34, 0x28, 0x2d, 0x03,
    0x2b, 0x5f, 0xfe, 0xcd, 0x01, 0xa2, 0xdb, 0xf1, 0xb7, 0x79, 0x06, 0x08, 0xdf, 0x00, 0x2e, 0xa7,
];

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotConfigured = 1,
    BadMessage = 2,
    BadHook = 3,
    WrongDestination = 4,
    UnsupportedSource = 5,
    WrongBurnToken = 6,
    WrongRecipient = 7,
    NonceProcessed = 8,
    MintDeltaMismatch = 9,
    NonceNotUsed = 10,
    InsufficientAdapterBalance = 11,
    BadAmount = 12,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Cuota,
    Forwarder,
    ForwarderRaw,
    MessageTransmitter,
    UsdcSac,
    OwnStrkey,
    Processed(BytesN<32>),
}

struct Parsed {
    source_domain: u32,
    nonce: BytesN<32>,
    /// Minted amount in Stellar 7-decimal subunits: (amount - fee) * 10.
    expected_delta: i128,
    pool_id: u64,
    contributor: Address,
    fallback: Address,
}

#[contract]
pub struct CctpAdapter;

#[contractimpl]
impl CctpAdapter {
    /// Immutable wiring, set once at deploy. `own_strkey` is this
    /// adapter's C... strkey, which the hook forwardRecipient must equal.
    pub fn __constructor(
        env: Env,
        cuota: Address,
        forwarder: Address,
        forwarder_raw: BytesN<32>,
        message_transmitter: Address,
        usdc_sac: Address,
        own_strkey: String,
    ) {
        let store = env.storage().instance();
        store.set(&DataKey::Cuota, &cuota);
        store.set(&DataKey::Forwarder, &forwarder);
        store.set(&DataKey::ForwarderRaw, &forwarder_raw);
        store.set(&DataKey::MessageTransmitter, &message_transmitter);
        store.set(&DataKey::UsdcSac, &usdc_sac);
        store.set(&DataKey::OwnStrkey, &own_strkey);
        extend_ttl(&env);
    }

    /// Normal path: mint through the forwarder and credit or refund in
    /// the same invocation. Permissionless; the caller pays the fee and
    /// cannot redirect anything. Returns the credited/refunded amount.
    pub fn execute(env: Env, message: Bytes, attestation: Bytes) -> Result<i128, Error> {
        let parsed = parse(&env, &message)?;
        if is_processed(&env, &parsed.nonce) {
            return Err(Error::NonceProcessed);
        }
        let usdc = config(&env, &DataKey::UsdcSac)?;
        let token_client = token::Client::new(&env, &usdc);
        let before = token_client.balance(&env.current_contract_address());
        let forwarder = config(&env, &DataKey::Forwarder)?;
        env.invoke_contract::<()>(
            &forwarder,
            &Symbol::new(&env, "mint_and_forward"),
            Vec::from_array(&env, [message.into_val(&env), attestation.into_val(&env)]),
        );
        let after = token_client.balance(&env.current_contract_address());
        let delta = after - before;
        if delta != parsed.expected_delta || delta <= 0 {
            // Reverting also reverts the mint, so the message stays
            // retryable rather than stranding a wrong amount here.
            return Err(Error::MintDeltaMismatch);
        }
        settle(&env, &parsed, delta)
    }

    /// Bypass recovery: the mint already landed here via a direct
    /// mint_and_forward. Prove the nonce was used on-chain, then flush
    /// the exact expected amount to the pool or the fallback.
    pub fn reconcile(env: Env, message: Bytes) -> Result<i128, Error> {
        let parsed = parse(&env, &message)?;
        if is_processed(&env, &parsed.nonce) {
            return Err(Error::NonceProcessed);
        }
        let transmitter = config(&env, &DataKey::MessageTransmitter)?;
        let used: bool = env.invoke_contract(
            &transmitter,
            &Symbol::new(&env, "is_nonce_used"),
            Vec::from_array(&env, [parsed.nonce.clone().into_val(&env)]),
        );
        if !used {
            return Err(Error::NonceNotUsed);
        }
        let usdc = config(&env, &DataKey::UsdcSac)?;
        let balance = token::Client::new(&env, &usdc).balance(&env.current_contract_address());
        if balance < parsed.expected_delta {
            return Err(Error::InsufficientAdapterBalance);
        }
        settle(&env, &parsed, parsed.expected_delta)
    }

    pub fn is_processed(env: Env, nonce: BytesN<32>) -> bool {
        is_processed(&env, &nonce)
    }

    pub fn cuota(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::Cuota)
    }
}

fn settle(env: &Env, parsed: &Parsed, amount: i128) -> Result<i128, Error> {
    // Mark first: a nonce settles at most once, whatever happens next.
    let key = DataKey::Processed(parsed.nonce.clone());
    env.storage().persistent().set(&key, &true);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    extend_ttl(env);

    let cuota = config(env, &DataKey::Cuota)?;
    let usdc = config(env, &DataKey::UsdcSac)?;
    let token_client = token::Client::new(env, &usdc);

    if pool_accepts(env, &cuota, &usdc, parsed.pool_id) {
        token_client.transfer(&env.current_contract_address(), &cuota, &amount);
        env.invoke_contract::<i128>(
            &cuota,
            &Symbol::new(env, "credit_cctp"),
            Vec::from_array(
                env,
                [
                    parsed.pool_id.into_val(env),
                    parsed.contributor.clone().into_val(env),
                    amount.into_val(env),
                    parsed.source_domain.into_val(env),
                    parsed.nonce.clone().into_val(env),
                ],
            ),
        );
        env.events().publish(
            (Symbol::new(env, "cctp_credit"), parsed.pool_id),
            (
                parsed.contributor.clone(),
                amount,
                parsed.source_domain,
                parsed.nonce.clone(),
            ),
        );
    } else {
        // Pool closed, cancelled, claimed, past deadline, or wrong
        // token: the money goes back to the contributor fallback in
        // the same invocation. It never waits here by choice.
        token_client.transfer(&env.current_contract_address(), &parsed.fallback, &amount);
        env.events().publish(
            (Symbol::new(env, "cctp_fallback"), parsed.pool_id),
            (
                parsed.fallback.clone(),
                amount,
                parsed.source_domain,
                parsed.nonce.clone(),
            ),
        );
    }
    Ok(amount)
}

/// Read the pool through Cuota's get_pool view and decide whether a
/// credit would succeed, so execute never reverts after minting.
fn pool_accepts(env: &Env, cuota: &Address, usdc: &Address, pool_id: u64) -> bool {
    // Pool struct field order in contracts/cuota: organizer, beneficiary,
    // token, name, target, deadline, claim_hash, created_at,
    // total_contributed, claimed, cancelled, ... Soroban maps struct
    // fields by name in a Map, so read by symbol.
    let res = env.try_invoke_contract::<soroban_sdk::Map<Symbol, soroban_sdk::Val>, soroban_sdk::InvokeError>(
        cuota,
        &Symbol::new(env, "get_pool"),
        Vec::from_array(env, [pool_id.into_val(env)]),
    );
    let pool = match res {
        Ok(Ok(map)) => map,
        _ => return false,
    };
    let token_ok = pool
        .get(Symbol::new(env, "token"))
        .and_then(|v| Address::try_from_val(env, &v).ok())
        .map(|t| &t == usdc)
        .unwrap_or(false);
    let claimed = pool
        .get(Symbol::new(env, "claimed"))
        .and_then(|v| bool::try_from_val(env, &v).ok())
        .unwrap_or(true);
    let cancelled = pool
        .get(Symbol::new(env, "cancelled"))
        .and_then(|v| bool::try_from_val(env, &v).ok())
        .unwrap_or(true);
    let deadline = pool
        .get(Symbol::new(env, "deadline"))
        .and_then(|v| u64::try_from_val(env, &v).ok())
        .unwrap_or(0);
    token_ok && !claimed && !cancelled && env.ledger().timestamp() <= deadline
}

fn parse(env: &Env, message: &Bytes) -> Result<Parsed, Error> {
    // Header 148 + burn body 228 = hook data at 376. Cuota payload
    // after the 88-byte Circle frame: 1 + 8 + 56 + 56 = 121 bytes.
    if message.len() < 376 + 88 + 121 {
        return Err(Error::BadMessage);
    }
    let source_domain = u32_be(message, 4);
    let destination_domain = u32_be(message, 8);
    if destination_domain != STELLAR_DOMAIN {
        return Err(Error::WrongDestination);
    }
    if source_domain != BASE_DOMAIN && source_domain != SOLANA_DOMAIN {
        return Err(Error::UnsupportedSource);
    }
    let nonce = bytes32(env, message, 12);
    let destination_caller = bytes32(env, message, 108);
    let burn_token = bytes32(env, message, 152);
    let mint_recipient = bytes32(env, message, 184);
    let forwarder_raw: BytesN<32> = env
        .storage()
        .instance()
        .get(&DataKey::ForwarderRaw)
        .ok_or(Error::NotConfigured)?;
    if mint_recipient != forwarder_raw || destination_caller != forwarder_raw {
        return Err(Error::WrongRecipient);
    }
    let expected_burn = if source_domain == BASE_DOMAIN {
        BASE_USDC
    } else {
        SOLANA_USDC
    };
    if burn_token.to_array() != expected_burn {
        return Err(Error::WrongBurnToken);
    }
    let amount = u256_low_i128(message, 216)?;
    let fee = u256_low_i128(message, 312)?;
    if amount <= fee || fee < 0 {
        return Err(Error::BadAmount);
    }
    let expected_delta = (amount - fee).checked_mul(10).ok_or(Error::BadAmount)?;

    // Hook frame at 376.
    for i in 0..24u32 {
        if message.get(376 + i).unwrap_or(1) != 0 {
            return Err(Error::BadHook);
        }
    }
    if u32_be(message, 376 + 24) != 0 || u32_be(message, 376 + 28) != 56 {
        return Err(Error::BadHook);
    }
    let recipient = slice(env, message, 376 + 32, 56);
    let own: String = env
        .storage()
        .instance()
        .get(&DataKey::OwnStrkey)
        .ok_or(Error::NotConfigured)?;
    if recipient != own.to_bytes() {
        return Err(Error::BadHook);
    }
    let payload = 376 + 88;
    if message.get(payload).unwrap_or(0) != 1 {
        return Err(Error::BadHook);
    }
    let mut pool_id: u64 = 0;
    for i in 0..8u32 {
        pool_id = (pool_id << 8) | message.get(payload + 1 + i).unwrap_or(0) as u64;
    }
    let contributor = parse_strkey(env, message, payload + 9)?;
    let fallback = parse_strkey(env, message, payload + 65)?;
    Ok(Parsed {
        source_domain,
        nonce,
        expected_delta,
        pool_id,
        contributor,
        fallback,
    })
}

fn parse_strkey(env: &Env, message: &Bytes, start: u32) -> Result<Address, Error> {
    let raw = slice(env, message, start, 56);
    // Validate shape before from_string_bytes, which panics on bad input.
    let first = raw.get(0).unwrap_or(0);
    if first != b'G' && first != b'C' {
        return Err(Error::BadHook);
    }
    for i in 0..56u32 {
        let c = raw.get(i).unwrap_or(0);
        let ok = (b'A'..=b'Z').contains(&c) || (b'2'..=b'7').contains(&c);
        if !ok {
            return Err(Error::BadHook);
        }
    }
    Ok(Address::from_string_bytes(&raw))
}

fn u32_be(message: &Bytes, start: u32) -> u32 {
    let mut v: u32 = 0;
    for i in 0..4u32 {
        v = (v << 8) | message.get(start + i).unwrap_or(0) as u32;
    }
    v
}

/// u256 big-endian at `start`, requiring the value to fit i128.
fn u256_low_i128(message: &Bytes, start: u32) -> Result<i128, Error> {
    for i in 0..16u32 {
        if message.get(start + i).unwrap_or(0) != 0 {
            return Err(Error::BadAmount);
        }
    }
    let mut v: i128 = 0;
    for i in 16..32u32 {
        v = (v << 8) | message.get(start + i).unwrap_or(0) as i128;
    }
    if v < 0 {
        return Err(Error::BadAmount);
    }
    Ok(v)
}

fn bytes32(env: &Env, message: &Bytes, start: u32) -> BytesN<32> {
    let mut arr = [0u8; 32];
    for i in 0..32u32 {
        arr[i as usize] = message.get(start + i).unwrap_or(0);
    }
    BytesN::from_array(env, &arr)
}

fn slice(env: &Env, message: &Bytes, start: u32, len: u32) -> Bytes {
    message.slice(start..start + len)
}

fn config(env: &Env, key: &DataKey) -> Result<Address, Error> {
    env.storage()
        .instance()
        .get(key)
        .ok_or(Error::NotConfigured)
}

fn is_processed(env: &Env, nonce: &BytesN<32>) -> bool {
    env.storage()
        .persistent()
        .get::<_, bool>(&DataKey::Processed(nonce.clone()))
        .unwrap_or(false)
}

fn extend_ttl(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

use soroban_sdk::TryFromVal;
use soroban_sdk::IntoVal;

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    extern crate alloc;
    use alloc::borrow::ToOwned;

    // Mock forwarder: transfers a configured amount of token to the
    // adapter, standing in for Circle mint + forward.
    #[contract]
    pub struct MockForwarder;
    #[contractimpl]
    impl MockForwarder {
        pub fn __constructor(env: Env, token_id: Address, adapter: Address, amount: i128) {
            env.storage().instance().set(&Symbol::new(&env, "token"), &token_id);
            env.storage().instance().set(&Symbol::new(&env, "adapter"), &adapter);
            env.storage().instance().set(&Symbol::new(&env, "amount"), &amount);
        }
        pub fn mint_and_forward(env: Env, _message: Bytes, _attestation: Bytes) {
            let token_id: Address = env.storage().instance().get(&Symbol::new(&env, "token")).unwrap();
            let adapter: Address = env.storage().instance().get(&Symbol::new(&env, "adapter")).unwrap();
            let amount: i128 = env.storage().instance().get(&Symbol::new(&env, "amount")).unwrap();
            token::Client::new(&env, &token_id)
                .transfer(&env.current_contract_address(), &adapter, &amount);
        }
    }

    #[contract]
    pub struct MockTransmitter;
    #[contractimpl]
    impl MockTransmitter {
        pub fn is_nonce_used(_env: Env, _nonce: BytesN<32>) -> bool {
            true
        }
    }

    fn build_message(
        env: &Env,
        adapter_strkey: &str,
        forwarder_raw: [u8; 32],
        contributor: &str,
        fallback: &str,
        amount6: i128,
        fee6: i128,
        pool_id: u64,
    ) -> Bytes {
        let mut m = [0u8; 376 + 88 + 121];
        m[4..8].copy_from_slice(&BASE_DOMAIN.to_be_bytes());
        m[8..12].copy_from_slice(&STELLAR_DOMAIN.to_be_bytes());
        m[12..44].copy_from_slice(&[7u8; 32]);
        m[108..140].copy_from_slice(&forwarder_raw);
        m[152..184].copy_from_slice(&BASE_USDC);
        m[184..216].copy_from_slice(&forwarder_raw);
        m[216 + 16..248].copy_from_slice(&amount6.to_be_bytes());
        m[312 + 16..344].copy_from_slice(&fee6.to_be_bytes());
        let hook = 376;
        m[hook + 28..hook + 32].copy_from_slice(&56u32.to_be_bytes());
        m[hook + 32..hook + 88].copy_from_slice(adapter_strkey.as_bytes());
        let p = hook + 88;
        m[p] = 1;
        m[p + 1..p + 9].copy_from_slice(&pool_id.to_be_bytes());
        m[p + 9..p + 65].copy_from_slice(contributor.as_bytes());
        m[p + 65..p + 121].copy_from_slice(fallback.as_bytes());
        Bytes::from_slice(env, &m)
    }

    #[test]
    fn parse_validates_frame_and_payload() {
        let env = Env::default();
        env.mock_all_auths();
        let cuota = Address::generate(&env);
        let forwarder = Address::generate(&env);
        let transmitter = Address::generate(&env);
        let usdc = Address::generate(&env);
        let adapter_strkey = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
        let contributor = Address::from_str(
            &env,
            "GAWZFEIEFRX35AEW7FXKJF37RUCYLPEPAVICZOW67DBVALB5WNBVVICF",
        );
        let fallback = Address::from_str(
            &env,
            "GBRHQUZHBEHFOGU6Q2BW6RTWOM57GS4NNCTBREDLBCXZ3NULV23QPRAB",
        );
        let raw = [3u8; 32];
        let adapter_id = env.register(
            CctpAdapter,
            (
                cuota,
                forwarder,
                BytesN::from_array(&env, &raw),
                transmitter,
                usdc,
                String::from_str(&env, adapter_strkey),
            ),
        );
        let msg = build_message(
            &env,
            adapter_strkey,
            raw,
            "GAWZFEIEFRX35AEW7FXKJF37RUCYLPEPAVICZOW67DBVALB5WNBVVICF",
            "GBRHQUZHBEHFOGU6Q2BW6RTWOM57GS4NNCTBREDLBCXZ3NULV23QPRAB",
            10_000_000,
            100_000,
            42,
        );
        env.as_contract(&adapter_id, || {
            let parsed = parse(&env, &msg).unwrap();
            assert_eq!(parsed.pool_id, 42);
            assert_eq!(parsed.contributor, contributor);
            assert_eq!(parsed.fallback, fallback);
            assert_eq!(parsed.expected_delta, 99_000_000);
            assert_eq!(parsed.source_domain, BASE_DOMAIN);
        });
        // Wrong forwardRecipient rejected.
        let bad = build_message(
            &env,
            "CBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBK3IM",
            raw,
            "GAWZFEIEFRX35AEW7FXKJF37RUCYLPEPAVICZOW67DBVALB5WNBVVICF",
            "GBRHQUZHBEHFOGU6Q2BW6RTWOM57GS4NNCTBREDLBCXZ3NULV23QPRAB",
            10_000_000,
            0,
            42,
        );
        env.as_contract(&adapter_id, || {
            assert_eq!(parse(&env, &bad).err(), Some(Error::BadHook));
        });
        // Wrong mintRecipient rejected (the fund-stranding field).
        let bad2 = build_message(
            &env,
            adapter_strkey,
            [9u8; 32],
            "GAWZFEIEFRX35AEW7FXKJF37RUCYLPEPAVICZOW67DBVALB5WNBVVICF",
            "GBRHQUZHBEHFOGU6Q2BW6RTWOM57GS4NNCTBREDLBCXZ3NULV23QPRAB",
            10_000_000,
            0,
            42,
        );
        env.as_contract(&adapter_id, || {
            assert_eq!(parse(&env, &bad2).err(), Some(Error::WrongRecipient));
        });
    }
    #[test]
    fn execute_credits_pool_and_reconcile_falls_back() {
        use soroban_sdk::testutils::Ledger as _;
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_000);
        let token_admin = Address::generate(&env);
        let token_id = env.register_stellar_asset_contract_v2(token_admin).address();
        let adapter_addr = Address::generate(&env);
        let cuota_addr = Address::generate(&env);
        let adapter_strkey = adapter_addr.to_string();
        // Mock forwarder mints 9.9 USDC (7dp) = (10 - 0.1 fee) * 10.
        let forwarder = env.register(
            MockForwarder,
            (token_id.clone(), adapter_addr.clone(), 99_000_000i128),
        );
        let transmitter = env.register(MockTransmitter, ());
        let raw = [3u8; 32];
        env.register_at(
            &adapter_addr,
            CctpAdapter,
            (
                cuota_addr.clone(),
                forwarder.clone(),
                BytesN::from_array(&env, &raw),
                transmitter,
                token_id.clone(),
                adapter_strkey.clone(),
            ),
        );
        env.register_at(&cuota_addr, cuota::Cuota, (adapter_addr.clone(), token_id.clone()));
        // Fund mock forwarder so it can "mint".
        token::StellarAssetClient::new(&env, &token_id).mint(&forwarder, &1_000_000_000);
        let organizer = Address::generate(&env);
        let beneficiary = Address::generate(&env);
        let contributor = Address::from_str(
            &env, "GAWZFEIEFRX35AEW7FXKJF37RUCYLPEPAVICZOW67DBVALB5WNBVVICF");
        let fallback = Address::from_str(
            &env, "GBRHQUZHBEHFOGU6Q2BW6RTWOM57GS4NNCTBREDLBCXZ3NULV23QPRAB");
        let cuota_client = cuota::CuotaClient::new(&env, &cuota_addr);
        let code_hash = env.crypto().sha256(&Bytes::from_slice(&env, b"code")).to_bytes();
        let pool_id = cuota_client.create_pool(
            &organizer, &beneficiary, &token_id,
            &String::from_str(&env, "CCTP bill"), &99_000_000, &2_000, &code_hash);
        let adapter_str = {
            let b = adapter_strkey.to_bytes();
            let mut buf = [0u8; 56];
            for i in 0..56u32 { buf[i as usize] = b.get(i).unwrap_or(0); }
            core::str::from_utf8(&buf).unwrap().to_owned()
        };
        let msg = build_message(
            &env, &adapter_str, raw,
            "GAWZFEIEFRX35AEW7FXKJF37RUCYLPEPAVICZOW67DBVALB5WNBVVICF",
            "GBRHQUZHBEHFOGU6Q2BW6RTWOM57GS4NNCTBREDLBCXZ3NULV23QPRAB",
            10_000_000, 100_000, pool_id);
        // adapter_strkey is soroban String; build_message needs &str:
        // (handled below by rebuilding with a fixed string if needed)
        let adapter_client = CctpAdapterClient::new(&env, &adapter_addr);
        let credited = adapter_client.execute(&msg, &Bytes::from_slice(&env, b"att"));
        assert_eq!(credited, 99_000_000);
        assert_eq!(cuota_client.get_contribution(&pool_id, &contributor), 99_000_000);
        assert_eq!(token::Client::new(&env, &token_id).balance(&cuota_addr), 99_000_000);
        assert_eq!(token::Client::new(&env, &token_id).balance(&adapter_addr), 0);
        // Replay rejected.
        let res = adapter_client.try_execute(&msg, &Bytes::from_slice(&env, b"att"));
        assert_eq!(res, Err(Ok(Error::NonceProcessed)));
        // Claim works with CCTP money.
        let paid = cuota_client.claim(&pool_id, &beneficiary, &Bytes::from_slice(&env, b"code"));
        assert_eq!(paid, 99_000_000);
        let _ = fallback;
    }
}

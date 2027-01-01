//! Builds Zcash v6 transactions that spend a hash-time-locked P2SH coin straight into the
//! Ironwood shielded pool, and reads such outputs back with a viewing key.
//!
//! The recipient's unified address is an input to these functions and never leaves them: the
//! resulting transaction carries it only inside the encrypted note.

use orchard::{
    builder::{Builder, BundleType, InProgress, Unauthorized, Unproven},
    bundle::BundleVersion,
    circuit::{OrchardCircuitVersion, ProvingKey},
    keys::{OutgoingViewingKey, Scope},
    value::NoteValue,
    Anchor,
};
use rand::{rngs::StdRng, SeedableRng};
use ripemd::{Digest, Ripemd160};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::sync::OnceLock;
use wasm_bindgen::prelude::*;
use zcash_keys::{
    address::Address,
    keys::{UnifiedAddressRequest, UnifiedFullViewingKey, UnifiedSpendingKey},
};
use zcash_primitives::transaction::{
    sighash::{PrecomputedSighashData, SignableInput},
    Authorization, Transaction, TransactionData,
};
use zcash_protocol::{
    consensus::{BlockHeight, BranchId, Network},
    value::{ZatBalance, Zatoshis},
};
use zcash_script::script;
use zcash_transparent::{
    address::Script,
    bundle::{Authorized as TAuthorized, Bundle as TBundle, OutPoint, TxIn, TxOut},
    sighash::{SighashType, SignableInput as TSignableInput, TransparentSigningContext},
};

/// Below the threshold at which nLockTime is read as a height, so inputs must opt in to
/// lock-time enforcement for OP_CHECKLOCKTIMEVERIFY to pass.
const SEQUENCE_LOCKTIME_ENABLED: u32 = 0xffff_fffe;

type Res<T> = Result<T, String>;

fn err<E: core::fmt::Debug>(what: &'static str) -> impl Fn(E) -> String {
    move |e| format!("{what}: {e:?}")
}

struct Unsigned;
impl Authorization for Unsigned {
    type TransparentAuth = zcash_transparent::bundle::EffectsOnly;
    type SaplingAuth = sapling_auth::Authorized;
    type OrchardAuth = InProgress<Unproven, Unauthorized>;
}
use zcash_primitives::transaction::Authorized as TxAuthorized;
mod sapling_auth {
    pub type Authorized =
        <zcash_primitives::transaction::Authorized as zcash_primitives::transaction::Authorization>::SaplingAuth;
}

fn network(name: &str) -> Res<Network> {
    match name {
        "main" => Ok(Network::MainNetwork),
        "test" => Ok(Network::TestNetwork),
        other => Err(format!("unknown network {other}")),
    }
}

fn rng() -> Res<StdRng> {
    let mut seed = [0u8; 32];
    getrandom::fill(&mut seed).map_err(err("entropy"))?;
    Ok(StdRng::from_seed(seed))
}

fn arr32(h: &str, what: &'static str) -> Res<[u8; 32]> {
    hex::decode(h)
        .ok()
        .and_then(|v| v.try_into().ok())
        .ok_or_else(|| format!("{what} must be 32 bytes of hex"))
}

fn hash160(b: &[u8]) -> [u8; 20] {
    Ripemd160::digest(Sha256::digest(b)).into()
}

fn script_from(bytes: Vec<u8>) -> Script {
    Script(script::Code(bytes))
}

fn push(out: &mut Vec<u8>, data: &[u8]) {
    match data.len() {
        n @ 0..=75 => out.push(n as u8),
        n @ 76..=255 => out.extend([0x4c, n as u8]),
        n => {
            out.push(0x4d);
            out.extend((n as u16).to_le_bytes());
        }
    }
    out.extend(data);
}

fn proving_key() -> &'static ProvingKey {
    static PK: OnceLock<ProvingKey> = OnceLock::new();
    PK.get_or_init(|| ProvingKey::build(OrchardCircuitVersion::PostNu6_3))
}

fn orchard_receiver(net: &Network, addr: &str) -> Res<orchard::Address> {
    match Address::decode(net, addr) {
        Some(Address::Unified(ua)) => ua
            .orchard()
            .copied()
            .ok_or_else(|| "this unified address has no Orchard/Ironwood receiver".into()),
        Some(_) => Err("only unified addresses can receive into the shielded pool".into()),
        None => Err("not a valid Zcash address for this network".into()),
    }
}

#[derive(Deserialize)]
pub struct SpendRequest {
    network: String,
    /// Consensus branch id of the block the transaction will be mined in, e.g. "42e13092".
    branch_id: String,
    target_height: u32,
    /// Display-order txid of the HTLC funding transaction.
    txid: String,
    vout: u32,
    value: u64,
    redeem_script: String,
    /// secp256k1 key of the branch being taken.
    secret_key: String,
    /// Present when claiming; absent when refunding after the timeout.
    preimage: Option<String>,
    #[serde(default)]
    lock_time: u32,
    recipient: String,
    fee: u64,
    #[serde(default)]
    memo: String,
    /// Per-swap outgoing viewing key: the holder can later disclose this one payment.
    ovk: String,
}

#[derive(Serialize)]
pub struct SpendResult {
    pub txid: String,
    pub hex: String,
    pub value: u64,
    pub fee: u64,
    pub actions: usize,
    pub bytes: usize,
}

pub fn spend_htlc(req: &SpendRequest) -> Res<SpendResult> {
    let net = network(&req.network)?;
    let branch = u32::from_str_radix(&req.branch_id, 16)
        .ok()
        .and_then(|b| BranchId::try_from(b).ok())
        .ok_or("unsupported consensus branch: this build must be updated for the current network upgrade")?;
    let to = orchard_receiver(&net, &req.recipient)?;
    let out_value = req.value.checked_sub(req.fee).filter(|v| *v > 0).ok_or("the coin does not cover the network fee")?;
    let redeem = hex::decode(&req.redeem_script).map_err(err("redeem script"))?;
    let mut memo = [0u8; 512];
    if req.memo.is_empty() {
        memo[0] = 0xf6;
    } else {
        let m = req.memo.as_bytes();
        if m.len() > 512 {
            return Err("memo is longer than 512 bytes".into());
        }
        memo[..m.len()].copy_from_slice(m);
    }

    let mut p2sh = vec![0xa9, 0x14];
    p2sh.extend(hash160(&redeem));
    p2sh.push(0x87);
    let mut prev = arr32(&req.txid, "txid")?;
    prev.reverse();
    let outpoint = OutPoint::new(prev, req.vout);
    let coin_value = Zatoshis::from_u64(req.value).map_err(err("value"))?;
    let script_pubkey = script_from(p2sh);
    let script_code = script_from(redeem.clone());

    let mut rng = rng()?;
    let version = BundleVersion::ironwood_v3();
    // An output-only bundle spends nothing real, so it is anchored to the empty tree.
    let mut builder = Builder::new(BundleType::DEFAULT, version, version.default_flags(), Anchor::empty_tree())
        .map_err(err("bundle"))?;
    builder
        .add_output(Some(OutgoingViewingKey::from(arr32(&req.ovk, "ovk")?)), to, NoteValue::from_raw(out_value), memo)
        .map_err(err("output"))?;
    let (bundle, _) = builder
        .build::<ZatBalance>(&mut rng)
        .map_err(err("bundle"))?
        .ok_or("empty shielded bundle")?;
    let actions = bundle.actions().len();

    let unsigned_in = TxIn::from_parts(outpoint.clone(), (), SEQUENCE_LOCKTIME_ENABLED);
    let effects = TBundle::from_parts(vec![unsigned_in], vec![], vec![], vec![], zcash_transparent::bundle::EffectsOnly);
    let expiry = BlockHeight::from_u32(req.target_height + 120);
    let data: TransactionData<Unsigned> =
        TransactionData::from_parts_v6(branch, req.lock_time, expiry, Some(effects), None, None, Some(bundle));
    let ctx = TransparentSigningContext::new(vec![(outpoint.clone(), TxOut::new(coin_value, script_pubkey.clone()))], vec![]);
    let pre = PrecomputedSighashData::new_zip244_with_context(data, &(), &ctx).map_err(|_| "sighash context".to_string())?;

    let t_input = TSignableInput::from_parts(
        pre.tx().transparent_bundle().expect("just built"),
        SighashType::ALL,
        0,
        &script_code,
        &script_pubkey,
        coin_value,
    )
    .map_err(err("input"))?;
    let t_hash = *pre.signature_hash(&SignableInput::Transparent(t_input)).map_err(err("sighash"))?.as_ref();
    let s_hash = *pre.signature_hash(&SignableInput::Shielded).map_err(err("sighash"))?.as_ref();

    let sk = k256::ecdsa::SigningKey::from_slice(&arr32(&req.secret_key, "secret key")?).map_err(err("secret key"))?;
    let sig: k256::ecdsa::Signature = {
        use k256::ecdsa::signature::hazmat::PrehashSigner;
        sk.sign_prehash(&t_hash).map_err(err("sign"))?
    };
    let sig = sig.normalize_s().unwrap_or(sig);
    let mut der = sig.to_der().as_bytes().to_vec();
    der.push(0x01);

    let mut script_sig = vec![];
    push(&mut script_sig, &der);
    push(&mut script_sig, sk.verifying_key().to_encoded_point(true).as_bytes());
    match &req.preimage {
        Some(p) => {
            push(&mut script_sig, &arr32(p, "preimage")?);
            script_sig.push(0x51);
        }
        None => script_sig.push(0x00),
    }
    push(&mut script_sig, &redeem);

    let proven = pre
        .tx()
        .ironwood_bundle()
        .cloned()
        .expect("just built")
        .create_proof(proving_key(), &mut rng)
        .map_err(err("proof"))?
        .apply_signatures(&mut rng, s_hash, &[])
        .map_err(err("shielded signature"))?;
    let signed_in = TxIn::<TAuthorized>::from_parts(outpoint, script_from(script_sig), SEQUENCE_LOCKTIME_ENABLED);
    let final_tx = TransactionData::<TxAuthorized>::from_parts_v6(
        branch,
        req.lock_time,
        expiry,
        Some(TBundle::from_parts(vec![signed_in], vec![], vec![], vec![], TAuthorized)),
        None,
        None,
        Some(proven),
    )
    .freeze()
    .map_err(err("freeze"))?;
    let mut raw = vec![];
    final_tx.write(&mut raw).map_err(err("serialize"))?;
    Ok(SpendResult { txid: final_tx.txid().to_string(), bytes: raw.len(), hex: hex::encode(raw), value: out_value, fee: req.fee, actions })
}

#[derive(Serialize)]
pub struct Received {
    pub txid: String,
    pub action: usize,
    pub value: u64,
    pub address: String,
    pub memo: String,
}

fn describe(net: &Network, txid: String, action: usize, value: u64, addr: orchard::Address, memo: [u8; 512]) -> Received {
    let ua = zcash_keys::address::UnifiedAddress::from_receivers(Some(addr), None, None, None).map(|u| u.encode(net)).unwrap_or_default();
    let text = if memo[0] <= 0xf4 {
        String::from_utf8_lossy(&memo).trim_end_matches('\0').to_string()
    } else {
        String::new()
    };
    Received { txid, action, value, address: ua, memo: text }
}

fn parse_tx(tx_hex: &str) -> Res<Transaction> {
    let raw = hex::decode(tx_hex).map_err(err("transaction"))?;
    Transaction::read(&raw[..], BranchId::Nu8).map_err(err("transaction"))
}

pub fn open_with_ovk(net: &str, tx_hex: &str, ovk: &str) -> Res<Vec<Received>> {
    let net = network(net)?;
    let tx = parse_tx(tx_hex)?;
    let key = OutgoingViewingKey::from(arr32(ovk, "ovk")?);
    Ok(tx
        .ironwood_bundle()
        .map(|b| {
            b.recover_outputs_with_ovks(&[key])
                .into_iter()
                .map(|(i, _, note, addr, memo)| describe(&net, tx.txid().to_string(), i, note.value().inner(), addr, memo))
                .collect()
        })
        .unwrap_or_default())
}

pub fn open_with_ufvk(net: &str, tx_hex: &str, ufvk: &str) -> Res<Vec<Received>> {
    let net = network(net)?;
    let tx = parse_tx(tx_hex)?;
    let fvk = UnifiedFullViewingKey::decode(&net, ufvk).map_err(err("viewing key"))?;
    let ivk = fvk.orchard().ok_or("viewing key has no shielded component")?.to_ivk(Scope::External);
    let Some(b) = tx.ironwood_bundle() else { return Ok(vec![]) };
    Ok((0..b.actions().len())
        .filter_map(|i| {
            b.decrypt_output_with_key(i, &ivk)
                .map(|(note, addr, memo)| describe(&net, tx.txid().to_string(), i, note.value().inner(), addr, memo))
        })
        .collect())
}

#[derive(Serialize)]
pub struct DemoAccount {
    pub address: String,
    pub ufvk: String,
}

/// ZIP 32 account 0 of a BIP 39 seed. A wallet restored from the same words finds these funds; it may
/// show a different unified address because it adds receivers for other pools.
pub fn account(net: &str, seed_hex: &str) -> Res<DemoAccount> {
    let net = network(net)?;
    let seed = hex::decode(seed_hex).map_err(err("seed"))?;
    if seed.len() < 32 {
        return Err("seed is too short".into());
    }
    let usk = UnifiedSpendingKey::from_seed(&net, &seed, zip32::AccountId::ZERO).map_err(err("seed"))?;
    let ufvk = usk.to_unified_full_viewing_key();
    let (ua, _) = ufvk.default_address(UnifiedAddressRequest::AllAvailableKeys).map_err(err("address"))?;
    Ok(DemoAccount { address: ua.encode(&net), ufvk: ufvk.encode(&net).map_err(err("viewing key"))? })
}

fn js<T: Serialize>(r: Res<T>) -> Result<String, JsError> {
    r.map(|v| serde_json::to_string(&v).expect("serializable")).map_err(|e| JsError::new(&e))
}

#[wasm_bindgen(js_name = prepare)]
pub fn js_prepare() {
    proving_key();
}

#[wasm_bindgen(js_name = checkAddress)]
pub fn js_check_address(net: &str, addr: &str) -> Result<(), JsError> {
    network(net).and_then(|n| orchard_receiver(&n, addr)).map(|_| ()).map_err(|e| JsError::new(&e))
}

/// The shielded receiver alone, so that two encodings of one destination can be compared.
#[wasm_bindgen(js_name = shieldedReceiver)]
pub fn js_shielded_receiver(net: &str, addr: &str) -> Result<String, JsError> {
    network(net)
        .and_then(|n| {
            let ua = zcash_keys::address::UnifiedAddress::from_receivers(Some(orchard_receiver(&n, addr)?), None, None, None);
            ua.map(|u| u.encode(&n)).ok_or_else(|| "cannot encode".into())
        })
        .map_err(|e| JsError::new(&e))
}

#[wasm_bindgen(js_name = spendHtlc)]
pub fn js_spend(request: &str) -> Result<String, JsError> {
    js(serde_json::from_str(request).map_err(err("request")).and_then(|r| spend_htlc(&r)))
}

#[wasm_bindgen(js_name = openWithOvk)]
pub fn js_open_ovk(net: &str, tx: &str, ovk: &str) -> Result<String, JsError> {
    js(open_with_ovk(net, tx, ovk))
}

#[wasm_bindgen(js_name = openWithViewingKey)]
pub fn js_open_ufvk(net: &str, tx: &str, ufvk: &str) -> Result<String, JsError> {
    js(open_with_ufvk(net, tx, ufvk))
}

#[wasm_bindgen(js_name = account)]
pub fn js_account(net: &str, seed: &str) -> Result<String, JsError> {
    js(account(net, seed))
}

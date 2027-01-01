// Transparent half of the Zcash leg: the hash-time-locked script, v5 (ZIP 244) transactions that fund
// or refund it, and a small lightwalletd gRPC-Web client that works in browsers, Workers and Node.
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { hex, unhex, concat, utf8, reversed, u32le, u64le, same } from './bytes.js';

const P2PKH = Uint8Array.of(0x1d, 0x25), P2SH = Uint8Array.of(0x1c, 0xba); // testnet and regtest only
const V5 = 0x80000005, V5_GROUP = 0x26a7270a, SEQ = 0xfffffffe;
export const MARGINAL_FEE = 1000;

export const hash160 = b => ripemd160(sha256(b));
export const pubkey = sk => secp256k1.getPublicKey(sk, true);

const A58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58check(body) {
  const b = concat(body, sha256(sha256(body)).slice(0, 4));
  let n = BigInt('0x' + hex(b)), s = '';
  while (n > 0n) { s = A58[Number(n % 58n)] + s; n /= 58n; }
  for (const x of b) { if (x) break; s = '1' + s; }
  return s;
}
export const addressOfKey = pk => b58check(concat(P2PKH, hash160(pk)));
export const addressOfScript = script => b58check(concat(P2SH, hash160(script)));
export const payToKeyHash = h => concat(Uint8Array.of(0x76, 0xa9, 0x14), h, Uint8Array.of(0x88, 0xac));
export const payToScript = s => concat(Uint8Array.of(0xa9, 0x14), hash160(s), Uint8Array.of(0x87));

function scriptNum(n) {
  const out = []; for (let v = n; v > 0; v = Math.floor(v / 256)) out.push(v % 256);
  if (out.at(-1) & 0x80) out.push(0);
  return Uint8Array.from(out);
}
const push = d => d.length < 76 ? concat(Uint8Array.of(d.length), d) : concat(Uint8Array.of(0x4c, d.length), d);

/**
 * IF: the claimer shows a 32-byte preimage of `hashlock`. ELSE: the funder takes it back after `timelock`.
 *
 * OP_SIZE 32 is load-bearing. The BNB Chain vault takes a bytes32 secret, so without it someone could
 * open the ZEC with a preimage of another length that the vault can never accept.
 */
export function htlcScript({ hashlock, claimHash, refundHash, timelock }) {
  if (hashlock.length !== 32 || claimHash.length !== 20 || refundHash.length !== 20) throw new Error('Bad script terms');
  if (!(timelock >= 500000000 && timelock < 2 ** 32)) throw new Error('Timelock must be a unix time');
  return concat(
    Uint8Array.of(0x63, 0x82, 0x01, 0x20, 0x88, 0xa8), push(hashlock), Uint8Array.of(0x88, 0x76, 0xa9), push(claimHash),
    Uint8Array.of(0x67), push(scriptNum(timelock)), Uint8Array.of(0xb1, 0x75, 0x76, 0xa9), push(refundHash),
    Uint8Array.of(0x68, 0x88, 0xac));
}

const H = (person, ...d) => blake2b(concat(...d), { dkLen: 32, personalization: typeof person === 'string' ? utf8(person) : person });
const compact = n => n < 253 ? Uint8Array.of(n) : concat(Uint8Array.of(0xfd), Uint8Array.of(n & 255, n >> 8));
const outpoint = i => concat(reversed(unhex(i.txid)), u32le(i.vout));
const outBytes = o => concat(u64le(o.value), compact(o.script.length), o.script);

/** inputs: {txid, vout, value, script, key, redeem?, timelock?}  outputs: {value, script} */
export function buildTx({ branch, inputs, outputs, lockTime = 0, expiry = 0 }) {
  const br = u32le(branch >>> 0), seq = concat(...inputs.map(() => u32le(SEQ)));
  const header = concat(u32le(V5), u32le(V5_GROUP), br, u32le(lockTime), u32le(expiry));
  const headerD = H('ZTxIdHeadersHash', header), prevD = H('ZTxIdPrevoutHash', ...inputs.map(outpoint));
  const seqD = H('ZTxIdSequencHash', seq), outD = H('ZTxIdOutputsHash', ...outputs.map(outBytes));
  const none = [H('ZTxIdSaplingHash'), H('ZTxIdOrchardHash')], person = concat(utf8('ZcashTxHash_'), br);
  const amounts = H('ZTxTrAmountsHash', ...inputs.map(i => u64le(i.value)));
  const scripts = H('ZTxTrScriptsHash', ...inputs.map(i => concat(compact(i.script.length), i.script)));
  const vin = inputs.map(i => {
    const one = H('Zcash___TxInHash', outpoint(i), u64le(i.value), compact(i.script.length), i.script, u32le(SEQ));
    const digest = H(person, headerD, H('ZTxIdTranspaHash', Uint8Array.of(1), prevD, amounts, scripts, seqD, outD, one), ...none);
    const sig = concat(secp256k1.sign(digest, i.key, { prehash: false, format: 'der', lowS: true }), Uint8Array.of(1));
    const unlock = i.redeem ? concat(push(sig), push(pubkey(i.key)), i.preimage ? concat(push(i.preimage), Uint8Array.of(0x51)) : Uint8Array.of(0), push(i.redeem))
      : concat(push(sig), push(pubkey(i.key)));
    return concat(outpoint(i), compact(unlock.length), unlock, u32le(SEQ));
  });
  const raw = concat(header, compact(inputs.length), ...vin, compact(outputs.length), ...outputs.map(outBytes), Uint8Array.of(0, 0, 0));
  const txid = H(person, headerD, H('ZTxIdTranspaHash', prevD, seqD, outD), ...none);
  return { hex: hex(raw), txid: hex(reversed(txid)) };
}

/** Read inputs and outputs of a v5 or v6 transaction; both share this prefix. */
/** Reads hex or the raw bytes. A shielded transaction is large, and turning it into hex costs more than reading it. */
export function readTransparent(tx) {
  const b = typeof tx === 'string' ? unhex(tx) : tx, dv = new DataView(b.buffer); let o = 0;
  const u32 = () => { const v = dv.getUint32(o, true); o += 4; return v; };
  const take = n => { if (o + n > b.length) throw new Error('Truncated transaction'); const s = b.slice(o, o + n); o += n; return s; };
  const size = () => { const n = b[o++]; if (n < 253) return n; if (n === 253) { const v = dv.getUint16(o, true); o += 2; return v; } throw new Error('Oversized transaction'); };
  const version = u32() & 0x7fffffff; if (version !== 5 && version !== 6) throw new Error('Unsupported transaction version ' + version);
  o += 8; const lockTime = u32(), expiry = u32();
  const inputs = Array.from({ length: size() }, () => { const txid = hex(reversed(take(32))), vout = u32(), script = take(size()); u32(); return { txid, vout, script }; });
  const outputs = Array.from({ length: size() }, () => { const value = Number(dv.getBigUint64(o, true)); o += 8; return { value, script: take(size()) }; });
  return { version, lockTime, expiry, inputs, outputs };
}

/** The secret, if this transaction opened the given HTLC with it. */
export function secretFromClaim(tx, redeem) {
  for (const { script } of readTransparent(tx).inputs) {
    const items = []; let o = 0;
    while (o < script.length) { const op = script[o++]; if (op > 0 && op < 76) { items.push(script.slice(o, o + op)); o += op; } else if (op === 0x4c) { const n = script[o++]; items.push(script.slice(o, o + n)); o += n; } else items.push(op); }
    if (items.length === 5 && items[4] instanceof Uint8Array && same(items[4], redeem) && items[3] === 0x51 && items[2].length === 32) return items[2];
  }
  return null;
}

// ---- lightwalletd over gRPC-Web ----
const varint = n => { const out = []; let v = BigInt(n); do { let x = Number(v & 127n); v >>= 7n; if (v) x |= 128; out.push(x); } while (v); return Uint8Array.from(out); };
const field = (n, v) => v instanceof Uint8Array ? concat(varint(n << 3 | 2), varint(v.length), v) : concat(varint(n << 3), varint(v));
export function decode(b) {
  const out = {}; let o = 0;
  const vi = () => { let v = 0n, s = 0n, x; do { x = b[o++]; if (x === undefined) throw new Error('Bad response'); v |= BigInt(x & 127) << s; s += 7n; } while (x & 128); return v; };
  while (o < b.length) {
    const tag = Number(vi()), n = tag >> 3, w = tag & 7; let v;
    if (w === 0) v = vi(); else if (w === 2) { const l = Number(vi()); v = b.slice(o, o + l); o += l; } else throw new Error('Bad response');
    (out[n] ||= []).push(v);
  }
  return out;
}
export const encode = o => concat(...Object.entries(o).flatMap(([n, v]) => [].concat(v).map(x => field(+n, x))));
const num = v => Number(v?.[0] ?? 0n), str = v => v ? new TextDecoder().decode(v[0]) : '';

export class Lightwalletd {
  constructor(url, fetcher = (...a) => fetch(...a)) { this.url = url.replace(/\/$/, ''); this.fetch = fetcher; }
  async call(method, body) {
    const frame = concat(Uint8Array.of(0, body.length >>> 24, body.length >>> 16 & 255, body.length >>> 8 & 255, body.length & 255), body);
    const r = await this.fetch(this.url + '/cash.z.wallet.sdk.rpc.CompactTxStreamer/' + method, { method: 'POST', body: frame, headers: { 'content-type': 'application/grpc-web+proto', 'x-grpc-web': '1' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('Zcash node answered ' + r.status);
    let status = r.headers.get('grpc-status'), message = r.headers.get('grpc-message');
    const b = new Uint8Array(await r.arrayBuffer()), out = [];
    for (let o = 0; o + 5 <= b.length;) {
      const len = new DataView(b.buffer).getUint32(o + 1), part = b.slice(o + 5, o + 5 + len); o += 5 + len;
      if (b[o - 5 - len] & 128) { const t = new TextDecoder().decode(part); status = /grpc-status:\s*(\d+)/i.exec(t)?.[1] ?? status; message = /grpc-message:\s*(.*)/i.exec(t)?.[1]?.trim() ?? message; }
      else out.push(part);
    }
    if (status && status !== '0') throw Object.assign(new Error('Zcash node: ' + decodeURIComponent(message || 'error ' + status)), { grpc: +status });
    return out;
  }
  async info() { const m = decode((await this.call('GetLightdInfo', new Uint8Array()))[0]); return { chain: str(m[4]), branch: str(m[6]), height: num(m[7]) }; }
  async utxos(address) {
    const [r] = await this.call('GetAddressUtxos', encode({ 1: utf8(address) }));
    return (decode(r || new Uint8Array())[1] || []).map(decode).map(u => ({ txid: hex(reversed(u[1][0])), vout: num(u[2]), script: u[3][0], value: num(u[4]), height: num(u[5]) }));
  }
  /** height is 0 while the transaction is only in the mempool; null when the node has never seen it. */
  async tx(txid) {
    try { const m = decode((await this.call('GetTransaction', encode({ 3: reversed(unhex(txid)) })))[0]); const h = m[2]?.[0] ?? 0n; return { raw: m[1][0], hex: hex(m[1][0]), height: h > 0xffffffffn ? 0 : Number(h) }; }
    catch (e) { if (e.grpc) return null; throw e; }
  }
  async addressTxs(address, start, end) {
    return (await this.call('GetTaddressTransactions', encode({ 1: utf8(address), 2: encode({ 1: encode({ 1: start }), 2: encode({ 1: end }) }) }))).map(decode).map(m => ({ raw: m[1][0], hex: hex(m[1][0]), height: num(m[2]) }));
  }
  async send(txHex) {
    const m = decode((await this.call('SendTransaction', encode({ 1: unhex(txHex) })))[0] || new Uint8Array());
    if (num(m[1])) throw new Error('Zcash node rejected the transaction: ' + str(m[2]));
  }
}

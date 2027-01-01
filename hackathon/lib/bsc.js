// BNB Chain half: vault calls, salted commitments and transaction signing, without an ABI library.
import { keccak_256 } from '@noble/hashes/sha3.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { hex, unhex, concat, utf8 } from './bytes.js';

export const CHAIN_ID = 97;
export const STATUS = ['none', 'locked', 'claimed', 'refunded'];
const pad = b => { const o = new Uint8Array(32); o.set(b, 32 - b.length); return o; };
export const word = v => typeof v === 'bigint' || typeof v === 'number' ? pad(unhex(BigInt(v).toString(16).padStart(64, '0'))) : pad(typeof v === 'string' ? unhex(v) : v);
const selector = sig => keccak_256(utf8(sig)).slice(0, 4);
const call = (sig, ...words) => '0x' + hex(concat(selector(sig), ...words.map(word)));
const TERMS = '(uint256,bytes32,bytes32,bytes32,bytes32,uint64)';
const termWords = t => [BigInt(t.amount), t.hashlock, t.claimCommit, t.refundCommit, t.deliveryCommit, t.timelock];

export const lockData = t => call('lock(bytes32,bytes32,bytes32,bytes32,uint64)', ...termWords(t).slice(1));
export const claimData = (t, secret, to, salt) => call(`claim(${TERMS},bytes32,address,bytes32)`, ...termWords(t), secret, to, salt);
export const refundData = (t, to, salt) => call(`refund(${TERMS},address,bytes32)`, ...termWords(t), to, salt);
export const swapId = (vault, t, chainId = CHAIN_ID) => '0x' + hex(keccak_256(concat(word(chainId), word(vault), ...termWords(t).map(word))));
export const commitTo = (account, salt) => '0x' + hex(keccak_256(concat(word(account), word(salt))));
export function commitToZcash(address, salt) {
  const s = utf8(address), padded = new Uint8Array(Math.ceil(s.length / 32) * 32); padded.set(s);
  return '0x' + hex(keccak_256(concat(keccak_256(utf8('ZecRoute.ZcashDelivery.v1')), word(96), word(salt), word(s.length), padded)));
}
export const addressOf = key => '0x' + hex(keccak_256(secp256k1.getPublicKey(key, false).slice(1)).slice(12));

const rlpLen = (n, base) => { if (n < 56) return Uint8Array.of(base + n); const l = unhex(n.toString(16).padStart(n > 255 ? 4 : 2, '0')); return concat(Uint8Array.of(base + 55 + l.length), l); };
const rlp = v => Array.isArray(v) ? (b => concat(rlpLen(b.length, 0xc0), b))(concat(...v.map(rlp))) : v.length === 1 && v[0] < 128 ? v : concat(rlpLen(v.length, 0x80), v);
const int = n => { const h = BigInt(n).toString(16); return h === '0' ? new Uint8Array() : unhex(h.length % 2 ? '0' + h : h); };
export function signTx({ key, nonce, gasPrice, gas, to, value = 0n, data = '0x' }, chainId = CHAIN_ID) {
  const body = [int(nonce), int(gasPrice), int(gas), unhex(to), int(value), unhex(data)];
  const sig = secp256k1.sign(keccak_256(rlp([...body, int(chainId), int(0), int(0)])), key, { prehash: false, format: 'recovered', lowS: true });
  const trim = b => int('0x' + hex(b));
  const raw = rlp([...body, int(chainId * 2 + 35 + sig[0]), trim(sig.slice(1, 33)), trim(sig.slice(33, 65))]);
  return { hex: '0x' + hex(raw), txid: '0x' + hex(keccak_256(raw)) };
}

export class Bsc {
  constructor(url, vault, fetcher = (...a) => fetch(...a)) { this.url = url; this.vault = vault; this.fetch = fetcher; }
  async rpc(method, ...params) {
    const r = await this.fetch(this.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('BNB Chain node answered ' + r.status);
    const j = await r.json(); if (j.error) throw new Error('BNB Chain node: ' + j.error.message);
    return j.result;
  }
  /** Status as of `confirmations` blocks ago, so a shallow reorg cannot undo what was acted on. */
  async status(id, confirmations = 0) {
    const tag = confirmations ? '0x' + Math.max(0, Number(await this.rpc('eth_blockNumber')) - confirmations).toString(16) : 'latest';
    const r = await this.rpc('eth_call', { to: this.vault, data: call('statusOf(bytes32)', id) }, tag);
    return r === '0x' ? 'none' : STATUS[Number(r)];
  }
  receipt(txid) { return this.rpc('eth_getTransactionReceipt', txid); }
  balance(address) { return this.rpc('eth_getBalance', address, 'latest').then(BigInt); }
}

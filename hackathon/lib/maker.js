// The counterparty. It sends ZEC only after it sees BNB locked under the same hash, and is paid only
// by using the secret the user reveals on Zcash. Each step is persisted before it is broadcast, so a
// crash or a repeated call resends the same transaction instead of paying twice.
import { sha256 } from '@noble/hashes/sha2.js';
import { hex, unhex, random } from './bytes.js';
import { Lightwalletd, addressOfKey, addressOfScript, buildTx, hash160, payToKeyHash, payToScript, pubkey, secretFromClaim, MARGINAL_FEE } from './zcash.js';
import { Bsc, addressOf, claimData, commitTo, signTx, swapId } from './bsc.js';
import { LIMITS, redeemScript } from './swap.js';

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS private_orders(id TEXT PRIMARY KEY, status TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL, lease INTEGER NOT NULL DEFAULT 0,
    hashlock TEXT NOT NULL UNIQUE, swap_id TEXT NOT NULL, amount TEXT NOT NULL, claim_commit TEXT NOT NULL, claim_salt TEXT NOT NULL, refund_commit TEXT NOT NULL, delivery_commit TEXT NOT NULL, bnb_timelock INTEGER NOT NULL,
    zec_value INTEGER NOT NULL, user_hash TEXT NOT NULL, zec_timelock INTEGER, zec_txid TEXT, zec_hex TEXT, zec_height INTEGER,
    claim_txid TEXT, secret TEXT, bnb_txid TEXT, bnb_hex TEXT, bnb_nonce INTEGER, refund_txid TEXT, refund_hex TEXT, note TEXT)`,
  'CREATE INDEX IF NOT EXISTS private_open ON private_orders(status, updated)',
  'CREATE TABLE IF NOT EXISTS private_coins(outpoint TEXT PRIMARY KEY, order_id TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS private_leases(name TEXT PRIMARY KEY, until INTEGER NOT NULL)'
];
const OPEN = ['quoted', 'bnb_locked', 'zec_sent', 'zec_locked', 'secret_seen', 'zec_refunding'];
const now = () => Math.floor(Date.now() / 1000);
const bad = m => Object.assign(new Error(m), { status: 400 });
const COIN = 1e8;

export function config(env) {
  for (const k of ['BSC_RPC', 'ZEC_LWD', 'VAULT_ADDRESS', 'MAKER_BSC_KEY', 'MAKER_ZEC_KEY']) if (!env[k] || /^(0x0*|REPLACE.*)$/.test(env[k])) throw Object.assign(new Error('The demo is not configured yet: ' + k + ' is missing'), { status: 503 });
  return { amounts: (env.PRIVATE_AMOUNTS || '0.0001,0.0002,0.0005').split(','), rate: +(env.PRIVATE_RATE || 2), bnbConf: +(env.BNB_CONFIRMATIONS || 3), zecConf: +(env.ZEC_CONFIRMATIONS || 2), vault: env.VAULT_ADDRESS.toLowerCase(), bscRpc: env.BSC_RPC, lwd: env.ZEC_LWD };
}
export const toWei = s => { const [a, b = ''] = s.split('.'); return (BigInt(a) * 10n ** 18n + BigInt(b.padEnd(18, '0'))).toString(); };

export class Maker {
  constructor(env) {
    this.cfg = config(env); this.db = env.DB;
    this.bscKey = unhex(env.MAKER_BSC_KEY); this.zecKey = unhex(env.MAKER_ZEC_KEY);
    this.bsc = new Bsc(this.cfg.bscRpc, this.cfg.vault); this.lwd = new Lightwalletd(this.cfg.lwd);
  }
  get bscAddress() { return this.bscAccount ||= addressOf(this.bscKey); }
  get zecHash() { return this.zecAccount ||= hash160(pubkey(this.zecKey)); }
  q(sql, ...a) { return this.db.prepare(sql).bind(...a); }
  get(id) { return this.q('SELECT * FROM private_orders WHERE id=?', id).first(); }
  async set(o, fields) {
    const k = Object.keys(fields);
    await this.q(`UPDATE private_orders SET ${k.map(x => x + '=?').join(',')}, updated=? WHERE id=?`, ...Object.values(fields), now(), o.id).run();
    return Object.assign(o, fields);
  }

  async quote({ amount, hashlock, claimHash, refundCommit, deliveryCommit }) {
    if (!this.cfg.amounts.includes(amount)) throw bad('Choose one of the listed amounts');
    for (const v of [hashlock, refundCommit, deliveryCommit]) if (!/^0x[0-9a-f]{64}$/.test(v || '')) throw bad('Bad commitment');
    if (!/^[0-9a-f]{40}$/.test(claimHash || '')) throw bad('Bad claim key');
    const id = hex(random(16)), salt = '0x' + hex(random(32)), wei = toWei(amount), t = now();
    const terms = { amount: wei, hashlock, claimCommit: commitTo(this.bscAddress, salt), refundCommit, deliveryCommit, timelock: t + LIMITS.bnbLock };
    try {
      await this.q(`INSERT INTO private_orders(id,status,created,updated,hashlock,swap_id,amount,claim_commit,claim_salt,refund_commit,delivery_commit,bnb_timelock,zec_value,user_hash) VALUES(?,'quoted',?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, t, t, hashlock, swapId(this.cfg.vault, terms), wei, terms.claimCommit, salt, refundCommit, deliveryCommit, terms.timelock, Math.round(+amount * this.cfg.rate * COIN), claimHash).run();
    } catch (e) { if (/UNIQUE/i.test(e.message)) throw bad('This secret was already used. Start a new swap'); throw e; }
    return this.view(await this.get(id));
  }

  view(o) {
    return {
      id: o.id, status: o.status, note: o.note || undefined, vault: this.cfg.vault, swapId: o.swap_id,
      terms: { amount: o.amount, hashlock: o.hashlock, claimCommit: o.claim_commit, refundCommit: o.refund_commit, deliveryCommit: o.delivery_commit, timelock: o.bnb_timelock },
      zecValue: o.zec_value, claimHash: o.user_hash, makerHash: hex(this.zecHash), zecTimelock: o.zec_timelock, zecTxid: o.zec_txid, claimTxid: o.claim_txid, bnbTxid: o.bnb_txid, refundTxid: o.refund_txid
    };
  }

  async lease(name, seconds) { const t = now(); return !!(await this.q('INSERT INTO private_leases(name,until) VALUES(?1,?2) ON CONFLICT(name) DO UPDATE SET until=?2 WHERE until<=?3 RETURNING name', name, t + seconds, t).first()); }
  release(name) { return this.q('DELETE FROM private_leases WHERE name=?', name).run(); }

  /** Move one order forward by at most one step. Safe to call at any time and from many places. */
  async advance(id, hint) {
    if (!await this.lease('order:' + id, 45)) return this.get(id);
    try {
      const o = await this.get(id); if (!o || !OPEN.includes(o.status)) return o;
      return await this[o.status](o, hint) || o;
    } finally { await this.release('order:' + id); }
  }
  async tick(limit = 10) {
    const { results } = await this.q(`SELECT id FROM private_orders WHERE status IN (${OPEN.map(s => `'${s}'`).join(',')}) ORDER BY updated LIMIT ?`, limit).all();
    const out = [];
    for (const { id } of results) { await this.q('UPDATE private_orders SET updated=? WHERE id=?', now(), id).run(); try { out.push([id, (await this.advance(id)).status]); } catch (e) { out.push([id, 'error: ' + e.message]); } }
    return out;
  }

  async quoted(o) {
    const s = await this.bsc.status(o.swap_id, this.cfg.bnbConf);
    if (s === 'locked') return this.set(o, { status: 'bnb_locked' });
    if (now() > o.bnb_timelock) return this.set(o, { status: 'expired' });
  }

  async bnb_locked(o) {
    const zecTimelock = now() + LIMITS.zecLock;
    if (o.bnb_timelock - zecTimelock < LIMITS.margin) return this.set(o, { status: 'too_late', note: 'The BNB arrived too late for a safe swap. It can be refunded after the time lock.' });
    // One payment is built at a time so that two orders can never pick the same coins.
    if (!await this.lease('zec-wallet', 45)) return o;
    try {
      const tip = await this.lwd.info(), used = new Set((await this.q('SELECT outpoint FROM private_coins').all()).results.map(r => r.outpoint));
      const free = (await this.lwd.utxos(addressOfKey(pubkey(this.zecKey)))).filter(c => !used.has(c.txid + ':' + c.vout)).sort((a, b) => a.height - b.height || b.value - a.value);
      const redeem = redeemScript({ terms: { hashlock: o.hashlock }, claimHash: o.user_hash, makerHash: hex(this.zecHash), zecTimelock });
      const pick = []; let sum = 0;
      for (const c of free) { if (sum >= o.zec_value + this.fee(pick.length, 3)) break; pick.push(c); sum += c.value; }
      const fee = this.fee(pick.length, 3), change = sum - o.zec_value - fee;
      if (!pick.length || change < 0) return this.set(o, { note: 'Waiting for the counterparty to have confirmed testnet ZEC available.' });
      // Two change coins keep the next orders from waiting on this payment to confirm.
      const back = payToKeyHash(this.zecHash), parts = change > 4 * o.zec_value ? [change >> 1, change - (change >> 1)] : change > 5000 ? [change] : [];
      const tx = buildTx({ branch: parseInt(tip.branch, 16), inputs: pick.map(c => ({ ...c, key: this.zecKey })), outputs: [{ value: o.zec_value, script: payToScript(redeem) }, ...parts.map(value => ({ value, script: back }))] });
      await this.db.batch([
        ...pick.map(c => this.q('INSERT INTO private_coins(outpoint,order_id) VALUES(?,?)', c.txid + ':' + c.vout, o.id)),
        this.q("UPDATE private_orders SET status='zec_sent', note=NULL, zec_timelock=?, zec_txid=?, zec_hex=?, zec_height=?, updated=? WHERE id=?", zecTimelock, tx.txid, tx.hex, tip.height, now(), o.id)
      ]);
      await this.lwd.send(tx.hex).catch(e => console.log('zec broadcast', e.message));
      return this.get(o.id);
    } finally { await this.release('zec-wallet'); }
  }
  fee(inputs, outputs) { return MARGINAL_FEE * Math.max(2, inputs, outputs + 1); }

  async zec_sent(o) {
    const [t, tip] = [await this.lwd.tx(o.zec_txid), await this.lwd.info()];
    if (!t) await this.lwd.send(o.zec_hex).catch(e => console.log('zec rebroadcast', e.message));
    else if (t.height && tip.height - t.height + 1 >= this.cfg.zecConf) return this.set(o, { status: 'zec_locked' });
  }

  script(o) { return redeemScript({ terms: { hashlock: o.hashlock }, claimHash: o.user_hash, makerHash: hex(this.zecHash), zecTimelock: o.zec_timelock }); }
  async findSecret(o, hint) {
    const redeem = this.script(o), tip = await this.lwd.info();
    const seen = hint && /^[0-9a-f]{64}$/.test(hint) ? [{ ...(await this.lwd.tx(hint)), txid: hint }] : [];
    for (const list of [async () => seen, () => this.lwd.addressTxs(addressOfScript(redeem), o.zec_height, tip.height)]) for (const t of await list()) {
      const secret = t.raw && secretFromClaim(t.raw, redeem);
      if (secret && hex(sha256(secret)) === o.hashlock.slice(2)) return { secret: hex(secret), txid: t.txid };
    }
    return null;
  }
  async zec_locked(o, hint) {
    const found = await this.findSecret(o, hint);
    if (found) return this.set(o, { status: 'secret_seen', secret: found.secret, claim_txid: found.txid || o.claim_txid });
    if (now() > o.zec_timelock + LIMITS.zecRefundGrace) return this.refundZec(o);
  }
  async refundZec(o) {
    const redeem = this.script(o), [coin] = await this.lwd.utxos(addressOfScript(redeem)); if (!coin) return o;
    const tip = await this.lwd.info(), tx = buildTx({ branch: parseInt(tip.branch, 16), lockTime: o.zec_timelock, inputs: [{ ...coin, key: this.zecKey, redeem }], outputs: [{ value: coin.value - this.fee(2, 1), script: payToKeyHash(this.zecHash) }] });
    await this.set(o, { status: 'zec_refunding', refund_txid: tx.txid, refund_hex: tx.hex });
    await this.lwd.send(tx.hex).catch(e => console.log('zec refund', e.message));
    return o;
  }
  async zec_refunding(o, hint) {
    const found = await this.findSecret(o, hint);
    if (found) return this.set(o, { status: 'secret_seen', secret: found.secret, claim_txid: found.txid || o.claim_txid });
    const t = await this.lwd.tx(o.refund_txid);
    if (t?.height) return this.set(o, { status: 'zec_refunded', note: 'The ZEC was not claimed in time. The BNB can be refunded after the time lock.' });
    if (!t) await this.lwd.send(o.refund_hex).catch(e => console.log('zec refund', e.message));
  }

  async secret_seen(o) {
    const s = await this.bsc.status(o.swap_id);
    if (s === 'claimed') { const r = o.bnb_txid && await this.bsc.receipt(o.bnb_txid); return this.set(o, { status: 'settled', bnb_txid: r ? o.bnb_txid : null }); }
    if (s !== 'locked') return this.set(o, { status: 'lost', note: 'The BNB was refunded before the counterparty claimed it.' });
    if (!await this.lease('bsc-wallet', 30)) return o;
    try {
      const nonce = Number(await this.bsc.rpc('eth_getTransactionCount', this.bscAddress, 'latest'));
      if (o.bnb_hex && o.bnb_nonce >= nonce && now() - o.updated < 60) { await this.bsc.rpc('eth_sendRawTransaction', o.bnb_hex).catch(() => {}); return o; }
      const price = BigInt(await this.bsc.rpc('eth_gasPrice')), terms = this.view(o).terms;
      const tx = signTx({ key: this.bscKey, nonce, gasPrice: price * 5n / 4n + 1n, gas: 150000, to: this.cfg.vault, data: claimData(terms, o.secret, this.bscAddress, o.claim_salt) });
      await this.set(o, { bnb_hex: tx.hex, bnb_txid: tx.txid, bnb_nonce: nonce });
      await this.bsc.rpc('eth_sendRawTransaction', tx.hex).catch(e => console.log('bnb claim', e.message));
      return o;
    } finally { await this.release('bsc-wallet'); }
  }
}

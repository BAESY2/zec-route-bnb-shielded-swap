// The counterparty's money is at stake on every retry, race and timeout, so those are what this covers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { start, deployVault, ANVIL_KEYS, sleep } from '../scripts/localnet.mjs';
import { d1 } from '../scripts/d1.mjs';
import { Maker, SCHEMA } from '../lib/maker.js';
import { LIMITS, checkQuote, checkZecLock, userCommitments, userKeys } from '../lib/swap.js';
import * as B from '../lib/bsc.js';
import { addressOfKey, pubkey } from '../lib/zcash.js';
import { hex, unhex, random } from '../lib/bytes.js';
import * as prover from '../public/private/prover.js';

prover.initSync({ module: fs.readFileSync(new URL('../public/private/prover_bg.wasm', import.meta.url)) });
const zecKey = random(32), net = await start({ makerZecKey: zecKey, coinbase: 120, ports: { zebra: 48232, lwd: 49067, anvil: 48545 } });
test.after(() => net.stop());
const vault = await deployVault(net.bscUrl), userKey = unhex(ANVIL_KEYS[1]), user = B.addressOf(userKey);
const address = JSON.parse(prover.account('test', hex(random(64)))).address;

const env = { DB: d1(), VAULT_ADDRESS: vault, BSC_RPC: net.bscUrl, ZEC_LWD: net.lwdUrl, MAKER_BSC_KEY: ANVIL_KEYS[2], MAKER_ZEC_KEY: hex(zecKey) };
for (const s of SCHEMA) await env.DB.prepare(s).run();
const maker = new Maker(env), chain = maker.bsc;
const send = async (data, value = 0n) => { const tx = B.signTx({ key: userKey, nonce: Number(await chain.rpc('eth_getTransactionCount', user, 'latest')), gasPrice: 2n * 10n ** 9n, gas: 300000, to: vault, value, data }); await chain.rpc('eth_sendRawTransaction', tx.hex); return chain.receipt(tx.txid); };
async function open(lock = true) {
  const seed = hex(random(32)), asked = userCommitments(userKeys(seed), user, address), order = await maker.quote({ amount: '0.0001', ...asked });
  checkQuote({ ...asked, amount: '100000000000000' }, order);
  if (lock) { assert.equal((await send(B.lockData(order.terms), BigInt(order.terms.amount))).status, '0x1'); await net.mineBsc(4); }
  return { seed, order };
}
const view = async id => maker.view(await maker.get(id));
const walk = async (id, want) => { for (let i = 0; i < 8; i++) { const o = await maker.advance(id); if (o.status === want) return o; await net.mineZec(); await net.mineBsc(); } assert.fail('stuck at ' + (await maker.get(id)).status + ', wanted ' + want); };
const claim = async (seed, order) => { const k = userKeys(seed), { coin, redeem, tip } = await checkZecLock(maker.lwd, order, 1); return JSON.parse(prover.spendHtlc(JSON.stringify({ network: 'test', branch_id: tip.branch, target_height: tip.height + 1, txid: coin.txid, vout: coin.vout, value: coin.value, redeem_script: hex(redeem), secret_key: hex(k.claimKey), preimage: hex(k.secret), recipient: address, fee: 5000, ovk: k.ovk }))); };

test('nothing is paid until BNB is locked', async () => {
  const { order } = await open(false);
  assert.equal((await maker.advance(order.id)).status, 'quoted'); assert.equal((await maker.get(order.id)).zec_txid, null);
});

test('many simultaneous calls pay once and settle once', async () => {
  const { seed, order } = await open(), before = await chain.balance(maker.bscAddress);
  for (let i = 0; i < 4; i++) await Promise.all(Array.from({ length: 6 }, () => maker.advance(order.id)));
  await walk(order.id, 'zec_locked');
  const { results } = await env.DB.prepare('SELECT order_id FROM private_coins').all(); assert.equal(results.filter(r => r.order_id === order.id).length, 1);
  const o = await view(order.id), tx = await claim(seed, o);
  await maker.lwd.send(tx.hex);
  assert.equal((await maker.advance(order.id, tx.txid)).status, 'secret_seen', 'a claim in the mempool is enough');
  await Promise.all(Array.from({ length: 5 }, () => maker.advance(order.id)));
  await walk(order.id, 'settled');
  assert.equal(await chain.status(order.swapId), 'claimed'); assert.ok(await chain.balance(maker.bscAddress) > before);
});

test('two orders at once never use the same coins', async () => {
  const [a, b] = [await open(), await open()];
  for (let i = 0; i < 3; i++) await Promise.all([maker.advance(a.order.id), maker.advance(b.order.id)]);
  const [x, y] = [await walk(a.order.id, 'zec_locked'), await walk(b.order.id, 'zec_locked')]; assert.notEqual(x.zec_txid, y.zec_txid);
});

test('a payment that was signed but not sent is sent again, not replaced', async () => {
  const { order } = await open(), real = maker.lwd.send.bind(maker.lwd);
  maker.lwd.send = async () => { throw new Error('network down'); };
  let o; for (let i = 0; i < 3; i++) o = await maker.advance(order.id);
  assert.equal(o.status, 'zec_sent'); const signed = o.zec_txid; assert.equal(await maker.lwd.tx(signed), null);
  maker.lwd.send = real;
  assert.equal((await walk(order.id, 'zec_locked')).zec_txid, signed);
});

test('an unclaimed swap returns both sides', async () => {
  const saved = { ...LIMITS };
  LIMITS.zecLock = 6; LIMITS.zecRefundGrace = 0;
  const { seed, order } = await open(); await walk(order.id, 'zec_locked');
  await assert.rejects(checkZecLock(maker.lwd, await view(order.id), 1), /Too little time/, 'the page will not reveal the secret this late');
  await sleep(7500); await net.mineZec(11);
  assert.equal((await walk(order.id, 'zec_refunded')).secret, null);
  Object.assign(LIMITS, saved);
  await chain.rpc('evm_increaseTime', LIMITS.bnbLock + 5); await net.mineBsc();
  assert.equal((await send(B.refundData(order.terms, user, userKeys(seed).refundSalt))).status, '0x1');
});

test('BNB that arrives too late gets no ZEC', async () => {
  const saved = { ...LIMITS }; await chain.rpc('anvil_setBlockTimestampInterval', 1).catch(() => {});
  LIMITS.bnbLock = 5 * 3600; // the test chain's clock was moved ahead above
  const { order } = await open(); LIMITS.margin = 6 * 3600;
  assert.equal((await maker.advance(order.id)).status, 'bnb_locked'); const o = await maker.advance(order.id);
  Object.assign(LIMITS, saved); assert.equal(o.status, 'too_late'); assert.equal(o.zec_txid, null);
});

test('a used secret and unknown amounts are refused', async () => {
  const { order } = await open(false), t = order.terms;
  await assert.rejects(maker.quote({ amount: '0.0001', hashlock: t.hashlock, claimHash: order.claimHash, refundCommit: t.refundCommit, deliveryCommit: t.deliveryCommit }), /already used/);
  await assert.rejects(maker.quote({ amount: '5', hashlock: t.hashlock }), /listed amounts/);
});

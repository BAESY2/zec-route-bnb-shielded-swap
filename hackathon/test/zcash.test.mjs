import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { start } from '../scripts/localnet.mjs';
import * as Z from '../lib/zcash.js';
import { hex, unhex, random } from '../lib/bytes.js';
import { sha256 } from '@noble/hashes/sha2.js';
import * as prover from '../public/private/prover.js';

prover.initSync({ module: fs.readFileSync(new URL('../public/private/prover_bg.wasm', import.meta.url)) });
const maker = random(32), user = random(32), OVK = hex(random(32));
const net = await start({ makerZecKey: maker, ports: { zebra: 28232, lwd: 29067, anvil: 28545 } });
test.after(() => net.stop());
const lwd = new Z.Lightwalletd(net.lwdUrl);
const account = JSON.parse(prover.account('test', hex(random(64))));
const other = JSON.parse(prover.account('test', hex(random(64))));
const makerAddr = Z.addressOfKey(Z.pubkey(maker)), VALUE = 2_000_000, used = new Set();

async function lock(secret, timelock) {
  const redeem = Z.htlcScript({ hashlock: sha256(secret), claimHash: Z.hash160(Z.pubkey(user)), refundHash: Z.hash160(Z.pubkey(maker)), timelock });
  const tip = await lwd.info(), coin = (await lwd.utxos(makerAddr)).find(u => tip.height - u.height >= 100 && !used.has(u.txid)); used.add(coin.txid);
  const tx = Z.buildTx({ branch: parseInt(tip.branch, 16), inputs: [{ ...coin, key: maker }], outputs: [{ value: VALUE, script: Z.payToScript(redeem) }, { value: coin.value - VALUE - 3000, script: coin.script }] });
  await lwd.send(tx.hex); await net.mineZec();
  assert.ok((await lwd.tx(tx.txid)).height > 0, 'txid computed locally matches the mined one');
  return { redeem, txid: tx.txid };
}
const claim = async (h, extra) => JSON.parse(prover.spendHtlc(JSON.stringify({ network: 'test', branch_id: (await lwd.info()).branch, target_height: (await lwd.info()).height + 1, txid: h.txid, vout: 0, value: VALUE, redeem_script: hex(h.redeem), secret_key: hex(user), recipient: account.address, fee: 5000, ovk: OVK, ...extra })));
const soon = () => Math.floor(Date.now() / 1000) + 3600;

test('claim goes straight into the Ironwood pool and consensus accepts it', async () => {
  const secret = random(32), h = await lock(secret, soon());
  const before = (await net.zebra('getblockchaininfo')).valuePools.find(p => p.id === 'ironwood').chainValueZat;
  const t0 = Date.now(), tx = await claim(h, { preimage: hex(secret), memo: 'ZEC Route' });
  console.log('proof ms', Date.now() - t0, 'bytes', tx.bytes, 'actions', tx.actions);
  await lwd.send(tx.hex); await net.mineZec();
  assert.ok((await lwd.tx(tx.txid)).height > 0);
  const after = (await net.zebra('getblockchaininfo')).valuePools.find(p => p.id === 'ironwood').chainValueZat;
  assert.equal(after - before, VALUE - 5000);

  const t = Z.readTransparent(tx.hex);
  assert.equal(t.outputs.length, 0, 'no transparent output');
  assert.deepEqual(Z.secretFromClaim(tx.hex, h.redeem), secret);
  assert.deepEqual(await lwd.utxos(Z.addressOfScript(h.redeem)), []);
  const end = (await lwd.info()).height;
  assert.ok((await lwd.addressTxs(Z.addressOfScript(h.redeem), 1, end)).some(x => x.hex === tx.hex), 'maker can find the claim on chain');

  const mine = JSON.parse(prover.openWithViewingKey('test', tx.hex, account.ufvk));
  assert.equal(mine.length, 1); assert.equal(mine[0].value, VALUE - 5000); assert.equal(mine[0].memo, 'ZEC Route');
  assert.equal(JSON.parse(prover.openWithViewingKey('test', tx.hex, other.ufvk)).length, 0);
  assert.equal(JSON.parse(prover.openWithOvk('test', tx.hex, OVK)).length, 1);
  assert.equal(JSON.parse(prover.openWithOvk('test', tx.hex, hex(random(32)))).length, 0);
});

test('node rejects a wrong secret, a wrong key and a secret of another length', async () => {
  const secret = random(32), h = await lock(secret, soon());
  await assert.rejects(lwd.send((await claim(h, { preimage: hex(random(32)) })).hex), /rejected/);
  await assert.rejects(lwd.send((await claim(h, { preimage: hex(secret), secret_key: hex(maker) })).hex), /rejected/);
  const long = random(33), h2 = await lock(long, soon());
  const coin = { txid: h2.txid, vout: 0, value: VALUE, script: Z.payToScript(h2.redeem), key: user, redeem: h2.redeem, preimage: long };
  const tx = Z.buildTx({ branch: parseInt((await lwd.info()).branch, 16), inputs: [coin], outputs: [{ value: VALUE - 5000, script: Z.payToKeyHash(Z.hash160(Z.pubkey(user))) }] });
  await assert.rejects(lwd.send(tx.hex), /rejected/);
});

test('maker refund works after the timelock and not before', async () => {
  const past = Math.floor(Date.now() / 1000) - 7200, tries = [[soon(), false], [past, true]];
  for (const [timelock, ok] of tries) {
    const h = await lock(random(32), timelock), coin = { txid: h.txid, vout: 0, value: VALUE, script: Z.payToScript(h.redeem), key: maker, redeem: h.redeem };
    const tx = Z.buildTx({ branch: parseInt((await lwd.info()).branch, 16), lockTime: timelock, inputs: [coin], outputs: [{ value: VALUE - 5000, script: Z.payToKeyHash(Z.hash160(Z.pubkey(maker))) }] });
    if (ok) { await lwd.send(tx.hex); await net.mineZec(); assert.ok((await lwd.tx(tx.txid)).height > 0); } else await assert.rejects(lwd.send(tx.hex), /rejected/);
  }
});

test('only shielded testnet addresses are accepted as destination', () => {
  assert.doesNotThrow(() => prover.checkAddress('test', account.address));
  for (const bad of [makerAddr, account.address.slice(0, -1) + 'q', 'u1abc', '']) assert.throws(() => prover.checkAddress('test', bad));
});

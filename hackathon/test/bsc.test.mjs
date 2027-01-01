// The JavaScript side must hash exactly what the contract hashes, or funds get stuck.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { start } from '../scripts/localnet.mjs';
import * as B from '../lib/bsc.js';
import { hex, unhex, random } from '../lib/bytes.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { deployVault, ANVIL_KEYS } from '../scripts/localnet.mjs';

const net = await start({ makerZecKey: random(32), ports: { zebra: 38232, lwd: 39067, anvil: 38545 } });
test.after(() => net.stop());
const vault = await deployVault(net.bscUrl), chain = new B.Bsc(net.bscUrl, vault), [, user, maker] = ANVIL_KEYS.map(k => unhex(k));
const send = async (key, data, value = 0n) => {
  const tx = B.signTx({ key, nonce: Number(await chain.rpc('eth_getTransactionCount', B.addressOf(key), 'latest')), gasPrice: 2n * 10n ** 9n, gas: 300000, to: vault, value, data });
  assert.equal(await chain.rpc('eth_sendRawTransaction', tx.hex), tx.txid); return chain.receipt(tx.txid);
};

test('ids, commitments and calls agree with the deployed contract', async () => {
  const secret = random(32), salt = '0x' + hex(random(32)), to = B.addressOf(maker), ua = 'utest1' + 'q'.repeat(135);
  const block = await chain.rpc('eth_getBlockByNumber', 'latest', false);
  const terms = { amount: String(10n ** 16n), hashlock: '0x' + hex(sha256(secret)), claimCommit: B.commitTo(to, salt), refundCommit: B.commitTo(B.addressOf(user), salt), deliveryCommit: B.commitToZcash(ua, salt), timelock: Number(block.timestamp) + 7200 };
  const id = B.swapId(vault, terms);
  const locked = await send(user, B.lockData(terms), BigInt(terms.amount));
  assert.equal(locked.status, '0x1'); assert.equal(locked.logs[0].topics[1], id);
  assert.equal(await chain.status(id), 'locked');
  const before = await chain.balance(to);
  const done = await send(user, B.claimData(terms, '0x' + hex(secret), to, salt));
  assert.equal(done.status, '0x1'); assert.equal(await chain.status(id), 'claimed');
  assert.equal(await chain.balance(to) - before, 10n ** 16n);

  const abi = JSON.parse(fs.readFileSync(new URL('../../contracts/out/ShieldedSwapVault.sol/ShieldedSwapVault.json', import.meta.url))).methodIdentifiers;
  assert.ok(B.lockData(terms).startsWith('0x' + abi['lock(bytes32,bytes32,bytes32,bytes32,uint64)']));
  const string = hex(new TextEncoder().encode(ua)).padEnd(Math.ceil(ua.length / 32) * 64, '0');
  const data = '0x' + abi['commitToZcash(string,bytes32)'] + (64).toString(16).padStart(64, '0') + salt.slice(2) + ua.length.toString(16).padStart(64, '0') + string;
  assert.equal(await chain.rpc('eth_call', { to: vault, data }, 'latest'), terms.deliveryCommit);
});

test('refund returns the BNB after the timelock', async () => {
  const salt = '0x' + hex(random(32)), block = await chain.rpc('eth_getBlockByNumber', 'latest', false);
  const terms = { amount: '12345', hashlock: '0x' + hex(random(32)), claimCommit: B.commitTo(B.addressOf(maker), salt), refundCommit: B.commitTo(B.addressOf(user), salt), deliveryCommit: '0x' + '0'.repeat(64), timelock: Number(block.timestamp) + 7200 };
  await send(user, B.lockData(terms), 12345n);
  assert.equal((await send(user, B.refundData(terms, B.addressOf(user), salt))).status, '0x0', 'too early');
  await chain.rpc('evm_increaseTime', 7300); await net.mineBsc();
  assert.equal((await send(user, B.refundData(terms, B.addressOf(user), salt))).status, '0x1');
  assert.equal(await chain.status(B.swapId(vault, terms)), 'refunded');
});

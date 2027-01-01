// Starts a private BNB Chain (anvil, chain id 97) and a private Zcash (zebrad regtest with every
// upgrade through NU8 active, so shielded proofs are checked by real consensus code).
// ZEBRAD and ANVIL point at the binaries; both default to PATH.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addressOfKey, pubkey } from '../lib/zcash.js';
import { serve, rpc } from './local-lwd.mjs';
import { concat, hex, reversed, u32le, unhex } from '../lib/bytes.js';
import { Bsc, addressOf, signTx } from '../lib/bsc.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 40000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) { try { const v = await fn(); if (v) return v; } catch {} } throw new Error('Timed out: ' + what); }

// zebrad's own "generate" keeps regtest time near 2011. Time locks need real time, so assemble the block here.
async function mineNow(zebra) {
  const waiting = (await zebra('getrawmempool')).length, h = x => reversed(unhex(x));
  // Templates are precomputed, so one can briefly predate a transaction that just entered the mempool.
  const t = await until(async () => { const x = await zebra('getblocktemplate'); return x.transactions.length >= waiting && x; }, 'template with pending transactions', 15000), r = t.defaultroots;
  const time = Math.min(Math.max(Math.floor(Date.now() / 1000), t.mintime), t.maxtime);
  const header = concat(u32le(t.version), h(t.previousblockhash), h(r.merkleroot), h(r.blockcommitmentshash), u32le(time), h(t.bits), new Uint8Array(32), Uint8Array.of(36), new Uint8Array(36));
  const res = await zebra('submitblock', hex(concat(header, Uint8Array.of(1 + t.transactions.length), unhex(t.coinbasetxn.data), ...t.transactions.map(x => unhex(x.data)))));
  if (res) throw new Error('Block not accepted: ' + JSON.stringify(res));
}

export async function start({ makerZecKey, ports = { zebra: 18232, lwd: 19067, anvil: 8545 }, coinbase = 104 }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zr-localnet-')), procs = [];
  const run = (bin, args, name) => { const log = fs.openSync(path.join(dir, name + '.log'), 'w'); const p = spawn(bin, args, { stdio: ['ignore', log, log] }); p.on('error', e => console.error(name, e.message)); procs.push(p); };
  fs.writeFileSync(path.join(dir, 'zebrad.toml'), `[network]
network = "Regtest"
listen_addr = "127.0.0.1:${ports.zebra + 212}"
cache_dir = false
[network.testnet_parameters]
[network.testnet_parameters.activation_heights]
NU5 = 1
NU6 = 1
"NU6.1" = 1
"NU6.2" = 1
"NU6.3" = 1
NU7 = 1
NU8 = 1
[rpc]
listen_addr = "127.0.0.1:${ports.zebra}"
enable_cookie_auth = false
[state]
ephemeral = true
[mining]
miner_address = "${addressOfKey(pubkey(makerZecKey))}"
[tracing]
use_color = false
`);
  run(process.env.ZEBRAD || 'zebrad', ['-c', path.join(dir, 'zebrad.toml'), 'start'], 'zebrad');
  run(process.env.ANVIL || 'anvil', ['--chain-id', '97', '--gas-price', '100000000', '--block-base-fee-per-gas', '0', '--port', String(ports.anvil), '--silent'], 'anvil');
  const zebra = rpc('http://127.0.0.1:' + ports.zebra), bsc = rpc('http://127.0.0.1:' + ports.anvil);
  await until(() => zebra('getblockchaininfo'), 'zebrad'); await until(() => bsc('eth_chainId'), 'anvil');
  const shim = await serve({ zebra: 'http://127.0.0.1:' + ports.zebra, port: ports.lwd });
  await zebra('generate', coinbase - 12);
  const mineZec = async (n = 1) => { for (let i = 0; i < n; i++) await mineNow(zebra); };
  await mineZec(12);
  return { dir, zebra, bsc, lwdUrl: 'http://127.0.0.1:' + ports.lwd, bscUrl: 'http://127.0.0.1:' + ports.anvil,
    mineZec, mineBsc: (n = 1) => bsc('anvil_mine', '0x' + n.toString(16)),
    stop() { shim.close(); shim.closeAllConnections?.(); for (const p of procs) p.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); } };
}
export { until, sleep };

// Published anvil development keys. They hold nothing on any real network.
export const ANVIL_KEYS = ['ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80', '59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', '5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a'];

export async function deployVault(url, key = ANVIL_KEYS[0]) {
  const file = new URL('../../contracts/out/ShieldedSwapVault.sol/ShieldedSwapVault.json', import.meta.url);
  if (!fs.existsSync(file)) throw new Error('Run "forge build" in contracts/ first');
  const { bytecode } = JSON.parse(fs.readFileSync(file)), chain = new Bsc(url, '0x');
  const k = unhex(key), tx = signTx({ key: k, nonce: Number(await chain.rpc('eth_getTransactionCount', addressOf(k), 'latest')), gasPrice: BigInt(await chain.rpc('eth_gasPrice')) * 5n / 4n + 1n, gas: 1500000, to: '0x', data: bytecode.object });
  await chain.rpc('eth_sendRawTransaction', tx.hex);
  return (await until(() => chain.receipt(tx.txid), 'vault deployment')).contractAddress;
}

// Produces the proof transactions on the public testnets, without a browser or a deployed Worker.
//   node hackathon/scripts/proof.mjs keys   create throwaway keys (once) and show what to fund
//   node hackathon/scripts/proof.mjs zcash  only the Zcash half: lock ZEC, claim it shielded, read the secret back
//   node hackathon/scripts/proof.mjs run    deploy the contract if needed, do one full swap, print the hashes
// State and keys live in .zr-proof/ (ignored by git). An interrupted run continues where it stopped.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { d1 } from './d1.mjs';
import { deployVault, sleep } from './localnet.mjs';
import { Maker, SCHEMA, toWei as wei } from '../lib/maker.js';
import { Bsc, addressOf, lockData, signTx } from '../lib/bsc.js';
import { Lightwalletd, addressOfKey, pubkey } from '../lib/zcash.js';
import { checkQuote, checkZecLock, userCommitments, userKeys } from '../lib/swap.js';
import { checkReceipt, makeReceipt } from '../ui/receipt.js';
import { hex, random, unhex } from '../lib/bytes.js';
import * as prover from '../public/private/prover.js';

const dir = process.env.PROOF_DIR || fileURLToPath(new URL('../../.zr-proof/', import.meta.url)).replace(/\/$/, '');
const file = n => dir + '/' + n, load = n => fs.existsSync(file(n)) ? JSON.parse(fs.readFileSync(file(n))) : null;
const store = (n, v) => { fs.writeFileSync(file(n), JSON.stringify(v, null, 2), { mode: 0o600 }); return v; };
const BSC_RPC = process.env.BSC_RPC || 'https://bsc-testnet-rpc.publicnode.com', ZEC_LWD = process.env.ZEC_LWD || 'https://testnet.lwd.zfnd.org';
const AMOUNT = process.env.AMOUNT || '0.0001';
/** What one run needs at the current gas price. The counterparty gets enough for several claims. */
async function needs(deployed) {
  const price = BigInt(await chain.rpc('eth_gasPrice')) * 5n / 4n + 1n, maker = price * 600000n;
  return { maker, user: BigInt(wei(AMOUNT)) + maker + price * (141000n + (deployed ? 0n : 1500000n)), zec: Math.round(+AMOUNT * 2e8) + 40000 };
}

fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const saved = load('keys.json') || store('keys.json', { USER_BSC_KEY: hex(random(32)), MAKER_BSC_KEY: hex(random(32)), MAKER_ZEC_KEY: hex(random(32)), ZEC_SEED: hex(random(64)) });
const key = n => (process.env[n] || saved[n]).replace(/^0x/, '');
const user = unhex(key('USER_BSC_KEY')), makerBsc = addressOf(unhex(key('MAKER_BSC_KEY'))), makerZec = addressOfKey(pubkey(unhex(key('MAKER_ZEC_KEY'))));
prover.initSync({ module: fs.readFileSync(new URL('../public/private/prover_bg.wasm', import.meta.url)) });
const account = JSON.parse(prover.account('test', saved.ZEC_SEED)), address = process.env.ZEC_ADDRESS || account.address;
const chain = new Bsc(BSC_RPC, '0x'), lwd = new Lightwalletd(ZEC_LWD), eth = w => (Number(w) / 1e18).toFixed(6);

async function funding() {
  const need = await needs(process.env.VAULT_ADDRESS || load('vault.json')?.address);
  const [u, m, z] = [await chain.balance(addressOf(user)), await chain.balance(makerBsc), (await lwd.utxos(makerZec)).reduce((n, c) => n + c.value, 0)];
  const rows = [['User, pays BNB', addressOf(user), eth(u) + ' tBNB', u >= need.user, eth(need.user) + ' tBNB'], ['Counterparty, BNB fees', makerBsc, eth(m) + ' tBNB', m >= need.maker || u >= need.user, eth(need.maker) + ' tBNB (the user address covers it)'], ['Counterparty, pays ZEC', makerZec, z / 1e8 + ' TAZ', z >= need.zec, need.zec / 1e8 + ' TAZ']];
  for (const [who, a, has, ok, need] of rows) console.log(`${ok ? 'ok     ' : 'FUND   '} ${who.padEnd(24)} ${a}  has ${has}${ok ? '' : ', needs ' + need}`);
  return rows.every(r => r[3]);
}

async function sendBnb(to, value, data, gas) {
  const tx = signTx({ key: user, nonce: Number(await chain.rpc('eth_getTransactionCount', addressOf(user), 'latest')), gasPrice: BigInt(await chain.rpc('eth_gasPrice')) * 5n / 4n + 1n, gas, to, value, data });
  return { ...tx, send: async () => { await chain.rpc('eth_sendRawTransaction', tx.hex); while (!await chain.receipt(tx.txid)) await sleep(1500); } };
}

/** Builds the claim and saves it before it is sent, so an interrupted run resends the same one. */
function shield(s, { coin, redeem, tip }, name = 'swap.json') {
  const k = userKeys(s.seed);
  const tx = JSON.parse(prover.spendHtlc(JSON.stringify({ network: 'test', branch_id: tip.branch, target_height: tip.height + 1, txid: coin.txid, vout: coin.vout, value: coin.value, redeem_script: hex(redeem), secret_key: hex(k.claimKey), preimage: hex(k.secret), recipient: address, fee: 5000, memo: 'ZEC Route private swap', ovk: k.ovk })));
  s.claim = { txid: tx.txid, hex: tx.hex, value: tx.value }; store(name, s);
  return tx;
}

// Useful when test BNB is unavailable. No BNB is locked, so this is evidence for the Zcash half only.
async function zcashOnly() {
  const maker = new Maker({ DB: d1(file('zcash-only.sqlite')), VAULT_ADDRESS: '0x' + '11'.repeat(20), BSC_RPC, ZEC_LWD, MAKER_BSC_KEY: key('MAKER_BSC_KEY'), MAKER_ZEC_KEY: key('MAKER_ZEC_KEY'), PRIVATE_AMOUNTS: AMOUNT });
  for (const q of SCHEMA) await maker.db.prepare(q).run();
  let s = load('zcash-only.json');
  if (!s) {
    const seed = hex(random(32)), order = await maker.quote({ amount: AMOUNT, ...userCommitments(userKeys(seed), addressOf(user), address) });
    await maker.set(await maker.get(order.id), { status: 'bnb_locked', note: 'Zcash half only: no BNB was locked' });
    s = store('zcash-only.json', { id: order.id, seed, address, order });
  }
  for (;;) {
    const o = await maker.advance(s.id); s.order = maker.view(o); store('zcash-only.json', s);
    if (o.status === 'secret_seen') break;
    if (o.note) console.log(' ', o.note);
    const ready = o.zec_txid && !s.claim && await checkZecLock(lwd, s.order, 2);
    if (ready) { console.log('ZEC locked       ', o.zec_txid); await lwd.send(shield(s, ready, 'zcash-only.json').hex); console.log('ZEC shielded     ', s.claim.txid); }
    await sleep(5000);
  }
  let t; while (!(t = await lwd.tx(s.claim.txid))?.height) await sleep(5000);
  const [note] = JSON.parse(prover.openWithOvk('test', t.hex, userKeys(s.seed).ovk));
  if (note?.address !== prover.shieldedReceiver('test', address)) throw new Error('The shielded payment did not open to the expected address');
  console.log(`Mined in block ${t.height}. The counterparty read the secret from the chain, and the disclosure key opens ${note.value / 1e8} TAZ to the expected address.`);
  fs.renameSync(file('zcash-only.json'), file(`zcash-only-${s.id.slice(0, 8)}.json`));
}

async function run() {
  let s = load('swap.json');
  if (!s) {
    if (!await funding()) { console.log('\nFund the addresses marked FUND, then run this again. See DEPLOY.md for faucets.'); process.exit(2); }
  }
  const vaultFile = load('vault.json') || {}, vault = (process.env.VAULT_ADDRESS || vaultFile.address || (console.log('Deploying ShieldedSwapVault'), store('vault.json', { address: await deployVault(BSC_RPC, hex(user)) }).address)).toLowerCase();
  const maker = new Maker({ DB: d1(file('maker.sqlite')), VAULT_ADDRESS: vault, BSC_RPC, ZEC_LWD, MAKER_BSC_KEY: key('MAKER_BSC_KEY'), MAKER_ZEC_KEY: key('MAKER_ZEC_KEY'), PRIVATE_AMOUNTS: AMOUNT });
  for (const q of SCHEMA) await maker.db.prepare(q).run();
  chain.vault = vault;
  if (!s) {
    const seed = hex(random(32)), asked = userCommitments(userKeys(seed), addressOf(user), address), order = await maker.quote({ amount: AMOUNT, ...asked });
    checkQuote({ ...asked, amount: order.terms.amount }, order);
    const gas = (await needs(true)).maker;
    if (await chain.balance(makerBsc) < gas) await (await sendBnb(makerBsc, gas, '0x', 21000)).send();
    const tx = await sendBnb(vault, BigInt(order.terms.amount), lockData(order.terms), 120000);
    s = store('swap.json', { id: order.id, seed, address, order, lockTx: tx.txid, lockHex: tx.hex });
    await tx.send(); console.log('1 BNB locked     ', tx.txid);
  }
  for (let last = ''; ;) {
    const o = await maker.advance(s.id, s.claim?.txid); s.order = maker.view(o); store('swap.json', s);
    if (o.status !== last) { console.log('  counterparty:', o.status, o.note || ''); last = o.status; }
    if (['too_late', 'expired', 'zec_refunded', 'lost'].includes(o.status)) throw new Error('The swap stopped: ' + o.note);
    if (o.status === 'settled') break;
    if (o.zec_txid && !s.claim) {
      const ready = await checkZecLock(lwd, s.order, 2);
      if (ready) {
        console.log('2 ZEC locked     ', o.zec_txid, '\n  building the shielded proof');
        const tx = shield(s, ready);
        await lwd.send(tx.hex); console.log('3 ZEC shielded   ', tx.txid); continue;
      }
    } else if (s.claim && !await lwd.tx(s.claim.txid)) await lwd.send(s.claim.hex).catch(e => console.log('  resend:', e.message));
    await sleep(4000);
  }
  console.log('4 BNB released   ', s.order.bnbTxid, '\n  waiting for the shielding transaction to be mined');
  while (!(await lwd.tx(s.claim.txid))?.height) await sleep(5000);
  const receipt = makeReceipt(s); let ok = true;
  for await (const c of checkReceipt(receipt, { bscRpc: BSC_RPC, lwd: ZEC_LWD, vault }, async (f, ...a) => prover[f](...a))) { ok &&= c.ok; console.log(c.ok ? 'PASS' : 'FAIL', c.title); }
  if (!ok) throw new Error('The receipt did not verify');
  store(`receipt-${s.id.slice(0, 8)}.json`, receipt);
  const b = 'https://testnet.bscscan.com/', z = 'https://testnet.zecblock.com/tx/';
  const table = ['| Step | Chain | Transaction |', '|---|---|---|', `| Contract | BNB Smart Chain testnet | [${vault}](${b}address/${vault}) |`, ...[['BNB locked', s.lockTx], ['ZEC locked', s.order.zecTxid], ['ZEC shielded', s.claim.txid], ['BNB released', s.order.bnbTxid]].map(([t, x]) => `| ${t} | ${x.startsWith('0x') ? 'BNB Smart Chain' : 'Zcash'} testnet | [${x}](${x.startsWith('0x') ? b + 'tx/' : z}${x}) |`)].join('\n');
  fs.writeFileSync(file('proof.md'), table + `\n\nShared hash (SHA-256 of the secret): \`${s.order.terms.hashlock}\`\n`);
  fs.renameSync(file('swap.json'), file(`swap-${s.id.slice(0, 8)}.json`));
  const local = [BSC_RPC, ZEC_LWD].some(u => ['127.0.0.1', 'localhost'].includes(new URL(u).hostname));
  console.log((local ? '\nLOCAL TEST NETWORKS. These hashes are not on any public chain, so do not submit them:' : '\nPaste this into SUBMISSION.md:') + '\n\n' + table + '\n\nReceipt: ' + file(`receipt-${s.id.slice(0, 8)}.json`));
}

const cmd = process.argv[2];
if (cmd === 'keys') { console.log('Keys: ' + file('keys.json') + ' (testnet only, never commit)\n'); await funding(); console.log('\nWorker secrets: use MAKER_BSC_KEY and MAKER_ZEC_KEY from that file.\nZEC will arrive at ' + address); }
else if (cmd === 'run') await run();
else if (cmd === 'zcash') await zcashOnly();
else { console.log('Usage: node hackathon/scripts/proof.mjs keys|zcash|run'); process.exit(1); }

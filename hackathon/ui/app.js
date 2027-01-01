import { generateMnemonic, mnemonicToSeedSync } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { $, api, esc, link, NET, prove, save, short, units } from './common.js';
import { bnbWallets, connect, noir, noirAddress, said, toTestnet } from './wallets.js';
import { makeReceipt } from './receipt.js';
import { hex, random } from '../lib/bytes.js';
import { Lightwalletd } from '../lib/zcash.js';
import { Bsc, lockData, refundData } from '../lib/bsc.js';
import { checkQuote, checkZecLock, userCommitments, userKeys } from '../lib/swap.js';
import { bech32 } from '../../shared/addr.js';

const root = $('#pv'), CLAIM_FEE = 5000, LOCK_GAS = 60000n, PROOF_SECONDS = 35, FINAL = ['done', 'refunded'];
const store = (k, v) => v === undefined ? JSON.parse(localStorage.getItem('zr.private.' + k) || 'null') : localStorage.setItem('zr.private.' + k, JSON.stringify(v));
const now = () => Math.floor(Date.now() / 1000);
let cfg, bsc, lwd, wallet, account, view = null, busy = false, error = '', picking = false, words = false, proofStarted = 0;
let swaps = store('swaps') || [], test = store('wallet');
const form = { amount: '', address: '' };
const persist = () => store('swaps', swaps);

// Polling redraws often. Leave the page alone when nothing changed, so focus and selection survive.
let shown = '', changed = true;
const html = s => { changed = s !== shown; if (changed) { shown = s; root.innerHTML = `<div class="zx-card pv-card">${s}</div>`; } };
const on = (sel, fn, ev = 'click') => changed && $(sel, root)?.addEventListener(ev, fn);
const failed = () => error ? `<div class="zx-err" role="alert">${esc(error)}</div>` : '';
const act = fn => async () => { if (busy) return; busy = true; error = ''; draw(); try { await fn(); } catch (e) { error = said(e); } busy = false; draw(); };
function draw() { view ? progress(view) : picking ? chooser() : setup(); list(); }

function chooser() {
  const w = bnbWallets();
  html(`<h2>Choose a BNB wallet</h2>${w.length ? `<div class="pv-pick">${w.map((x, i) => `<button data-i="${i}">${/^data:image\//.test(x.icon || '') ? `<img src="${esc(x.icon)}" alt="">` : ''}${esc(x.name)}</button>`).join('')}</div>` : '<p class="pv-note">No BNB wallet was found in this browser. Install one that supports BNB Chain, then reload this page.</p>'}<div class="pv-actions"><button class="zx-btn" id="pv-back">Back</button></div>`);
  on('#pv-back', () => { picking = false; draw(); });
  root.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
    picking = false; wallet = w[+b.dataset.i];
    act(async () => { account = await connect(wallet, cfg.bscRpc); wallet.provider.on?.('accountsChanged', a => { account = a[0]?.toLowerCase(); if (!busy) draw(); }); })();
  });
}

function setup() {
  const isTest = !!test && form.address === test.address;
  html(`<div class="zx-panel"><div class="pv-head"><span class="zx-lbl">You pay, in tBNB</span>${account ? `<span class="zx-small">${esc(short(account, 6, 4))}</span>` : ''}</div>
<div class="pv-amts">${cfg.amounts.map(a => `<button data-a="${esc(a)}" aria-pressed="${a === form.amount}">${esc(a)}</button>`).join('')}</div></div>
<div class="zx-panel"><span class="zx-lbl">You receive, shielded</span><div class="pv-out"><b>${esc(units(Math.round(form.amount * cfg.rate * 1e8) - CLAIM_FEE, 8))}</b><span>TAZ</span></div><p class="pv-note">Fixed testnet fee ${esc(units(CLAIM_FEE, 8))} TAZ</p></div>
<div class="zx-panel"><label class="zx-lbl" for="pv-addr">Your Zcash testnet address</label><textarea id="pv-addr" class="pv-ta pv-panel-ta" rows="2" spellcheck="false" autocomplete="off" placeholder="utest1…">${esc(form.address)}</textarea>
<div class="pv-opts">${noir() ? '<button class="zx-btn zx-btn-sm" id="pv-noir">Use Noir Wallet</button>' : ''}<button class="zx-btn zx-btn-sm" id="pv-test">${isTest ? (words ? 'Hide recovery words' : 'Show recovery words') : 'Create a test address'}</button></div>
${isTest ? `<p class="pv-note">Made in this browser for testing. Its recovery words open it in a Zcash testnet wallet.</p>${words ? `<ol class="pv-words">${test.words.split(' ').map(w => `<li>${esc(w)}</li>`).join('')}</ol>` : ''}` : ''}</div>
${failed()}<button class="zx-cta${busy ? ' loading' : ''}" id="pv-go"${busy ? ' disabled' : ''}>${account ? `Lock ${esc(form.amount)} tBNB` : 'Connect BNB wallet'}</button>
<p class="pv-note">Fixed testnet rate, not a market price. Your address is not sent to us; BNB Chain gets only a salted hash of it.</p>`);
  root.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { form.amount = b.dataset.a; draw(); });
  on('#pv-addr', e => { form.address = e.target.value.trim(); shown = ''; }, 'input');
  on('#pv-addr', () => { const problem = addressProblem(form.address); if (problem) { error = problem; draw(); } else if (error) { error = ''; draw(); } }, 'blur');
  on('#pv-noir', act(async () => { form.address = await noirAddress(); }));
  on('#pv-test', () => {
    if (isTest) { words = !words; return draw(); }
    act(async () => {
      if (!test) { const w = generateMnemonic(wordlist, 256); test = { words: w, ...JSON.parse(await prove('account', NET, hex(mnemonicToSeedSync(w)))) }; store('wallet', test); }
      form.address = test.address;
    })();
  });
  on('#pv-go', account ? act(begin) : act(async () => { await checkRecipient(form.address); picking = true; }));
}

const BAD_ADDRESS = 'That is not a valid Zcash testnet address. Shielded testnet addresses start with utest1';
function addressProblem(addr) {
  if (!addr) return 'Enter the Zcash address that should receive the ZEC';
  const parsed = bech32(addr);
  if (!parsed || parsed.hrp !== 'utest' || parsed.enc !== 'bech32m' || addr !== addr.toLowerCase()) return BAD_ADDRESS;
  return '';
}
async function checkRecipient(addr) {
  const problem = addressProblem(addr); if (problem) throw new Error(problem);
  await prove('checkAddress', NET, addr).catch(e => { throw new Error(/not a valid/.test(e.message) ? BAD_ADDRESS : /start in this browser/.test(e.message) ? e.message : 'That address cannot receive shielded ZEC. Use a unified address that starts with utest1'); });
}

async function begin() {
  await checkRecipient(form.address);
  await toTestnet(wallet.provider, cfg.bscRpc);
  const seed = hex(random(32)), asked = userCommitments(userKeys(seed), account, form.address);
  const order = await api('orders', { amount: form.amount, ...asked });
  checkQuote({ ...asked, amount: (BigInt(Math.round(+form.amount * 1e9)) * 10n ** 9n).toString() }, order);
  if (order.vault !== cfg.vault) throw new Error('The quote names a different contract');
  const fees = BigInt(await bsc.rpc('eth_gasPrice')) * LOCK_GAS * 2n;
  if (await bsc.balance(account) < BigInt(order.terms.amount) + fees) throw new Error('This wallet does not have enough tBNB for the swap and its network fee. Get some from the BNB Chain faucet');
  const s = { id: order.id, seed, address: form.address, bnbAddress: account, amount: form.amount, created: now(), order, stage: 'lock' };
  swaps.unshift(s); persist();
  try { s.lockTx = await wallet.provider.request({ method: 'eth_sendTransaction', params: [{ from: account, to: order.vault, value: '0x' + BigInt(order.terms.amount).toString(16), data: lockData(order.terms) }] }); }
  catch (e) { if (e?.code === 4001) { swaps = swaps.filter(x => x !== s); persist(); } throw e; }
  persist(); view = s; prove('prepare').catch(() => {}); run(s);
}

const running = new Set();
/** Drives a swap from chain state. Every step can be repeated, so after a reload this just starts again. */
async function run(s) {
  if (running.has(s.id)) return; running.add(s.id);
  while (!FINAL.includes(s.stage)) {
    let wait;
    try { wait = await step(s) ?? 1000; s.problem = ''; } catch (e) { s.problem = e.message.replace(/\.$/, ''); wait = 6000; }
    persist(); if (view === s && !busy) progress(s); list();
    await new Promise(r => setTimeout(r, wait));
  }
  running.delete(s.id);
}
// The terms were fixed when BNB was locked. After that only progress may come from the server.
const sync = async (s, claim) => { const o = await api(`orders/${s.id}${claim ? '/claim' : ''}`, claim && { txid: claim }); for (const k of ['status', 'note', 'zecTimelock', 'zecTxid', 'bnbTxid']) s.order[k] = o[k]; };

async function step(s) {
  if (s.stage === 'lock') {
    const r = s.lockTx && await bsc.receipt(s.lockTx);
    // Wallets can replace a transaction, so the contract has the last word on whether BNB is locked.
    if (await bsc.status(s.order.swapId) !== 'none') { s.stage = 'wait'; return; }
    if (r?.status === '0x0' || now() - s.created > 1800) { s.stage = 'refunded'; s.failed = true; }
    return 1500;
  }
  if (s.stage === 'refund') { if (await bsc.status(s.order.swapId) === 'refunded') s.stage = 'refunded'; return 4000; }
  if (s.stage === 'wait' || s.stage === 'prove') {
    await sync(s);
    if (['too_late', 'expired', 'zec_refunded', 'zec_refunding'].includes(s.order.status)) { s.stage = 'refund'; return; }
    if (!s.order.zecTimelock) return 2000;
    let ready; try { ready = await checkZecLock(lwd, s.order, cfg.zecConfirmations); } catch (e) { if (e.late) { s.stage = 'refund'; return; } throw e; }
    if (!ready) return 4000;
    s.stage = 'prove'; persist(); await shield(s, ready); return;
  }
  if (s.stage === 'shield') {
    const t = await lwd.tx(s.claim.txid);
    if (!t) await lwd.send(s.claim.hex);
    await sync(s, s.claim.txid);
    if (!t?.height) return 3000;
    if (test?.address === s.address) s.seen = JSON.parse(await prove('openWithViewingKey', NET, t.hex, test.ufvk))[0]?.value;
    s.stage = 'settle'; return 500;
  }
  await sync(s, s.claim.txid);
  if (await bsc.status(s.order.swapId) !== 'claimed') return 2500;
  await sync(s); s.stage = 'done'; return 0;
}

async function shield(s, { coin, redeem, tip }) {
  const k = userKeys(s.seed); proofStarted = Date.now(); if (view === s) progress(s);
  let tx;
  try { tx = JSON.parse(await prove('spendHtlc', JSON.stringify({ network: NET, branch_id: tip.branch, target_height: tip.height + 1, txid: coin.txid, vout: coin.vout, value: coin.value, redeem_script: hex(redeem), secret_key: hex(k.claimKey), preimage: hex(k.secret), recipient: s.address, fee: CLAIM_FEE, memo: 'ZEC Route private swap', ovk: k.ovk }))); }
  finally { proofStarted = 0; }
  if (!await checkZecLock(lwd, s.order, cfg.zecConfirmations)) return; // sending reveals the secret, so look once more
  s.claim = { txid: tx.txid, hex: tx.hex, value: tx.value }; s.stage = 'shield'; persist();
  await lwd.send(tx.hex);
}

const when = t => { const m = Math.max(0, Math.ceil((t - now()) / 60)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
setInterval(() => { const b = proofStarted && $('.pv-bar i', root); if (b) b.style.width = Math.min(96, (Date.now() - proofStarted) / 10 / PROOF_SECONDS) + '%'; }, 500);

function progress(s) {
  if (s.stage === 'done') return finished(s);
  if (s.stage.startsWith('refund')) return refund(s);
  const at = { lock: 0, wait: 1, prove: 2, shield: 2, settle: 3 }[s.stage], o = s.order;
  const steps = [
    ['Lock BNB', at ? `${esc(s.amount)} tBNB is locked in the contract.` : 'Waiting for BNB Chain to confirm your transaction.', link(cfg.bscExplorer, s.lockTx, 'View on BscScan')],
    ['ZEC locked for you', at > 1 ? 'Your browser checked the lock on Zcash.' : at < 1 ? '' : o.zecTxid ? 'Sent. Waiting for Zcash to confirm it, usually about a minute.' : esc(o.note || 'The counterparty is sending ZEC.'), at && link(cfg.zecExplorer, o.zecTxid, 'View on Zcash')],
    ['Shield it', at > 2 ? 'The ZEC is in the shielded pool.' : at < 2 ? '' : s.stage === 'prove' ? `Your browser is building the proof. This takes about half a minute; keep the page open.<div class="pv-bar"><i style="width:0"></i></div>` : 'Sent. Waiting for the next Zcash block.', s.claim && link(cfg.zecExplorer, s.claim.txid, 'View on Zcash')],
    ['Release the BNB', at === 3 ? 'The counterparty is collecting the BNB with the revealed secret.' : '']
  ];
  html(`<h2>${esc(s.amount)} tBNB to shielded ZEC</h2><ol class="pv-steps">${steps.map(([t, d, l], i) => `<li class="${i < at ? 'done' : i === at ? 'cur' : ''}"><i>${i < at ? '✓' : i + 1}</i><b>${t}</b>${d ? `<span>${d}</span>` : ''}${l || ''}</li>`).join('')}</ol>
${s.problem ? `<div class="zx-warn">${esc(s.problem)}. Trying again.</div>` : ''}<div class="pv-actions"><button class="zx-btn" id="pv-save">Save recovery file</button>${at < 3 && !s.claim ? `<span class="zx-small">If the swap stops, BNB is refundable in ${when(o.terms.timelock)}</span>` : ''}</div>`);
  on('#pv-save', () => save(`zec-route-${s.id.slice(0, 8)}.recovery.json`, recovery(s)));
}
const recovery = s => ({ type: 'zec-route-private-recovery', version: 1, warning: 'Anyone with this file can finish or read this swap. Keep it private.', swap: s });

function finished(s) {
  const row = (t, base, id) => id ? `<dt>${t}</dt><dd>${link(base, id, short(id))}</dd>` : '';
  html(`<h2>Shielded</h2><p class="pv-done">${esc(units(s.claim.value, 8))} TAZ</p><p class="zx-small${s.seen ? ' pv-good' : ''}">${s.seen ? 'Found and decrypted with your test address, in this browser.' : 'It will appear in your Zcash wallet after its next sync.'}</p>
<dl class="pv-kv"><dt>Paid</dt><dd>${esc(s.amount)} tBNB</dd><dt>To</dt><dd title="${esc(s.address)}">${esc(short(s.address, 14, 8))}</dd>${row('BNB locked', cfg.bscExplorer, s.lockTx)}${row('ZEC locked', cfg.zecExplorer, s.order.zecTxid)}${row('ZEC shielded', cfg.zecExplorer, s.claim.txid)}${row('BNB released', cfg.bscExplorer, s.order.bnbTxid)}</dl>
<button class="zx-cta" id="pv-new">New swap</button><div class="pv-actions"><button class="zx-btn" id="pv-rec">Save receipt</button><a class="zx-btn" href="/private/verify">Check a receipt</a></div>
<p class="pv-note">The receipt reveals this one payment to whoever you give it to. Keep it private unless you need to prove it.</p>`);
  on('#pv-new', () => { view = null; error = ''; draw(); });
  on('#pv-rec', () => save(`zec-route-receipt-${s.id.slice(0, 8)}.json`, makeReceipt(s)));
}

function refund(s) {
  const at = s.order.terms.timelock, open = now() >= at, done = s.stage === 'refunded';
  html(`<h2>${done ? (s.failed ? 'BNB was not locked' : 'BNB returned') : 'This swap stopped'}</h2><p class="pv-note">${done ? (s.failed ? 'The contract never received this lock, so no BNB is held for it.' : `${esc(s.amount)} tBNB is back in ${esc(short(s.bnbAddress, 6, 4))}.`) : `${esc(s.order.note || 'The ZEC was not claimed in time.')} Your secret was not revealed, so only you can get the BNB back.`}</p>
${failed()}${done ? '' : `<button class="zx-cta${busy ? ' loading' : ''}" id="pv-ref"${open && !busy ? '' : ' disabled'}>${open ? `Take back ${esc(s.amount)} tBNB` : `Refund opens in ${when(at)}`}</button>`}<div class="pv-actions">${done ? '' : '<button class="zx-btn" id="pv-save">Save recovery file</button>'}<button class="zx-btn" id="pv-new">New swap</button></div>`);
  on('#pv-new', () => { view = null; error = ''; draw(); });
  on('#pv-save', () => save(`zec-route-${s.id.slice(0, 8)}.recovery.json`, recovery(s)));
  on('#pv-ref', act(async () => {
    wallet ||= bnbWallets()[0]; if (!wallet) throw new Error('No BNB wallet was found in this browser');
    account = await connect(wallet, cfg.bscRpc);
    await wallet.provider.request({ method: 'eth_sendTransaction', params: [{ from: account, to: s.order.vault, data: refundData(s.order.terms, s.bnbAddress, userKeys(s.seed).refundSalt) }] });
    await new Promise(r => setTimeout(r, 3000)); await step(s); persist();
  }));
}

const NAMES = { lock: 'Locking BNB', wait: 'Waiting for ZEC', prove: 'Building proof', shield: 'Shielding', settle: 'Releasing BNB', done: 'Shielded', refund: 'Stopped', refunded: 'Refunded' };
let listed = '';
function list() {
  const box = $('#pv-list'), rest = swaps.filter(s => s !== view).slice(0, 5);
  const next = `<div class="pv-list">${rest.length ? `<h3>Swaps in this browser</h3>${rest.map(s => `<button data-id="${esc(s.id)}"><span>${esc(s.amount)} tBNB</span><span class="zx-badge ${s.stage === 'done' ? 'ok' : s.stage.startsWith('refund') ? 'bad' : 'run'}">${s.failed ? 'Not locked' : NAMES[s.stage]}</span></button>`).join('')}` : ''}<label class="pv-link">Open a recovery file<input type="file" accept=".json,application/json" hidden></label></div>`;
  if (next === listed) return; box.innerHTML = listed = next;
  box.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { view = swaps.find(s => s.id === b.dataset.id); error = ''; draw(); run(view); });
  $('input', box).onchange = async e => {
    let s;
    try {
      const f = JSON.parse(await e.target.files[0].text()); if (f.type !== 'zec-route-private-recovery' || f.swap.order.vault !== cfg.vault) throw 0;
      userKeys(f.swap.seed); s = swaps.find(x => x.id === f.swap.id); if (!s) { swaps.unshift(s = f.swap); persist(); }
    } catch { view = null; error = 'That is not a recovery file for this site'; return draw(); }
    view = s; error = ''; draw(); run(s);
  };
}

try {
  cfg = await api('config'); bsc = new Bsc(cfg.bscRpc, cfg.vault); lwd = new Lightwalletd(cfg.lwd); form.amount = cfg.amounts[0];
  view = swaps.find(s => !FINAL.includes(s.stage)) || null; draw(); swaps.filter(s => !FINAL.includes(s.stage)).forEach(run);
} catch (e) { html(`<h2>The demo is not available</h2><p class="pv-note">${esc(e.message)}</p>`); }

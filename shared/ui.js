// zx client: swap card, ticker, referral, dashboard, verify. No inline scripts (CSP), no third-party deps except qrcode-generator.
import qrcode from 'qrcode-generator';
import { addrInfo } from './addr.js';
const $ = (s, r = document) => r.querySelector(s);
const h = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); } for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k)); return e; };
const EXPLORER = { btc: 'https://mempool.space/tx/', eth: 'https://etherscan.io/tx/', sol: 'https://solscan.io/tx/', zec: 'https://blockchair.com/zcash/transaction/', tron: 'https://tronscan.org/#/transaction/', base: 'https://basescan.org/tx/', arb: 'https://arbiscan.io/tx/', bsc: 'https://bscscan.com/tx/', pol: 'https://polygonscan.com/tx/', op: 'https://optimistic.etherscan.io/tx/', avax: 'https://snowtrace.io/tx/', near: 'https://nearblocks.io/txns/', doge: 'https://blockchair.com/dogecoin/transaction/', ltc: 'https://blockchair.com/litecoin/transaction/', xrp: 'https://xrpscan.com/tx/', ton: 'https://tonviewer.com/transaction/', sui: 'https://suiscan.xyz/mainnet/tx/' };
const CHAIN = { btc: 'Bitcoin', eth: 'Ethereum', zec: 'Zcash', sol: 'Solana', near: 'NEAR', base: 'Base', arb: 'Arbitrum', tron: 'Tron', bsc: 'BNB Chain', pol: 'Polygon', op: 'Optimism', avax: 'Avalanche', ton: 'TON', doge: 'Dogecoin', xrp: 'XRP Ledger', ltc: 'Litecoin', sui: 'Sui', stellar: 'Stellar', aptos: 'Aptos', cardano: 'Cardano', monad: 'Monad', bera: 'Berachain', xlayer: 'X Layer', plasma: 'Plasma', scroll: 'Scroll', hypercore: 'Hyperliquid', bch: 'Bitcoin Cash', gnosis: 'Gnosis', dash: 'Dash' };
const chainName = c => CHAIN[c] || (c || '').toUpperCase();
const POPULAR = ['zec:ZEC', 'btc:BTC', 'eth:ETH', 'eth:USDC', 'eth:USDT', 'tron:USDT', 'sol:USDC', 'sol:SOL', 'base:USDC', 'arb:USDC', 'bsc:USDT', 'eth:DAI', 'pol:USDC', 'sol:USDT', 'ton:USDT', 'avax:USDC', 'op:USDC', 'near:NEAR', 'doge:DOGE', 'ltc:LTC', 'xrp:XRP'];
const STABLE = /^(USDC|USDT|USDT0|DAI|USD1|USDe|PYUSD|FDUSD|USDS|FRAX|EURC|RLUSD|GHO|crvUSD)$/i;
const isStable = t => STABLE.test(t.symbol);
const EVM = new Set(['eth', 'base', 'arb', 'bsc', 'pol', 'op', 'avax', 'gnosis', 'bera', 'monad', 'plasma', 'xlayer', 'sonic', 'linea', 'scroll', 'zksync', 'blast', 'mantle', 'abstract', 'adi']);
const fmt = (n, d = 6) => { n = Number(n); if (!isFinite(n)) return '—'; if (n === 0) return '0'; const a = Math.abs(n); const dp = a >= 1000 ? 2 : a >= 1 ? Math.min(d, 6) : Math.min(8, d + 2); return n.toLocaleString('en-US', { maximumFractionDigits: dp }); };
const usd = v => v == null ? '' : '≈ $' + Number(v).toLocaleString('en-US', { maximumFractionDigits: v < 10 ? 2 : 0 });
const store = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };
const SID = (() => { try { let s = sessionStorage.getItem('zx_sid'); if (!s) { s = Math.random().toString(36).slice(2, 12); sessionStorage.setItem('zx_sid', s); } return s; } catch (e) { return 'na'; } })();
// referral capture: ?ref=CODE kept 30 days (also set as cookie by the server)
const REF = (() => { const q = new URLSearchParams(location.search).get('ref'); const ok = v => /^([a-z0-9]{4,16}|0x[0-9a-f]{40})$/i.test(v || ''); if (ok(q)) { store.set('zx_ref', { code: q.toLowerCase(), ts: Date.now() }); return q.toLowerCase(); } const s = store.get('zx_ref'); return s && ok(s.code) && Date.now() - s.ts < 30 * 864e5 ? s.code : ''; })();
const ev = (name, extra = {}) => { if (navigator.webdriver) return; try { const b = JSON.stringify({ ev: name, path: location.pathname, sid: SID, ref: REF || null, lang: (navigator.language || '').slice(0, 5), ...extra }); navigator.sendBeacon ? navigator.sendBeacon('/api/v1/ev', new Blob([b], { type: 'application/json' })) : fetch('/api/v1/ev', { method: 'POST', body: b, keepalive: true, headers: { 'content-type': 'application/json' } }); } catch (e) {} };
async function api(path, body, signal) {
  let res; try { res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal } : { signal }); } catch (e) { if (e.name === 'AbortError') throw e; throw new Error('Network error. Check your connection and try again.'); }
  const d = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(d.error || (res.status === 451 ? 'Not available in your region.' : 'Something went wrong (' + res.status + '). Try again.')); e.status = res.status; e.code = d.code; throw e; }
  return d;
}
const toast = (msg) => { let t = $('#zx-toast'); if (!t) { t = h('div', { id: 'zx-toast', class: 'zx-toast', role: 'status' }); document.body.append(t); } t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 1800); };
const copy = (text, label = 'Copied') => { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(label), () => { const ta = h('textarea'); ta.value = text; document.body.append(ta); ta.select(); try { document.execCommand('copy'); toast(label); } catch (e) {} ta.remove(); }); };
const copyBtn = (text, label = 'Copy', evName) => h('button', { class: 'zx-btn zx-btn-sm', type: 'button', onclick: () => { copy(text); if (evName) ev(evName); } }, label);
const txLinks = (chain, list) => { const w = h('span'); (list || []).filter(Boolean).forEach((x, i) => { if (i) w.append(' '); w.append(EXPLORER[chain] ? h('a', { href: EXPLORER[chain] + encodeURIComponent(x), target: '_blank', rel: 'noopener nofollow' }, h('code', {}, x.slice(0, 10) + '…' + x.slice(-6))) : h('code', {}, x)); }); if (!w.childNodes.length) w.append(h('span', { class: 'zx-dim' }, 'not yet')); return w; };
const tokIcon = t => { const sym = t?.symbol || '?'; const w = h('span', { class: 'zx-ti zx-tlogo', 'data-c': sym[0] }); w.append(h('img', { src: '/tokens/' + encodeURIComponent(sym) + '.svg', alt: '', width: '28', height: '28', decoding: 'async', loading: 'lazy' })); return w; };
function checkAddr(chain, a, role) { if (!a) return 'Enter your ' + role + ' address'; const r = addrInfo(chain, a, role); return r.ok ? '' : r.msg; }
const STEPS = [['PENDING_DEPOSIT', 'Waiting for deposit'], ['KNOWN_DEPOSIT_TX', 'Deposit detected'], ['PROCESSING', 'Swapping'], ['SUCCESS', 'Complete']];
const STEP_IDX = { PENDING_DEPOSIT: 0, KNOWN_DEPOSIT_TX: 1, PROCESSING: 2, SUCCESS: 3, INCOMPLETE_DEPOSIT: 1, REFUNDED: 3, FAILED: 3 };
const SHIELD_LIST = ['Open your Zcash wallet (Zashi, Zingo or Ywallet) and wait for ~3 confirmations.', 'Tap "Shield" / "Move to shielded" to send the transparent balance into the Orchard pool.', 'Wait ~10 confirmations, then spend from your shielded balance.'];
const plain = v => { const s = String(v ?? ''); if (!/^\d*\.?\d*$/.test(s)) return s; const [a, b = ''] = s.split('.'); const t = b.slice(0, 8).replace(/0+$/, ''); return t ? a + '.' + t : a; };
const money = v => v == null || !isFinite(v) ? '—' : '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: v < 100 ? 2 : 0, maximumFractionDigits: v < 100 ? 2 : 0 });
const keyOf = t => t ? t.blockchain + ':' + t.symbol : '';
const live = t => !/DEPRECATED/i.test(t.symbol);
// device-only swap history (localStorage; never sent anywhere)
const HIST = {
  all: () => (store.get('zx_hist') || []).filter(x => x && x.id),
  put(x) { const l = HIST.all().filter(y => y.id !== x.id); l.unshift(x); store.set('zx_hist', l.slice(0, 12)); paintHist(); },
  upd(id, patch) { const l = HIST.all(); const i = l.findIndex(y => y.id === id); if (i >= 0) { l[i] = { ...l[i], ...patch }; store.set('zx_hist', l); paintHist(); } }
};
function paintHist() {
  const box = $('#zx-hist'); if (!box) return; const l = HIST.all();
  box.hidden = !l.length; if (!l.length) return;
  const badge = s => h('span', { class: 'zx-badge ' + (s === 'SUCCESS' ? 'ok' : s === 'REFUNDED' || s === 'FAILED' ? 'bad' : 'run') }, s === 'SUCCESS' ? 'Complete' : s === 'REFUNDED' ? 'Refunded' : s === 'FAILED' ? 'Failed' : 'In progress');
  box.replaceChildren(h('div', { class: 'zx-hhead' }, h('b', {}, 'Your swaps on this device'), h('button', { class: 'zx-link', type: 'button', onclick: () => { if (confirm('Clear the swap list stored in this browser? Receipts stay available by link.')) { store.del('zx_hist'); paintHist(); } } }, 'Clear')),
    ...l.map(x => h('a', { class: 'zx-hrow', href: '/s/' + x.id }, h('span', {}, h('b', {}, x.amountIn + ' ' + x.fromSym), ' → ', x.amountOut ? fmt(x.amountOut) + ' ' + x.toSym : x.toSym), h('span', { class: 'zx-dim' }, new Date(x.ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })), badge(x.status))),
    h('p', { class: 'zx-small' }, 'Stored only in this browser so you can find receipts again. Nothing is uploaded.'));
}
// shared market state (ZEC/USD reference price from a public exchange)
const MKT = { last: null, subs: new Set(), set(v) { this.last = v; this.subs.forEach(f => { try { f(v); } catch (e) {} }); } };

// ---------------- swap card ----------------
function swapCard(root) {
  const S = { tokens: [], from: null, to: null, amount: '', mode: 'in', est: null, estErr: '', loading: false, step: 'price', slip: 100, ctl: null, timer: null, refresh: null, swap: null, poll: null, shown: new Set(), cmp: null, invert: false };
  const card = h('div', { class: 'zx-card', 'aria-live': 'polite' });
  root.replaceChildren(card);
  const tokBtn = side => h('button', { class: 'zx-tokbtn', type: 'button', 'aria-label': side === 'from' ? 'Choose the token you pay with' : 'Choose the token you receive', onclick: () => picker(side) });
  const fromBtn = tokBtn('from'), toBtn = tokBtn('to');
  const amt = h('input', { class: 'zx-amt', inputmode: 'decimal', placeholder: '0', autocomplete: 'off', 'aria-label': 'Amount you pay', maxlength: '24' });
  const outInp = h('input', { class: 'zx-amt zx-out', inputmode: 'decimal', placeholder: '0', autocomplete: 'off', 'aria-label': 'Amount you receive (type to set an exact amount)', maxlength: '24' });
  const inUsd = h('span', { class: 'zx-sub' }), outUsd = h('span', { class: 'zx-sub' });
  const exactTag = h('span', { class: 'zx-tag', hidden: true, title: 'You set the amount you receive; the amount to pay is calculated' }, 'exact');
  const chips = h('div', { class: 'zx-quick', role: 'group', 'aria-label': 'Quick amounts' });
  const flip = h('button', { class: 'zx-flip', type: 'button', 'aria-label': 'Swap direction', onclick: () => { [S.from, S.to] = [S.to, S.from]; flip.classList.toggle('spin'); S.mode = 'in'; outInp.value = ''; paintTok(); requote(true); } }, h('span', { 'aria-hidden': 'true' }, '⇅'));
  const details = h('div', { class: 'zx-details' });
  const tools = h('div', { class: 'zx-tools', hidden: true });
  const cmpBox = h('div', { class: 'zx-cmp', hidden: true });
  const errBox = h('div', { class: 'zx-err', role: 'alert', hidden: true });
  const cta = h('button', { class: 'zx-cta', type: 'button', disabled: true }, 'Enter an amount');
  const slipSeg = h('div', { class: 'zx-seg', role: 'group', 'aria-label': 'Max slippage' }, ...[50, 100, 200, 300].map(v => h('button', { type: 'button', class: v === 100 ? 'on' : '', 'aria-pressed': v === 100 ? 'true' : 'false', onclick: e => { S.slip = v; slipSeg.querySelectorAll('button').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); }); e.currentTarget.classList.add('on'); e.currentTarget.setAttribute('aria-pressed', 'true'); paintDetails(); } }, v / 100 + '%')));
  const shareBtn = h('button', { class: 'zx-icon', type: 'button', 'aria-label': 'Share this quote', title: 'Share this quote', onclick: () => shareQuote() }, '↗');
  const head = h('div', { class: 'zx-head' }, h('b', {}, 'Swap'), h('div', { class: 'zx-hacts' }, shareBtn, h('details', { class: 'zx-set' }, h('summary', { 'aria-label': 'Settings' }, '⚙'), h('div', { class: 'zx-setp' }, h('span', { class: 'zx-lbl' }, 'Max slippage'), slipSeg, h('p', { class: 'zx-small' }, 'If the price moves more than this before your deposit settles, the swap is refunded instead of filled at a worse rate.')))));
  const pricePane = h('div', {}, head,
    h('div', { class: 'zx-panel' }, h('div', { class: 'zx-lbl' }, 'You pay'), h('div', { class: 'zx-row' }, amt, fromBtn), h('div', { class: 'zx-subrow' }, inUsd, chips)),
    h('div', { class: 'zx-flipw' }, flip),
    h('div', { class: 'zx-panel' }, h('div', { class: 'zx-lbl' }, 'You receive ', exactTag), h('div', { class: 'zx-row' }, outInp, toBtn), h('div', { class: 'zx-subrow' }, outUsd)),
    details, tools, cmpBox);
  // address step
  const rcpt = h('textarea', { class: 'zx-in zx-addrin', rows: '1', wrap: 'soft', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', id: 'zx-rcpt' });
  const refund = h('textarea', { class: 'zx-in zx-addrin', rows: '1', wrap: 'soft', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', id: 'zx-refund' });
  const rLbl = h('label', { class: 'zx-lbl', for: 'zx-rcpt' }), fLbl = h('label', { class: 'zx-lbl', for: 'zx-refund' });
  const rErr = h('div', { class: 'zx-ferr', id: 'zx-rcpt-msg', 'aria-live': 'polite' }), fErr = h('div', { class: 'zx-ferr', id: 'zx-refund-msg', 'aria-live': 'polite' });
  rcpt.setAttribute('aria-describedby', 'zx-rcpt-msg'); refund.setAttribute('aria-describedby', 'zx-refund-msg');
  const zhint = h('p', { class: 'zx-hint', hidden: true }, 'ZEC goes to a transparent t1… address (a NEAR Intents limit). After it arrives, shield it in your wallet. u1…, zs1… and tex1… addresses are rejected here on purpose.');
  const fhint = h('p', { class: 'zx-hint' }, 'Refund address: if the price moves past your slippage or the deposit is short, NEAR Intents sends your funds back here. Use a wallet you control on the same network you send from, not an exchange account.');
  const agree = h('input', { type: 'checkbox', id: 'zx-agree' });
  const summary = h('div', { class: 'zx-sum' });
  const back = h('button', { class: 'zx-link', type: 'button', onclick: () => setStep('price') }, '← Change amount');
  const pasteBtn = inp => navigator.clipboard?.readText ? h('button', { class: 'zx-paste', type: 'button', onclick: async () => { try { inp.value = (await navigator.clipboard.readText()).trim(); inp.dispatchEvent(new Event('input')); } catch (e) {} } }, 'Paste') : null;
  const addrPane = h('div', { hidden: true }, h('div', { class: 'zx-head' }, back, h('span', { class: 'zx-stepn' }, 'Step 2 of 3')), summary,
    rLbl, h('div', { class: 'zx-inw' }, rcpt, pasteBtn(rcpt)), rErr, zhint, fLbl, h('div', { class: 'zx-inw' }, refund, pasteBtn(refund)), fErr, fhint,
    h('label', { class: 'zx-agree', for: 'zx-agree' }, agree, h('span', {}, 'These are my own addresses. I agree to the ', h('a', { href: '/terms', target: '_blank' }, 'Terms'), ' and ', h('a', { href: '/aup', target: '_blank' }, 'Acceptable Use Policy'), '.')));
  const depPane = h('div', { hidden: true });
  card.append(pricePane, addrPane, depPane, errBox, cta);
  const showErr = m => { errBox.textContent = m || ''; errBox.hidden = !m; };
  function paintTok() {
    for (const [b, t] of [[fromBtn, S.from], [toBtn, S.to]]) b.replaceChildren(tokIcon(t), h('span', { class: 'zx-tsw' }, h('span', { class: 'zx-tsym' }, t ? t.symbol : 'Select'), h('span', { class: 'zx-tch' }, t ? chainName(t.blockchain) : '')), h('i', { class: 'zx-car' }));
    zhint.hidden = !(S.to?.blockchain === 'zec' || S.from?.blockchain === 'zec');
    paintChips();
  }
  function paintChips() {
    chips.replaceChildren(); const p = S.from?.price; if (!p) return;
    for (const u of [50, 100, 250, 1000]) chips.append(h('button', { type: 'button', class: 'zx-qc', onclick: () => { const d = Math.min(S.from.decimals, p > 1000 ? 6 : p > 1 ? 4 : 2); amt.value = String(Number((u / p).toFixed(d))); S.mode = 'in'; requote(true); ev('quick_amt', { meta: String(u) }); } }, '$' + u.toLocaleString('en-US')));
  }
  function setStep(s) {
    S.step = s; if (s !== 'price') requestAnimationFrame(() => { const r = card.getBoundingClientRect(); if (r.top < 0 || r.top > innerHeight * 0.45) card.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' }); });
    pricePane.hidden = s !== 'price'; addrPane.hidden = s !== 'addr'; depPane.hidden = s !== 'deposit'; cta.hidden = s === 'deposit';
    if (s === 'addr') {
      rLbl.textContent = 'Your ' + S.to.symbol + ' receive address (' + chainName(S.to.blockchain) + ')'; rcpt.placeholder = S.to.blockchain === 'zec' ? 't1…' : EVM.has(S.to.blockchain) ? '0x…' : 'Address on ' + chainName(S.to.blockchain);
      fLbl.textContent = 'Refund address on ' + chainName(S.from.blockchain); refund.placeholder = S.from.blockchain === 'zec' ? 't1…' : EVM.has(S.from.blockchain) ? '0x…' : 'Your ' + S.from.symbol + ' address';
      const e = S.est; summary.replaceChildren(h('div', {}, h('b', {}, fmt(e.amountIn) + ' ' + S.from.symbol), ' → ', h('b', {}, (S.mode === 'out' ? '' : '≈ ') + fmt(e.amountOut) + ' ' + S.to.symbol)), h('div', { class: 'zx-sub' }, 'All-in cost ' + (e.allInCostPct != null ? e.allInCostPct.toFixed(2) + '%' : '—') + ' · min. ' + (e.minAmountOut ? fmt(e.minAmountOut) + ' ' + S.to.symbol : '—') + ' · ~' + eta(e.etaSeconds)));
      setTimeout(() => { rcpt.focus(); rcpt._fit?.(); refund._fit?.(); }, 50); validate();
    }
    paintCta();
  }
  const eta = s => !s ? 'a few min' : s < 90 ? '1 min' : Math.round(s / 60) + ' min';
  function paintDetails() {
    details.replaceChildren(); const e = S.est; tools.hidden = !e;
    if (S.loading && !e) { details.append(h('div', { class: 'zx-skel' }), h('div', { class: 'zx-skel w60' })); return; }
    if (!e) return;
    const row = (a, b, cls, title) => h('div', { class: 'zx-dr' + (cls ? ' ' + cls : ''), title: title || null }, h('span', {}, a), h('span', {}, b));
    const rateTxt = S.invert && e.rate ? '1 ' + e.to.symbol + ' ≈ ' + fmt(1 / e.rate) + ' ' + e.from.symbol : '1 ' + e.from.symbol + ' ≈ ' + fmt(e.rate) + ' ' + e.to.symbol;
    const rateBtn = h('button', { class: 'zx-rate', type: 'button', title: 'Flip rate', onclick: () => { S.invert = !S.invert; paintDetails(); } }, rateTxt, ' ⇄');
    const inUsdV = e.amountInUsd, feeUsd = inUsdV ? inUsdV * e.fees.totalBps / 10000 : null;
    const spreadUsd = inUsdV && e.amountOutUsd != null ? Math.max(0, inUsdV - e.amountOutUsd - (feeUsd || 0)) : null;
    details.append(h('div', { class: 'zx-dr' }, h('span', {}, 'Rate'), rateBtn));
    // effective ZEC price vs exchange reference (only when one side is ZEC and we have a market price)
    const m = MKT.last; const zecSide = e.to.chain === 'zec' ? 'buy' : e.from.chain === 'zec' ? 'sell' : null;
    if (zecSide && m && m.last && inUsdV && e.amountOutUsd) {
      const zecAmt = zecSide === 'buy' ? Number(e.amountOut) : Number(e.amountIn), usdAmt = zecSide === 'buy' ? inUsdV : e.amountOutUsd;
      const eff = usdAmt / zecAmt, diff = (eff / m.last - 1) * 100;
      details.append(row('Your ZEC price', money(eff) + ' (' + (diff >= 0 ? '+' : '') + diff.toFixed(2) + '% vs ' + m.source + ' ' + money(m.last) + ')', '', 'Effective price per ZEC in this quote, compared with the public exchange spot price'));
    }
    const fb = h('details', { class: 'zx-fees' }, h('summary', {}, h('span', {}, 'Total cost'), h('span', { class: e.allInCostPct > 3 ? 'warn' : '' }, (e.allInCostPct != null ? e.allInCostPct.toFixed(2) + '%' : '—') + (inUsdV && e.amountOutUsd ? ' · ' + money(Math.max(feeUsd || 0, inUsdV - e.amountOutUsd)) : ''))),
      row('Routing fee (' + (e.fees.totalBps / 100).toFixed(2) + '% flat)', feeUsd != null ? '≈ ' + money(feeUsd) : (e.fees.totalBps / 100).toFixed(2) + '%'),
      e.referral ? row('', 'Part of the fee goes to the referrer (' + e.referral + '), not extra') : null,
      row('NEAR Intents 1Click fee', e.fees.oneclickBps ? (e.fees.oneclickBps / 100).toFixed(2) + '%' : 'none'),
      row('Market spread & network', spreadUsd != null ? '≈ ' + money(spreadUsd) : '—', '', 'Market maker spread plus destination network costs, measured as quoted input value minus output value minus our fee'),
      h('p', { class: 'zx-small' }, 'USD values use NEAR Intents prices. Your own wallet\'s gas to send the deposit is extra.'));
    details.append(fb,
      row('Minimum received', e.minAmountOut ? fmt(e.minAmountOut) + ' ' + e.to.symbol : 'shown at confirm', '', 'With ' + (S.slip / 100) + '% max slippage set at confirm; below this, the swap refunds instead'),
      row('Estimated time', '~' + eta(e.etaSeconds)));
    for (const w of e.warnings || []) details.append(h('div', { class: 'zx-warn' }, w));
    details.append(h('div', { class: 'zx-prov' }, h('span', { class: 'zx-dot' }), 'Live quote from ', h('a', { href: 'https://docs.near-intents.org/', target: '_blank', rel: 'noopener' }, 'NEAR Intents'), ' market makers · auto-refresh 25s'));
  }
  MKT.subs.add(() => { if (S.step === 'price') paintDetails(); });
  function paintCta() {
    cta.classList.remove('loading');
    if (S.step === 'price') {
      const v = S.mode === 'in' ? amt.value : outInp.value;
      if (!v || Number(v) <= 0) { cta.disabled = true; cta.textContent = 'Enter an amount'; }
      else if (S.loading) { cta.disabled = true; cta.textContent = 'Finding best price…'; cta.classList.add('loading'); }
      else if (S.estErr) { cta.disabled = true; cta.textContent = 'No price for this amount'; }
      else if (S.est) { cta.disabled = false; cta.textContent = 'Continue'; }
    } else if (S.step === 'addr') { cta.disabled = false; cta.textContent = 'Get deposit address'; }
  }
  function requote(now) {
    clearTimeout(S.timer); S.ctl?.abort(); showErr('');
    const src = S.mode === 'in' ? amt : outInp, other = S.mode === 'in' ? outInp : amt;
    exactTag.hidden = S.mode !== 'out';
    S.amount = src.value.trim().replace(',', '.');
    if (!S.from || !S.to || !S.amount || !/^\d*\.?\d+$/.test(S.amount) || Number(S.amount) <= 0) { S.est = null; S.estErr = ''; other.value = ''; inUsd.textContent = ''; outUsd.textContent = ''; S.loading = false; cmpBox.hidden = true; paintDetails(); paintCta(); return; }
    S.loading = true; other.classList.add('zx-shimmer'); paintDetails(); paintCta();
    if (S.mode === 'in' && S.from.price) inUsd.textContent = usd(Number(S.amount) * S.from.price);
    S.timer = setTimeout(async () => {
      const ctl = S.ctl = new AbortController();
      try {
        const qs = new URLSearchParams({ from: S.from.assetId, to: S.to.assetId, amount: S.amount }); if (S.mode === 'out') qs.set('mode', 'exact_out'); if (REF) qs.set('ref', REF);
        const e = await api('/api/v1/quote?' + qs, null, ctl.signal);
        if (ctl !== S.ctl) return;
        S.est = e; S.estErr = '';
        if (S.mode === 'in') outInp.value = plain(e.amountOut); else amt.value = plain(e.amountIn);
        outUsd.textContent = usd(e.amountOutUsd); inUsd.textContent = usd(e.amountInUsd);
        const k = S.from.assetId + S.to.assetId; if (!S.shown.has(k)) { S.shown.add(k); ev('est_shown', { meta: S.from.symbol + '>' + S.to.symbol + ':' + Math.round(e.amountInUsd || 0) + (S.mode === 'out' ? ':out' : '') }); }
        if (!cmpBox.hidden && S.cmp) runCompare(true);
      } catch (e) { if (e.name === 'AbortError') return; S.est = null; S.estErr = e.message; other.value = ''; outUsd.textContent = ''; showErr(e.message); }
      S.loading = false; other.classList.remove('zx-shimmer'); paintDetails(); paintCta();
    }, now ? 0 : 400);
  }
  amt.addEventListener('input', () => { amt.value = amt.value.replace(/[^0-9.,]/g, ''); S.mode = 'in'; requote(); });
  outInp.addEventListener('input', () => { outInp.value = outInp.value.replace(/[^0-9.,]/g, ''); S.mode = 'out'; requote(); });
  S.refresh = setInterval(() => { if (S.step === 'price' && S.est && !document.hidden && !S.loading) requote(true); }, 25000);
  // route comparison
  const cmpBtn = h('button', { class: 'zx-tool', type: 'button', 'aria-expanded': 'false', onclick: () => { if (cmpBox.hidden) { cmpBox.hidden = false; cmpBtn.setAttribute('aria-expanded', 'true'); runCompare(); ev('compare'); } else { cmpBox.hidden = true; cmpBtn.setAttribute('aria-expanded', 'false'); } } }, '⚖ Compare stablecoin routes');
  const share2 = h('button', { class: 'zx-tool', type: 'button', onclick: () => shareQuote() }, '↗ Share quote');
  tools.append(cmpBtn, share2);
  function cmpParams() {
    const f = S.from, t = S.to; if (!f || !t) return null;
    if (t.blockchain === 'zec' || (!isStable(t) && isStable(f))) return { side: 'buy', asset: t.assetId };
    if (f.blockchain === 'zec' || (!isStable(f) && isStable(t))) return { side: 'sell', asset: f.assetId };
    return null;
  }
  async function runCompare(silent) {
    const pr = cmpParams(); const usdV = S.est?.amountInUsd || 100;
    if (!pr) { cmpBox.replaceChildren(h('p', { class: 'zx-small' }, 'Route comparison works when one side is ZEC (or another non-stablecoin) and the other is a stablecoin.')); return; }
    if (!silent) cmpBox.replaceChildren(h('div', { class: 'zx-cmphead' }, h('b', {}, 'Checking ' + 17 + ' stablecoin routes…')), h('div', { class: 'zx-skel' }), h('div', { class: 'zx-skel w60' }), h('div', { class: 'zx-skel' }));
    try {
      const qs = new URLSearchParams({ side: pr.side, asset: pr.asset, usd: String(Math.max(5, Math.round(usdV * 100) / 100)) }); if (REF) qs.set('ref', REF);
      const d = await api('/api/v1/compare?' + qs); S.cmp = d;
      cmpBox.replaceChildren(routeRows(d, S.tokens, { limit: 5, current: pr.side === 'buy' ? S.from?.assetId : S.to?.assetId, onPick: r => { const t = S.tokens.find(x => x.assetId === r.asset); if (!t) return; if (d.side === 'buy') { S.from = t; amt.value = plain(r.amountIn); } else { S.to = t; } S.mode = 'in'; paintTok(); requote(true); ev('compare_pick', { meta: keyOf(t) }); } }));
    } catch (e) { cmpBox.replaceChildren(h('div', { class: 'zx-err' }, e.message)); }
  }
  function shareQuote() {
    if (!S.from || !S.to) return;
    const v = (S.mode === 'in' ? amt.value : outInp.value).trim();
    const qs = new URLSearchParams({ from: keyOf(S.from), to: keyOf(S.to) }); if (v) qs.set('amount', v); if (S.mode === 'out') qs.set('mode', 'out'); if (REF) qs.set('ref', REF);
    const link = location.origin + location.pathname + '?' + qs;
    const text = (v ? (S.mode === 'out' ? 'Get ' + v + ' ' + S.to.symbol + ' with ' + S.from.symbol : v + ' ' + S.from.symbol + ' → ' + S.to.symbol) : S.from.symbol + ' → ' + S.to.symbol) + ': live non-custodial quote';
    ev('share_quote');
    if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title: document.title, text, url: link }).catch(() => {}); else copy(link, 'Quote link copied');
  }
  function validate() {
    const show = (inp, el, chain, role) => { const v = inp.value.trim(); const r = addrInfo(chain, v, role); inp.classList.toggle('ok', !!v && r.ok); inp.classList.toggle('bad', !!v && !r.ok); el.className = 'zx-ferr' + (v ? ' ' + r.tone : ''); el.replaceChildren(...(v ? [r.kind ? h('span', { class: 'zx-kind' }, r.kind) : null, r.msg].filter(Boolean) : [])); return r.ok; };
    const a = show(rcpt, rErr, S.to.blockchain, 'receive'), b = show(refund, fErr, S.from.blockchain, 'refund');
    zhint.hidden = !(S.to?.blockchain === 'zec' || S.from?.blockchain === 'zec') || (a && S.to?.blockchain === 'zec');
    if (a && b && rcpt.value.trim() && rcpt.value.trim() === refund.value.trim() && S.from.blockchain !== S.to.blockchain) { fErr.className = 'zx-ferr bad'; fErr.textContent = 'The refund address must be on ' + chainName(S.from.blockchain) + '.'; return false; }
    return a && b;
  }
  rcpt.addEventListener('input', validate); refund.addEventListener('input', validate);
  for (const a of [rcpt, refund]) { const fit = () => { if (/\s/.test(a.value)) { const p0 = a.selectionStart; a.value = a.value.replace(/\s+/g, ''); try { a.setSelectionRange(p0, p0); } catch (e) {} } a.style.height = 'auto'; a.style.height = (a.scrollHeight + 2) + 'px'; }; a.addEventListener('input', fit); a.addEventListener('focus', fit); a._fit = fit; a.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); }); }
  cta.addEventListener('click', async () => {
    showErr('');
    if (S.step === 'price' && S.est) { ev('continue'); setStep('addr'); return; }
    if (S.step !== 'addr') return;
    if (!validate()) { showErr(checkAddr(S.to.blockchain, rcpt.value.trim(), 'receive') || checkAddr(S.from.blockchain, refund.value.trim(), 'refund') || fErr.textContent || 'Check the addresses'); return; }
    if (!agree.checked) { showErr('Please confirm the addresses are yours and accept the Terms.'); return; }
    cta.disabled = true; cta.textContent = 'Creating your deposit address…'; cta.classList.add('loading'); ev('swap_req');
    try {
      const body = { via: 'ui', from: S.from.assetId, to: S.to.assetId, amount: S.amount, recipient: rcpt.value.trim(), refundTo: refund.value.trim(), slippage: S.slip, ref: REF || undefined };
      if (S.mode === 'out') body.mode = 'exact_out';
      const d = await api('/api/v1/swap', body);
      store.set('zx_swap', { id: d.id, d, ts: Date.now() }); history.replaceState(null, '', location.pathname + '?swap=' + d.id);
      HIST.put({ id: d.id, ts: Date.now(), amountIn: d.amountIn, fromSym: d.from.symbol, toSym: d.to.symbol, amountOut: d.amountOut, status: 'PENDING_DEPOSIT' });
      showDeposit(d);
    } catch (e) { ev('swap_err', { meta: (e.code || '') + ':' + (e.message || '').slice(0, 120) }); showErr(e.message); paintCta(); }
  });

  // token picker
  function picker(side) {
    const ov = h('div', { class: 'zx-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Select a token' });
    const q = h('input', { class: 'zx-in', placeholder: 'Search token or network (e.g. USDT tron)', autocomplete: 'off', 'aria-label': 'Search tokens' });
    const list = h('div', { class: 'zx-tlist', role: 'listbox' });
    const opener = document.activeElement;
    const close = () => { ov.classList.remove('on'); setTimeout(() => ov.remove(), 160); document.removeEventListener('keydown', esc); try { opener?.focus(); } catch (e) {} };
    const esc = e => { if (e.key === 'Escape') close(); };
    const pick = t => { const rec = (store.get('zx_recent') || []).filter(k => k !== keyOf(t)); rec.unshift(keyOf(t)); store.set('zx_recent', rec.slice(0, 6)); if (side === 'from') { if (S.to && t.assetId === S.to.assetId) S.to = S.from; S.from = t; } else { if (S.from && t.assetId === S.from.assetId) S.from = S.to; S.to = t; } S.mode = 'in'; paintTok(); close(); requote(true); };
    let filt = 'all';
    const segs = [['all', 'All'], ['stable', 'Stablecoins'], ['zec', 'ZEC']];
    const seg = h('div', { class: 'zx-chips' }, ...segs.map(([k, l]) => h('button', { class: 'zx-chip', type: 'button', 'data-k': k, onclick: () => { filt = k; draw(); } }, l)));
    const pop = POPULAR.map(k => S.tokens.find(t => keyOf(t) === k)).filter(Boolean);
    const recent = (store.get('zx_recent') || []).map(k => S.tokens.find(t => keyOf(t) === k)).filter(Boolean);
    const draw = () => {
      const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean); list.replaceChildren();
      seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === filt));
      let base = S.tokens.filter(live); if (filt === 'stable') base = base.filter(isStable); if (filt === 'zec') base = base.filter(t => t.symbol === 'ZEC');
      const hay = t => (t.symbol + ' ' + chainName(t.blockchain) + ' ' + t.blockchain).toLowerCase();
      const score = t => { const sy = t.symbol.toLowerCase(); const pi = pop.indexOf(t); return (words.some(w => sy === w) ? 0 : words.some(w => sy.startsWith(w)) ? 100 : 200) + (pi >= 0 ? pi : 50) + (t.blockchain === 'near' ? 30 : 0); };
      const items = words.length ? base.filter(t => words.every(w => hay(t).includes(w))).sort((a, b) => score(a) - score(b)).slice(0, 80) : [...new Set([...recent.filter(t => base.includes(t)), ...pop.filter(t => base.includes(t)), ...base.slice().sort((a, b) => a.symbol.localeCompare(b.symbol) || chainName(a.blockchain).localeCompare(chainName(b.blockchain)))])].slice(0, 140);
      if (!items.length) list.append(h('div', { class: 'zx-dim zx-pad' }, 'No token matches "' + q.value.trim() + '".'));
      const cur = side === 'from' ? S.from : S.to;
      for (const t of items) list.append(h('button', { class: 'zx-titem' + (t === cur ? ' cur' : ''), type: 'button', role: 'option', 'aria-selected': t === cur ? 'true' : 'false', onclick: () => pick(t) }, tokIcon(t), h('span', {}, h('b', {}, t.symbol), h('small', {}, chainName(t.blockchain) + (recent.includes(t) ? ' · recent' : ''))), h('span', { class: 'zx-dim' }, t.price ? '$' + fmt(t.price, 4) : '')));
    };
    ov.append(h('div', { class: 'zx-mbox' }, h('div', { class: 'zx-mhead' }, h('b', {}, side === 'from' ? 'You pay with' : 'You receive'), h('button', { class: 'zx-x', type: 'button', 'aria-label': 'Close', onclick: close }, '×')), q, seg, list, h('p', { class: 'zx-small zx-pad' }, S.tokens.filter(live).length + ' assets on ' + new Set(S.tokens.map(t => t.blockchain)).size + ' networks via NEAR Intents')));
    ov.addEventListener('click', e => { if (e.target === ov) close(); }); document.addEventListener('keydown', esc);
    q.addEventListener('input', draw); q.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = list.querySelector('button'); if (b) b.click(); } });
    draw(); document.body.append(ov); requestAnimationFrame(() => ov.classList.add('on')); setTimeout(() => q.focus(), 60);
  }
  // deposit + tracking
  function showDeposit(d) {
    setStep('deposit'); clearInterval(S.poll);
    const qr = qrcode(0, 'M'); qr.addData(d.depositAddress); qr.make();
    const qrImg = h('img', { class: 'zx-qr', alt: 'QR code of the deposit address', src: qr.createDataURL(5, 2), width: '180', height: '180' });
    const stepper = h('ol', { class: 'zx-steps' }, ...STEPS.map(([, l]) => h('li', {}, h('i', {}), h('span', {}, l))));
    const bar = h('div', { class: 'zx-bar' }, h('i', {}));
    const stText = h('div', { class: 'zx-st' }, 'Waiting for your deposit…');
    const elapsed = h('span', { class: 'zx-dim' });
    const cd = h('span', { class: 'zx-cd' });
    const txIn = h('input', { class: 'zx-in', placeholder: 'Optional: deposit tx hash (speeds up detection)', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Deposit transaction hash' });
    const txBtn = h('button', { class: 'zx-btn', type: 'button', onclick: async () => { try { await api('/api/v1/submit', { id: d.id, txHash: txIn.value.trim() }); txBtn.textContent = 'Submitted ✓'; } catch (e) { toast(e.message); } } }, 'Submit');
    const txRow = h('div', { class: 'zx-dr', hidden: true }, h('span', {}, 'Deposit tx'), h('span', {}));
    const canNotify = 'Notification' in window;
    const notifyBtn = canNotify && Notification.permission !== 'denied' ? h('button', { class: 'zx-btn zx-btn-sm', type: 'button', onclick: async () => { try { const p = await Notification.requestPermission(); notifyBtn.textContent = p === 'granted' ? '🔔 We\'ll notify you' : 'Notifications blocked'; notifyBtn.disabled = true; ev('notify_opt'); } catch (e) {} } }, Notification.permission === 'granted' ? '🔔 Notifications on' : '🔔 Notify me when done') : null;
    if (notifyBtn && Notification.permission === 'granted') notifyBtn.disabled = true;
    const result = h('div', { class: 'zx-result', hidden: true });
    const box = h('div', { class: 'zx-dep' },
      h('div', { class: 'zx-dephead' }, h('b', {}, 'Step 3 · Send exactly'), cd),
      h('div', { class: 'zx-sendamt' }, h('span', {}, d.amountIn + ' ' + d.from.symbol), copyBtn(String(d.amountIn), 'Copy amount')),
      h('div', { class: 'zx-sub' }, 'on the ', h('b', {}, chainName(d.from.chain)), ' network, to this one-time address:'),
      h('div', { class: 'zx-depaddr' }, qrImg, h('div', {}, h('code', { class: 'zx-addr' }, d.depositAddress), copyBtn(d.depositAddress, 'Copy address', 'copy_addr'))),
      d.depositMemo ? h('div', { class: 'zx-memo' }, h('b', {}, 'Memo / tag (required): '), h('code', {}, d.depositMemo), copyBtn(d.depositMemo, 'Copy memo')) : null,
      h('div', { class: 'zx-dr' }, h('span', {}, 'You receive (est.)'), h('span', {}, '≈ ' + fmt(d.amountOut) + ' ' + d.to.symbol)),
      h('div', { class: 'zx-dr' }, h('span', {}, 'Minimum received'), h('span', {}, fmt(d.minAmountOut) + ' ' + d.to.symbol)),
      h('p', { class: 'zx-warn' }, 'Only send ' + d.from.symbol + ' on ' + chainName(d.from.chain) + '. Other assets or networks may be lost. If the swap cannot complete, it is refunded to your refund address.'),
      h('div', { class: 'zx-track' }, h('div', { class: 'zx-trackh' }, h('b', {}, 'Live status'), elapsed), bar, stepper, stText, txRow),
      h('div', { class: 'zx-inw' }, txIn, txBtn),
      h('div', { class: 'zx-ractions' }, notifyBtn, copyBtn(location.origin + '/s/' + d.id, 'Copy tracking link')),
      h('div', { class: 'zx-sub' }, 'Swap ID ', h('code', {}, d.id), ' · ', h('a', { href: '/s/' + d.id, target: '_blank' }, 'Receipt'), ' · You can close this page; it resumes when you come back.'));
    depPane.replaceChildren(box, result);
    const dl = Date.parse(d.deadline), t0 = (store.get('zx_swap') || {}).ts || Date.now(), baseTitle = document.title;
    const tick = () => { const s = Math.max(0, Math.floor((dl - Date.now()) / 1000)); cd.textContent = s ? 'Deposit within ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : 'Deadline passed'; const el = Math.floor((Date.now() - t0) / 1000); elapsed.textContent = Math.floor(el / 60) + 'm ' + String(el % 60).padStart(2, '0') + 's elapsed'; };
    tick(); const cdT = setInterval(tick, 1000);
    let delay = 8000; const started = Date.now();
    const poll = async () => {
      try {
        const s = await api('/api/v1/status/' + d.id);
        const i = STEP_IDX[s.status] ?? 0; stepper.querySelectorAll('li').forEach((li, k) => { li.className = k < i ? 'done' : k === i ? (s.final ? 'done' : 'cur') : ''; });
        bar.firstChild.style.width = (s.final ? 100 : [8, 40, 72, 100][i]) + '%';
        const label = ({ PENDING_DEPOSIT: 'Waiting for your deposit…', KNOWN_DEPOSIT_TX: 'Deposit seen on-chain, waiting for confirmations…', PROCESSING: 'Market makers are filling your swap…', INCOMPLETE_DEPOSIT: 'Deposit was below the quoted amount — it will be refunded.', SUCCESS: 'Complete!', REFUNDED: 'Refunded to your refund address.', FAILED: 'Failed. Contact support with your swap ID.' })[s.status] || s.status;
        stText.textContent = label; document.title = (s.final ? (s.status === 'SUCCESS' ? '✓ ' : '↺ ') : '⏳ ') + label.replace(/…$/, '') + ' · ' + baseTitle;
        if (s.originTx && s.originTx.length) { txRow.hidden = false; txRow.lastChild.replaceChildren(txLinks(d.from.chain, s.originTx)); }
        HIST.upd(d.id, { status: s.status, amountOut: s.amountOut || d.amountOut });
        if (s.final) { clearInterval(cdT); if (canNotify && Notification.permission === 'granted' && document.hidden) { try { new Notification(s.status === 'SUCCESS' ? 'Swap complete' : 'Swap ' + s.status.toLowerCase(), { body: s.status === 'SUCCESS' ? 'Received ' + (s.amountOut || d.amountOut) + ' ' + d.to.symbol : label, icon: '/favicon.svg' }); } catch (e) {} } finish(d, s, box, result); return; }
      } catch (e) {}
      if (Date.now() - started > 600000) delay = 20000;
      S.poll = setTimeout(poll, delay);
    };
    poll();
  }
  function finish(d, s, live, result) {
    store.del('zx_swap'); const ok = s.status === 'SUCCESS';
    live.querySelector('.zx-depaddr')?.remove(); live.querySelector('.zx-sendamt')?.remove(); live.querySelectorAll('.zx-inw,.zx-warn,.zx-dephead,.zx-memo').forEach(x => x.remove());
    const link = location.origin + '/s/' + d.id;
    result.hidden = false; result.replaceChildren(
      h('div', { class: 'zx-big ' + (ok ? 'ok' : 'bad') }, ok ? '✓' : '↺'),
      h('h3', {}, ok ? 'Received ' + (s.amountOut || d.amountOut) + ' ' + d.to.symbol : s.status === 'REFUNDED' ? 'Refunded' + (s.refundedAmount ? ': ' + s.refundedAmount + ' ' + d.from.symbol : '') : 'Swap failed'),
      h('div', { class: 'zx-dr' }, h('span', {}, 'Deposit tx'), txLinks(d.from.chain, s.originTx)),
      h('div', { class: 'zx-dr' }, h('span', {}, ok ? 'Payout tx' : 'Refund / payout tx'), txLinks(d.to.chain, s.destinationTx)),
      ok && d.to.chain === 'zec' ? h('div', { class: 'zx-shield' }, h('b', {}, 'Make it private: shield your ZEC'), h('ol', {}, ...SHIELD_LIST.map(x => h('li', {}, x))), h('a', { href: '/buy-zec-and-shield' }, 'Full checklist →')) : null,
      h('div', { class: 'zx-ractions' }, copyBtn(link, 'Copy receipt link', 'share'), ok ? h('a', { class: 'zx-btn zx-btn-sm', target: '_blank', rel: 'noopener', href: 'https://x.com/intent/tweet?text=' + encodeURIComponent('Swapped ' + d.from.symbol + ' → ' + d.to.symbol + ' non-custodially. Verifiable receipt: ' + link) }, 'Share on X') : null, h('button', { class: 'zx-btn zx-btn-sm', type: 'button', onclick: () => { history.replaceState(null, '', location.pathname); location.reload(); } }, 'New swap')));
  }
  // init
  (async () => {
    try { S.tokens = await api('/api/v1/tokens'); S.tokens = S.tokens.map(t => ({ assetId: t.assetId, symbol: t.symbol, blockchain: t.chain, decimals: t.decimals, price: t.priceUsd })); }
    catch (e) { showErr(e.status === 451 ? 'Not available in your region.' : 'Could not load prices. ' + e.message); cta.textContent = 'Unavailable'; return; }
    const find = k => { if (!k) return null; const a = S.tokens.find(t => t.assetId === k); if (a) return a; const [c, s] = k.split(':'); return S.tokens.find(t => t.blockchain === (c || '').toLowerCase() && t.symbol.toUpperCase() === (s || '').toUpperCase() && live(t)); };
    const qs = new URLSearchParams(location.search);
    S.from = find(qs.get('from')) || find(root.dataset.from) || find('btc:BTC'); S.to = find(qs.get('to')) || find(root.dataset.to) || find('zec:ZEC');
    if (S.from && S.to && S.from.assetId === S.to.assetId) S.to = find(S.from.blockchain === 'zec' ? 'eth:USDT' : 'zec:ZEC');
    paintTok();
    const qa = (qs.get('amount') || '').replace(/[^0-9.]/g, '');
    if (qa) { if (qs.get('mode') === 'out') { S.mode = 'out'; outInp.value = qa; } else amt.value = qa; requote(true); }
    const sid = qs.get('swap'), saved = store.get('zx_swap');
    if (saved && saved.d && (!sid || sid === saved.id) && Date.now() - saved.ts < 6 * 3600e3) showDeposit(saved.d);
    else if (sid && /^[a-z0-9]{8,16}$/.test(sid)) location.href = '/s/' + sid;
    else if (!qa && matchMedia('(pointer:fine)').matches) setTimeout(() => amt.focus({ preventScroll: true }), 300);
  })();
}
// shared renderer for route comparison rows (swap card + standalone widget)
function routeRows(d, toks, o = {}) {
  const sym = d.anchor.symbol, wrap = h('div', { class: 'zx-rlist' });
  const okRows = d.routes.filter(r => r.ok);
  wrap.append(h('div', { class: 'zx-cmphead' }, h('b', {}, d.side === 'buy' ? 'Best way to pay ' + money(d.usd) + ' for ' + sym : 'Best way to cash out ' + money(d.usd) + ' of ' + sym), h('span', { class: 'zx-dim' }, okRows.length + ' live routes · ' + new Date(d.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))));
  if (!okRows.length) wrap.append(h('p', { class: 'zx-small' }, 'No route returned a quote for this amount right now. Try a larger amount.'));
  const top = okRows[0];
  const lim = o.limit && okRows.length > o.limit ? o.limit : 0;
  okRows.forEach((r, i) => {
    const out = d.side === 'buy' ? fmt(r.amountOut) + ' ' + sym : fmt(r.amountOut) + ' ' + r.symbol;
    const gap = top && i ? (d.side === 'buy' ? (1 - Number(r.amountOut) / Number(top.amountOut)) * 100 : (1 - (r.amountOutUsd || 0) / (top.amountOutUsd || 1)) * 100) : 0;
    const t = { symbol: r.symbol, blockchain: r.chain };
    const badges = [r.asset === d.best ? h('span', { class: 'zx-badge ok' }, d.side === 'buy' ? 'Most ' + sym : 'Most $') : null, r.asset === d.fastest ? h('span', { class: 'zx-badge run' }, 'Fastest') : null, r.asset === o.current ? h('span', { class: 'zx-badge' }, 'Selected') : null];
    const inner = [tokIcon(t), h('span', { class: 'zx-rname' }, h('b', {}, r.symbol), h('small', {}, chainName(r.chain))), h('span', { class: 'zx-rout' }, h('b', {}, out), h('small', {}, (r.allInCostPct != null ? r.allInCostPct.toFixed(2) + '% cost' : '') + (i ? ' · −' + gap.toFixed(2) + '%' : '') + ' · ~' + (r.etaSeconds ? (r.etaSeconds < 90 ? '1' : Math.round(r.etaSeconds / 60)) : '?') + ' min')), h('span', { class: 'zx-rb' }, ...badges.filter(Boolean))];
    const hide = lim && i >= lim && r.asset !== o.current;
    wrap.append(o.onPick ? h('button', { class: 'zx-rrow' + (r.asset === o.current ? ' cur' : '') + (hide ? ' zx-more' : ''), hidden: hide, type: 'button', onclick: () => o.onPick(r) }, ...inner)
      : h('a', { class: 'zx-rrow', href: '/?' + new URLSearchParams(d.side === 'buy' ? { from: r.chain + ':' + r.symbol, to: d.anchor.chain + ':' + sym, amount: plain(r.amountIn) } : { from: d.anchor.chain + ':' + sym, to: r.chain + ':' + r.symbol, amount: plain(r.amountIn) }) + '#swap' }, ...inner));
  });
  if (lim) { const more = h('button', { class: 'zx-link zx-showall', type: 'button', onclick: () => { wrap.querySelectorAll('.zx-more').forEach(x => { x.hidden = false; }); more.remove(); } }, 'Show all ' + okRows.length + ' routes'); wrap.append(more); }
  const bad = d.routes.filter(r => !r.ok); if (bad.length) wrap.append(h('p', { class: 'zx-small' }, 'No quote right now: ' + bad.map(r => r.symbol + ' (' + chainName(r.chain) + ')').join(', ') + '.'));
  wrap.append(h('p', { class: 'zx-small' }, d.note));
  return wrap;
}
// standalone route finder (home + stablecoins page)
function routesWidget(box) {
  const usdIn = h('input', { class: 'zx-in zx-usd', inputmode: 'decimal', value: box.dataset.usd || '100', 'aria-label': 'Amount in US dollars', maxlength: '9' });
  let side = 'buy';
  const seg = h('div', { class: 'zx-seg' }, ...[['buy', 'Buy ZEC'], ['sell', 'Sell ZEC']].map(([k, l]) => h('button', { type: 'button', class: k === side ? 'on' : '', onclick: e => { side = k; seg.querySelectorAll('button').forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on'); run(); } }, l)));
  const out = h('div', {}), go = h('button', { class: 'zx-btn', type: 'button', onclick: () => run() }, 'Compare');
  box.replaceChildren(h('div', { class: 'zx-rform' }, seg, h('label', { class: 'zx-usdw' }, h('span', {}, '$'), usdIn), go), out);
  let t; usdIn.addEventListener('input', () => { usdIn.value = usdIn.value.replace(/[^0-9.]/g, ''); clearTimeout(t); t = setTimeout(run, 700); });
  async function run() {
    const u = Number(usdIn.value); if (!(u >= 5)) { out.replaceChildren(h('p', { class: 'zx-small' }, 'Enter at least $5.')); return; }
    out.replaceChildren(h('div', { class: 'zx-skel' }), h('div', { class: 'zx-skel w60' }), h('div', { class: 'zx-skel' }));
    try { const qs = new URLSearchParams({ side, usd: String(u), asset: 'zec:ZEC' }); if (REF) qs.set('ref', REF); const d = await api('/api/v1/compare?' + qs); out.replaceChildren(routeRows(d, [])); ev('routes_widget', { meta: side + ':' + Math.round(u) }); }
    catch (e) { out.replaceChildren(h('div', { class: 'zx-err' }, e.status === 451 ? 'Not available in your region.' : e.message)); }
  }
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); run(); } }, { rootMargin: '200px' }) : null;
  io ? io.observe(box) : run();
}
// ZEC/USD market chart (real exchange candles via /api/v1/market)
function marketWidget(box) {
  let range = '7d', data = null;
  const price = h('div', { class: 'zx-mprice' }), chg = h('span', { class: 'zx-mchg' }), sub = h('div', { class: 'zx-msub' });
  const tabs = h('div', { class: 'zx-seg zx-mtabs', role: 'tablist', 'aria-label': 'Chart range' }, ...[['1d', '24H'], ['7d', '7D'], ['30d', '30D'], ['180d', '6M']].map(([k, l]) => h('button', { type: 'button', role: 'tab', class: k === range ? 'on' : '', 'aria-selected': k === range ? 'true' : 'false', onclick: e => { range = k; tabs.querySelectorAll('button').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-selected', 'false'); }); e.currentTarget.classList.add('on'); e.currentTarget.setAttribute('aria-selected', 'true'); load(); } }, l)));
  const chart = h('div', { class: 'zx-chart' }), src = h('div', { class: 'zx-small zx-msrc' });
  box.replaceChildren(h('div', { class: 'zx-mhd' }, h('div', {}, h('div', { class: 'zx-mlbl' }, h('img', { class: 'zx-ti zx-tlogo', src: '/tokens/ZEC.svg', alt: '', width: '22', height: '22' }), h('b', {}, 'Zcash'), h('span', { class: 'zx-dim' }, 'ZEC / USD')), h('div', { class: 'zx-mrow' }, price, chg), sub), tabs), chart, src);
  const W = 640, H = 200, P = 6;
  function draw() {
    const pts = data.points; const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = xs[0], x1 = xs[xs.length - 1], lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo) * 0.08 || 1;
    const X = x => P + (x - x0) / (x1 - x0 || 1) * (W - 2 * P), Y = y => P + (1 - (y - lo + pad) / (hi - lo + 2 * pad)) * (H - 2 * P);
    const line = pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('');
    const up = ys[ys.length - 1] >= ys[0];
    chart.className = 'zx-chart ' + (up ? 'up' : 'down');
    chart.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="ZEC price, ' + data.label + ': from $' + ys[0].toFixed(2) + ' to $' + ys[ys.length - 1].toFixed(2) + '"><defs><linearGradient id="zxg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>'
      + '<path d="' + line + 'L' + X(x1).toFixed(1) + ' ' + H + 'L' + X(x0).toFixed(1) + ' ' + H + 'Z" fill="url(#zxg)"/><path d="' + line + '" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>'
      + '<line class="zx-xh" x1="0" x2="0" y1="0" y2="' + H + '" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" visibility="hidden"/><circle class="zx-xd" r="4" cx="0" cy="0" fill="currentColor" visibility="hidden"/></svg>'
      + '<div class="zx-ax"><span>$' + hi.toLocaleString('en-US', { maximumFractionDigits: 2 }) + '</span><span>$' + lo.toLocaleString('en-US', { maximumFractionDigits: 2 }) + '</span></div>';
    const svg = chart.querySelector('svg'), xh = svg.querySelector('.zx-xh'), xd = svg.querySelector('.zx-xd');
    const fmtT = s => new Date(s * 1000).toLocaleString(undefined, range === '1d' ? { hour: '2-digit', minute: '2-digit' } : range === '180d' ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const move = e => { const r = svg.getBoundingClientRect(); const fx = ((e.touches ? e.touches[0].clientX : e.clientX) - r.left) / r.width * W; let bi = 0, bd = 1e9; pts.forEach((p, i) => { const d = Math.abs(X(p[0]) - fx); if (d < bd) { bd = d; bi = i; } }); const p = pts[bi]; xh.setAttribute('x1', X(p[0])); xh.setAttribute('x2', X(p[0])); xd.setAttribute('cx', X(p[0])); xd.setAttribute('cy', Y(p[1])); xh.setAttribute('visibility', 'visible'); xd.setAttribute('visibility', 'visible'); price.textContent = money(p[1]); sub.textContent = fmtT(p[0]); };
    const leave = () => { xh.setAttribute('visibility', 'hidden'); xd.setAttribute('visibility', 'hidden'); head(); };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerleave', leave); svg.addEventListener('touchmove', move, { passive: true }); svg.addEventListener('touchend', leave);
  }
  function head() {
    price.textContent = money(data.last);
    const c = data.change24Pct; chg.textContent = c == null ? '' : (c >= 0 ? '▲ ' : '▼ ') + Math.abs(c).toFixed(2) + '% 24h'; chg.className = 'zx-mchg ' + (c >= 0 ? 'up' : 'down');
    sub.textContent = data.label + ' ' + (data.changeRangePct >= 0 ? '+' : '') + data.changeRangePct.toFixed(2) + '%' + (data.high24 ? ' · 24h range ' + money(data.low24) + ' – ' + money(data.high24) : '');
  }
  async function load() {
    chart.classList.add('zx-loading');
    try { data = await api('/api/v1/market?range=' + range); head(); draw(); MKT.set(data); src.replaceChildren('Reference spot price from ', h('a', { href: data.sourceUrl, target: '_blank', rel: 'noopener nofollow' }, data.source), ' · updated ' + new Date(data.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + (data.stale ? ' (stale)' : '') + '. Not the swap rate; the quote shows your actual rate.'); }
    catch (e) { if (e.status === 451) { box.hidden = true; return; } chart.className = 'zx-chart'; chart.replaceChildren(h('p', { class: 'zx-small zx-pad' }, 'Price chart unavailable right now. Quotes still work.')); }
  }
  load(); setInterval(() => { if (!document.hidden) load(); }, 120000);
}

// ---------------- other widgets ----------------
async function ticker(el) {
  try { const r = await api('/api/v1/recent'); if (!r.completedSwaps) return;
    el.hidden = false; const items = r.recent.map(x => x.pair + ' ' + (x.size || '') + ' · ' + x.minutes + ' min');
    el.replaceChildren(h('b', {}, '✓ ' + r.completedSwaps + ' swaps completed'), h('span', { class: 'zx-tick' }, items.join('   •   ')));
  } catch (e) {}
}
function refForm(box) {
  const out = $('#zx-rout', box), btn = $('#zx-rgo', box);
  btn.addEventListener('click', async () => {
    out.replaceChildren(); btn.disabled = true; btn.textContent = 'Creating…';
    try {
      const d = await api('/api/v1/ref', { payout: $('#zx-rpay', box).value.trim(), chain: $('#zx-rchain', box).value, code: $('#zx-rcode', box).value.trim() });
      store.set('zx_myref', { code: d.code });
      out.append(h('div', { class: 'zx-okbox' }, h('b', {}, 'Your link'), h('div', { class: 'zx-inw' }, h('code', { class: 'zx-addr' }, d.link), copyBtn(d.link, 'Copy')),
        h('b', {}, 'Secret key (shown once — save it to see your stats)'), h('div', { class: 'zx-inw' }, h('code', { class: 'zx-addr' }, d.secret), copyBtn(d.secret, 'Copy')),
        h('p', { class: 'zx-small' }, d.payoutMode), h('p', { class: 'zx-small' }, 'Agents/apps: pass ref=' + d.code + ' on API or MCP calls. Dashboard: ', h('a', { href: '/referral/dashboard' }, '/referral/dashboard'))));
    } catch (e) { out.append(h('div', { class: 'zx-err' }, e.message)); }
    btn.disabled = false; btn.textContent = 'Create referral link';
  });
}
function dash(box) {
  const out = $('#zx-dout', box), mine = store.get('zx_myref'); if (mine) $('#zx-dcode', box).value = mine.code;
  $('#zx-dgo', box).addEventListener('click', async () => {
    out.replaceChildren(h('div', { class: 'zx-skel' }));
    try {
      const code = $('#zx-dcode', box).value.trim().toLowerCase();
      const r = await fetch('/api/v1/ref/' + encodeURIComponent(code), { headers: { 'x-ref-secret': $('#zx-dkey', box).value.trim() } }); const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Failed');
      const kv = (a, b) => h('div', { class: 'zx-stat' }, h('small', {}, a), h('b', {}, b));
      out.replaceChildren(h('div', { class: 'zx-stats' }, kv('Clicks', d.clicks), kv('Unique visitors', d.uniqueVisitors), kv('Swaps started', d.swapsStarted), kv('Completed', d.swapsCompleted), kv('Volume', '$' + fmt(d.volumeUsd, 2)), kv('Earned', '$' + fmt(d.earnedUsd, 4)), kv(d.onchain ? 'Payout' : 'Owed', d.onchain ? 'on-chain, automatic' : '$' + fmt(d.owedUsd, 4))),
        h('p', { class: 'zx-small' }, 'Share: ' + d.sharePct + '% of the site fee · payout to ' + d.payout + (d.disabled ? ' · DISABLED' : '')),
        h('div', { class: 'zx-inw' }, h('code', { class: 'zx-addr' }, d.link), copyBtn(d.link, 'Copy link')),
        d.recent.length ? h('table', { class: 'zx-tbl' }, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Pair'), h('th', {}, 'USD'), h('th', {}, 'Status')), ...d.recent.map(x => h('tr', {}, h('td', {}, x.at.slice(0, 16).replace('T', ' ')), h('td', {}, x.pair), h('td', {}, x.usd ? '$' + fmt(x.usd, 2) : '—'), h('td', {}, x.status)))) : h('p', { class: 'zx-dim' }, 'No swaps yet.'));
    } catch (e) { out.replaceChildren(h('div', { class: 'zx-err' }, e.message)); }
  });
}
function verify(box) {
  const out = $('#zx-vout', box), inp = $('#zx-vq', box);
  const go = async () => {
    const v = inp.value.trim(); if (!v) return; out.replaceChildren(h('div', { class: 'zx-skel' }));
    try {
      const s = /^[a-z0-9]{8,16}$/.test(v) ? await api('/api/v1/status/' + v) : await api('/api/v1/verify?depositAddress=' + encodeURIComponent(v));
      out.replaceChildren(h('div', { class: 'zx-okbox' }, h('div', { class: 'zx-dr' }, h('span', {}, 'Status'), h('b', {}, s.status)),
        s.from ? h('div', { class: 'zx-dr' }, h('span', {}, 'Pair'), h('span', {}, (s.amountIn || '') + ' ' + s.from + ' → ' + (s.amountOut || '…') + ' ' + s.to)) : null,
        h('div', { class: 'zx-dr' }, h('span', {}, 'Deposit tx'), txLinks(s.fromChain, s.originTx)), h('div', { class: 'zx-dr' }, h('span', {}, 'Payout tx'), txLinks(s.toChain, s.destinationTx)),
        s.id ? h('a', { href: '/s/' + s.id }, 'Open receipt →') : null, h('p', { class: 'zx-small' }, 'Status comes live from NEAR Intents 1Click; transactions link to public block explorers.')));
    } catch (e) { out.replaceChildren(h('div', { class: 'zx-err' }, e.status === 404 ? 'No swap found for that ID or address.' : e.message)); }
  };
  $('#zx-vgo', box).addEventListener('click', go); inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  const q = new URLSearchParams(location.search).get('q'); if (q) { inp.value = q; go(); }
}
// ---------------- boot ----------------
function boot() {
  ev('pv'); if (new URLSearchParams(location.search).get('ref')) ev('ref_click');
  const sc = $('#zx-swap'); if (sc) swapCard(sc);
  const tk = $('#zx-ticker'); if (tk) ticker(tk);
  const rf = $('#zx-refform'); if (rf) refForm(rf);
  const db = $('#zx-dash'); if (db) dash(db);
  const vf = $('#zx-verify'); if (vf) verify(vf);
  const mk = $('#zx-market'); if (mk) marketWidget(mk);
  const rw = $('#zx-routes'); if (rw) routesWidget(rw);
  paintHist();
  document.querySelectorAll('[data-share]').forEach(b => b.addEventListener('click', () => { copy(b.dataset.share, 'Link copied'); ev('share'); }));
}
document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', boot) : boot();

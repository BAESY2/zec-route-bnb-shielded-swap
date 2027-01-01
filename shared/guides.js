// SEO guides + example-quote helpers (shared by zecroute and zecpocket). Truthful: every number shown is either a live
// estimate taken from our own quote API (with its timestamp) or taken from our public docs. No user/volume/review claims.
import { esc, layout, faqBlock, faqLd } from './pages.js';

const AMT = { USDT: 100, USDC: 100, DAI: 100, USD1: 100, BTC: 0.002, ETH: 0.05, SOL: 1, XRP: 100, DOGE: 500, LTC: 1, NEAR: 50, BNB: 0.1, ZEC: 1, TRX: 300, TON: 30 };
export const symOf = spec => String(spec).includes(':') ? String(spec).split(':').pop().toUpperCase() : String(spec).toUpperCase();
export const defaultAmount = spec => AMT[symOf(spec)] || 1;
const fmtN = v => { const n = Number(v); if (!isFinite(n)) return '—'; if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 }); if (n >= 10) return n.toLocaleString('en-US', { maximumFractionDigits: 2 }); if (n >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 4 }); return n.toLocaleString('en-US', { maximumFractionDigits: 6 }); };
const etaTxt = s => !s ? 'a few minutes' : s < 90 ? '~1 min' : '~' + Math.round(s / 60) + ' min';

// Live estimate from our own quote API, cached 15 min at the edge. Returns null on any failure (callers then omit the block).
export async function exampleQuote(core, cfg, env, ctx, from, to, amount) {
  try {
    const amt = amount || defaultAmount(from);
    const qs = new URLSearchParams({ from: String(from), to: String(to), amount: String(amt) });
    const key = new Request('https://cache.' + cfg.site + '/exq/' + qs.toString());
    const c = await caches.default.match(key);
    if (c) return await c.json();
    const url = new URL(cfg.origin + '/api/v1/quote?' + qs.toString());
    const r = await Promise.race([core.handle(new Request(url.toString(), { headers: { accept: 'application/json' } }), env, ctx, url), new Promise(res => setTimeout(() => res(null), 5000))]);
    if (!r || r.status !== 200) return null;
    const j = await r.json();
    if (!j || j.amountOut == null || j.allInCostPct == null) return null;
    const q = { amountIn: j.amountIn, amountOut: j.amountOut, minAmountOut: j.minAmountOut, fromSym: j.from.symbol, toSym: j.to.symbol, fromChain: j.from.chain, toChain: j.to.chain, allIn: j.allInCostPct, eta: j.etaSeconds, usd: j.amountInUsd, feeBps: j.fees && j.fees.totalBps, at: new Date().toISOString() };
    const res = new Response(JSON.stringify(q), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=900' } });
    if (ctx && ctx.waitUntil) ctx.waitUntil(caches.default.put(key, res.clone())); else await caches.default.put(key, res.clone());
    return q;
  } catch (e) { return null; }
}
const when = q => q.at.slice(0, 16).replace('T', ' ') + ' UTC';
const CH = { eth: 'Ethereum', tron: 'Tron', sol: 'Solana', btc: 'Bitcoin', zec: 'Zcash', base: 'Base', bsc: 'BNB Chain', arb: 'Arbitrum', pol: 'Polygon', ton: 'TON', near: 'NEAR', xrp: 'XRP Ledger', doge: 'Dogecoin', ltc: 'Litecoin' };
const chn = c => CH[String(c).toLowerCase()] || String(c);
export const quoteLine = q => '<li><b>' + fmtN(q.amountIn) + ' ' + esc(q.fromSym) + '</b>' + (q.fromChain && q.fromChain !== 'zec' && q.fromChain !== 'btc' ? ' on ' + esc(chn(q.fromChain)) : '') + ' → <b>≈' + fmtN(q.amountOut) + ' ' + esc(q.toSym) + '</b>' + (q.toChain && q.toChain !== 'zec' && q.toChain !== 'btc' ? ' on ' + esc(chn(q.toChain)) : '') + ' · all-in cost vs market <b>' + Number(q.allIn).toFixed(2) + '%</b> · ETA ' + etaTxt(q.eta) + ' · minimum received ' + fmtN(q.minAmountOut) + ' ' + esc(q.toSym) + '</li>';
export const quoteBlock = (qs, note) => { const ok = (qs || []).filter(Boolean); if (!ok.length) return ''; return '<section class="zx-info"><h2>Example quotes</h2><ul>' + ok.map(quoteLine).join('') + '</ul><p class="zx-small">Live estimates taken ' + when(ok[0]) + (note ? ' · ' + note : '') + '. They move with the market and are not a promise: the swap card shows the live price before you enter any address.</p></section>'; };

// ---- extra, route-specific content for pair pages (replaces the identical template text) ----
export function pairMore(cfg, o, q) {
  const { from, to, A, B } = o; const f = symOf(from), t = symOf(to);
  const fee = (cfg.feeBps / 100).toFixed(2);
  const stable = s => ['USDT', 'USDC', 'DAI', 'USD1'].includes(s);
  let speed;
  if (f === 'BTC') speed = 'Bitcoin deposits wait for network confirmations, so expect roughly 15–25 minutes end to end.';
  else if (f === 'ZEC') speed = 'ZEC deposits also wait for confirmations before market makers fill the swap, so allow several minutes' + (q ? ' (the latest quote ETA is ' + etaTxt(q.eta) + ')' : '') + '.';
  else if (stable(f) || f === 'ETH' || f === 'SOL') speed = 'Usually 1–5 minutes from ' + esc(f) + ' once your deposit is confirmed' + (q ? ' (the latest quote ETA is ' + etaTxt(q.eta) + ')' : '') + '.';
  else speed = 'Speed depends on ' + esc(f) + ' network confirmations; the quote shows the estimated time before you commit.';
  const faq = [
    ['What does swapping ' + A + ' to ' + B + ' cost?', 'A flat ' + fee + '% routing fee (shown in the quote) plus market-maker spread and the network fee. ' + (q ? 'Our latest example quote (' + when(q) + ') showed an all-in cost of ' + Number(q.allIn).toFixed(2) + '% versus the market price for ' + fmtN(q.amountIn) + ' ' + q.fromSym + '. It changes with market conditions.' : 'The quote shows the all-in cost versus market before you enter any address.')],
    ['How long does ' + A + ' to ' + B + ' take?', speed.replace(/<[^>]+>/g, '')],
  ];
  if (t === 'ZEC') faq.push(['Which address do I enter for ZEC?', 'A transparent Zcash address (starts with t1 or t3). NEAR Intents cannot pay shielded u1… or zs1… addresses yet. After the ZEC arrives you can shield it inside your own wallet; the swap and the shielding step remain visible on-chain.']);
  else if (f === 'ZEC') faq.push(['Can I swap ZEC that is already shielded?', 'The deposit must come from transparent funds. If your ZEC is shielded, first move it to a transparent address in your own wallet (that step is public on-chain), then send it to the one-time deposit address. Refunds are returned to the transparent refund address you give.']);
  else faq.push(['Which network do I send on?', 'Exactly the network shown for ' + esc(f) + ' on the deposit screen. Sending the same coin on a different network can lose the funds, so copy the network label as well as the address.']);
  const gb = cfg.site === 'zecroute' ? '' : 'https://zecroute.com';
  const guide = gb + (t === 'ZEC' && f !== 'ZEC' ? '/guides/buy-zec-with-usdt' : f === 'ZEC' ? '/guides/sell-zec-for-usdt' : '/guides/zec-swap-routes-compared');
  const gtxt = t === 'ZEC' && f !== 'ZEC' ? 'How to buy ZEC step by step' : f === 'ZEC' ? 'How to sell ZEC without an exchange' : 'Compare ways to get and move ZEC';
  return '<section class="zx-info"><h2>' + esc(A) + ' → ' + esc(B) + ': what to expect</h2><ul>' + (q ? quoteLine(q) : '') + '<li>' + speed + '</li><li>Routes have small minimums set by market makers; below about $15 fixed network costs dominate, so the quote warns you.</li></ul>'
    + (q ? '<p class="zx-small">Live estimate taken ' + when(q) + '; the swap card shows the current price.</p>' : '') + '<p><a href="' + guide + '">' + gtxt + ' →</a></p></section>' + faqBlock(faq);
}

// ---- guides ----
const li = a => '<ul>' + a.map(x => '<li>' + x + '</li>').join('') + '</ul>';
const ol = a => '<ol>' + a.map(x => '<li>' + x + '</li>').join('') + '</ol>';
export const GUIDES = [
  ['buy-zec-with-usdt', 'How to buy ZEC with USDT (no exchange account)', 'Step-by-step: swap USDT (Tron, Ethereum, BNB Chain…) to Zcash without an exchange account. Live price first, flat 0.60% fee, ZEC lands at your own transparent address.'],
  ['sell-zec-for-usdt', 'How to sell ZEC for USDT or USDC without an exchange', 'Swap ZEC to USDT, USDC, BTC or ETH from your own wallet: no exchange account, live price first, flat 0.60% fee, non-custodial.'],
  ['zec-swap-routes-compared', 'Ways to get ZEC without an exchange account, compared', 'Wallet swaps, THORChain and Maya apps, Bisq, exchanges and ZEC Route compared honestly: where ZEC lands, fees as published, and who each route suits.'],
  ['zcash-swap-api-for-ai-agents', 'Zcash swap API and MCP server for AI agents', 'Quote and create non-custodial swaps into and out of ZEC from code or an AI agent: REST examples, MCP config and the safety rules agents should follow.'],
];
export const guideIndex = cfg => layout(cfg, { title: 'ZEC swap guides | ' + cfg.name, desc: 'Plain guides to buying, selling and moving Zcash (ZEC) without an exchange account, plus an API guide for developers and AI agents.', path: '/guides',
  body: '<article class="zx-doc"><h1>ZEC guides</h1><p>Short, practical guides. Each one states the limits as plainly as the benefits.</p><ul class="zx-pairs">' + GUIDES.map(g => '<li><a href="/guides/' + g[0] + '">' + esc(g[1]) + '</a></li>').join('') + '</ul></article>' });

export function guidePage(cfg, slug, qs) {
  const g = GUIDES.find(x => x[0] === slug); if (!g) return null;
  const fee = (cfg.feeBps / 100).toFixed(2), O = cfg.origin;
  const refund = 'An address of your own on the coin you are paying with, used only if the swap cannot complete.';
  const TA = 'a transparent Zcash address (starts with <code>t1</code> or <code>t3</code>). Never paste <code>u1…</code> or <code>zs1…</code> here';
  let h1 = g[1], inner = '', faq = [];
  if (slug === 'buy-zec-with-usdt') {
    inner = '<p>You can turn USDT into ZEC without opening an exchange account by swapping from your own wallet. ' + esc(cfg.name) + ' is a non-custodial front end to NEAR Intents 1Click: you see the price first, then send USDT to a one-time deposit address, and market makers pay ZEC straight to your wallet. We never hold your funds.</p>'
      + '<h2>What you need</h2>' + li(['USDT on a supported network (Tron, Ethereum, BNB Chain, TON, Solana and others), in a wallet you control.', 'A Zcash wallet and its <b>transparent</b> address: Zashi, Zingo, Ywallet or ZecPocket all show a t1… address under Receive → transparent.', 'A refund address on the USDT network. ' + refund])
      + '<h2>Steps</h2>' + ol(['<b>Get a price.</b> Open the <a href="/swap/usdt-eth-to-zec">USDT → ZEC swap</a> (or <a href="/swap/usdt-tron-to-zec">USDT on Tron</a>), pick your network and type the amount. You see the rate, the all-in cost versus market, the minimum you receive and the time estimate before entering any address.', '<b>Add your addresses.</b> Receive: ' + TA + '. Refund: your own USDT-network address. Confirm they are yours and accept the Terms.', '<b>Send exactly what is shown</b>, on exactly the network shown, to the one-time deposit address before the deadline. The same coin on a different network can be lost.', '<b>Wait for SUCCESS.</b> The page tracks each step and keeps your swap if you reload. Anyone can check a swap ID on the <a href="/verify">verify page</a>.', '<b>Shield the ZEC if you want to.</b> NEAR Intents pays ZEC to transparent addresses only. Use the shield option in your wallet afterwards; our <a href="/buy-zec-and-shield">shielding checklist</a> walks through it. The swap itself and the shielding step stay visible on-chain.'])
      + quoteBlock(qs, 'USDT on Ethereum and on Tron')
      + '<h2>Fees and minimums</h2><p>' + esc(cfg.name) + ' charges a flat ' + fee + '% of what you send, shown in every quote. On top of that come market-maker spread and the network fee; the quote adds them up as the all-in cost. Below about $15 fixed network costs dominate and the quote warns you; $25 or more is usually efficient.</p>'
      + '<h2>Common mistakes</h2>' + li(['Sending on the wrong network (check the network label, not only the address).', 'Pasting a shielded <code>u1…</code> or <code>zs1…</code> address as the ZEC receive address.', 'Using an exchange deposit address as the refund address.', 'Sending after the deadline or a different amount than shown.']);
    faq = [['Do I need KYC or an account?', 'There is no account. Addresses are screened against the US OFAC sanctions list, and NEAR Intents or market makers may screen or refuse a transaction.'], ['Is buying ZEC this way private?', 'No. ZEC arrives at a transparent address and the swap is public on-chain. You can shield it afterwards in your own wallet, but the earlier steps stay visible.'], ['What if the swap fails?', 'It is refunded to the refund address you entered. Keep the swap ID.'], ['Do you hold my funds?', 'No. You send to a one-time 1Click deposit address; the output goes to your wallet. ' + cfg.name + ' cannot move or freeze funds.'], ['Where is it unavailable?', 'Not offered in Cuba, Iran, North Korea, Syria, Russia, Belarus or South Korea.']];
  } else if (slug === 'sell-zec-for-usdt') {
    inner = '<p>If you already hold ZEC you can swap it into USDT, USDC, BTC or ETH from your own wallet, with no exchange account. You see the price first, send ZEC to a one-time deposit address, and the output is paid to your address on the other chain.</p>'
      + '<h2>Before you start: transparent vs shielded</h2><p>The deposit must come from <b>transparent</b> funds. If your ZEC is shielded (<code>u1…</code> or <code>zs1…</code>), first move it to a transparent address in your own wallet. That unshielding step is public on-chain. Refunds, if ever needed, go back to a transparent address you provide.</p>'
      + '<h2>Steps</h2>' + ol(['<b>Get a price.</b> Open <a href="/swap/zec-to-usdt-tron">ZEC → USDT (Tron)</a>, <a href="/swap/zec-to-usdc-sol">ZEC → USDC (Solana)</a> or <a href="/swap/zec-to-usdc">ZEC → USDC (Ethereum)</a> and type the amount.', '<b>Add your addresses.</b> Receive: your address on the destination network (for example a Tron address for USDT). Refund: a transparent t1… address of yours.', '<b>Send the ZEC</b> from your wallet to the one-time deposit address, from transparent funds, before the deadline.', '<b>Wait for SUCCESS.</b> ZEC deposits wait for confirmations, so allow several minutes. Open the receipt and, if you like, check it on the <a href="/verify">verify page</a>.'])
      + quoteBlock(qs, 'ZEC to USDT on Tron, ZEC to USDC on Solana')
      + '<h2>Costs</h2><p>A flat ' + fee + '% routing fee plus market-maker spread and network fees, summed in the all-in cost shown before you commit. Minimums are set by market makers; the quote tells you when an amount is too small.</p>'
      + '<h2>If you need an exchange instead</h2><p>Some holders prefer a centralised exchange. Exchange deposit-address formats for ZEC differ; check the exchange\'s own instructions before sending.</p>';
    faq = [['Can I sell shielded ZEC directly?', 'Not directly. Deposits must come from transparent funds, so unshield in your own wallet first.'], ['Do I need an account?', 'No account. Addresses are screened against the OFAC list and market makers may refuse a transaction.'], ['How long does it take?', 'ZEC deposits wait for confirmations; allow several minutes (our example quotes show the estimate).'], ['Do you hold my ZEC?', 'No. You send to a one-time NEAR Intents 1Click deposit address; ' + cfg.name + ' cannot move or freeze funds.']];
  } else if (slug === 'zec-swap-routes-compared') {
    const Z = 'https://zeczcash.com/blog/buy-zcash-without-kyc';
    inner = '<p><b>Disclosure:</b> this page is published by ' + esc(cfg.name) + ', one of the routes compared, so read it with that bias in mind. Facts about other services come from their own published material or the sources linked here, as of December 2026; check current rates before you trade.</p>'
      + '<table><thead><tr><th>Route</th><th>Account?</th><th>Where ZEC lands</th><th>Fees as published</th><th>Suits</th></tr></thead><tbody>'
      + '<tr><td>Wallet swap via NEAR Intents (for example Zodl, Cake Wallet)</td><td>No account, inside the wallet</td><td>Your wallet; a shielded address is possible according to <a href="' + Z + '" rel="noopener">ZecZcash\'s guide</a></td><td>Set by the wallet: spread plus network fees</td><td>Easiest path on mobile</td></tr>'
      + '<tr><td>THORChain / Maya apps (THORSwap, LeoDex, Edge…)</td><td>No account</td><td>Transparent address</td><td>ZecZcash\'s guide cites roughly 0.3–1% plus an outbound fee for Maya; THORChain\'s ZEC pool is reported live since 2 Oct 2026</td><td>Larger amounts, many source chains</td></tr>'
      + '<tr><td>Bisq (peer to peer)</td><td>No account</td><td>Your wallet</td><td>Bisq\'s own fee schedule</td><td>Patient traders using the desktop app</td></tr>'
      + '<tr><td>Centralised exchange</td><td>KYC account</td><td>Varies by exchange; many pay only transparent addresses (see <a href="https://zec.guide/zcash-exchange-invalid-address" rel="noopener">zec.guide</a>)</td><td>Exchange fee schedule</td><td>Fiat on-ramp</td></tr>'
      + '<tr><td>' + esc(cfg.name) + '</td><td>No account</td><td>Transparent t1/t3 address only</td><td>Flat ' + fee + '% plus spread and network fee, all-in cost shown in each quote</td><td>Stablecoin routes, API/MCP for bots and agents</td></tr>'
      + '</tbody></table>'
      + '<h2>Honest limits of ' + esc(cfg.name) + '</h2>' + li(['ZEC is delivered to <b>transparent</b> addresses only (a NEAR Intents limit), so wallet-native swaps that can deliver shielded are better for many readers.', 'It is a new service. The public counters at <a href="/transparency">/transparency</a> show what has actually been swapped; we make no claim beyond them.', 'Not available in sanctioned jurisdictions, Russia, Belarus or South Korea.'])
      + '<h2>Which should I pick?</h2>' + li(['Want ZEC delivered shielded: use a wallet with a built-in NEAR Intents swap.', 'Moving stablecoins into or out of ZEC, or building a bot or agent: <a href="/guides/zcash-swap-api-for-ai-agents">use the API</a> or <a href="/swap">a pair page</a>.', 'Moving a large amount: compare quotes across routes, since spread varies with size.', 'Need fiat: an exchange is the usual route.']);
    faq = [['Is ZEC Route better than a wallet swap?', 'Not for everyone. Wallet swaps can deliver shielded ZEC; ZEC Route delivers transparent only. ZEC Route focuses on stablecoin routes, public receipts and an API.'], ['Are the fees above guaranteed?', 'No. Third-party fees are as published by those sources and change; our own all-in cost is shown live in each quote.']];
  } else {
    inner = '<p>' + esc(cfg.name) + ' exposes the same non-custodial flow as a REST API and an MCP server, so a script or an AI agent can quote and create swaps into and out of ZEC. Your keys stay with you: the service only returns a one-time deposit address.</p>'
      + '<h2>REST quickstart</h2><pre>curl "' + O + '/api/v1/quote?from=USDC:eth&amp;to=ZEC&amp;amount=100"\n\ncurl -X POST ' + O + '/api/v1/swap -H "content-type: application/json" \\\n  -d \'{"from":"USDC:eth","to":"ZEC","amount":"100","recipient":"t1...","refundTo":"0x..."}\'\n\ncurl ' + O + '/api/v1/status/SWAP_ID</pre><p>Quotes create nothing. A swap returns a one-time deposit address and a deadline; funds sent to it are swapped by NEAR Intents market makers or refunded to <code>refundTo</code>. Spec: <a href="/openapi.json">OpenAPI</a> · <a href="/llms.txt">llms.txt</a> · <a href="/docs">full docs</a>.</p>'
      + '<h2>MCP</h2><pre>{ "mcpServers": { "zecroute": { "type": "http", "url": "' + O + '/mcp" } } }</pre><p>Streamable HTTP, stateless. Tools: <code>get_tokens</code>, <code>get_quote</code>, <code>create_swap</code>, <code>get_status</code>.</p>'
      + '<h2>Rules agents should follow</h2>' + li(['Show the user the amount and both addresses and get confirmation before calling <code>create_swap</code>.', 'ZEC addresses must be transparent (t1/t3). Never pass <code>u1…</code> or <code>zs1…</code>.', 'Never ask the service for keys; it never needs them. The agent or user signs the deposit transaction in their own wallet.', 'Use an Idempotency-Key header on swap creation so a retry does not create a second swap.', 'Respect limits: without a key, 120 requests per minute and 20 swaps per hour per IP. Addresses are OFAC-screened; the service is unavailable in sanctioned jurisdictions, Russia, Belarus and South Korea.', 'Referrals: pass <code>ref=YOURCODE</code>; the referrer gets 40% of the routing fee (<a href="/referral">details</a>).'])
      + (qs && qs[0] ? '<h2>Example response data</h2><p>A quote request for ' + fmtN(qs[0].amountIn) + ' ' + esc(qs[0].fromSym) + ' → ' + esc(qs[0].toSym) + ' returned ≈' + fmtN(qs[0].amountOut) + ' ' + esc(qs[0].toSym) + ' with an all-in cost of ' + Number(qs[0].allIn).toFixed(2) + '% on ' + when(qs[0]) + '. Real responses also include <code>minAmountOut</code>, <code>etaSeconds</code>, fee breakdown and warnings.</p>' : '');
    faq = [['Does the API hold funds or keys?', 'No. It returns a one-time NEAR Intents 1Click deposit address; users and agents sign deposits from their own wallets.'], ['Is an API key required?', 'No. Keyless use is rate limited; optional keys and signed agent sessions are described in the docs.'], ['Which assets are supported?', 'ZEC and 200+ other assets across 20+ networks; GET /api/v1/tokens lists them.']];
  }
  const url = O + '/guides/' + slug;
  const ld = { '@context': 'https://schema.org', '@graph': [{ '@type': 'Article', headline: g[1], description: g[2], url, inLanguage: 'en', dateModified: new Date().toISOString().slice(0, 10), author: { '@type': 'Organization', name: cfg.name }, publisher: { '@type': 'Organization', name: cfg.name, url: O + '/' } }, faqLd(faq)] };
  const body = '<article class="zx-doc"><h1>' + esc(h1) + '</h1><p class="zx-small">Last reviewed December 2026.</p>' + inner + '<p><a class="zx-link" href="/">Open the swap →</a> · <a href="/guides">All guides</a></p></article>' + faqBlock(faq);
  return layout(cfg, { title: g[1] + ' | ' + cfg.name, desc: g[2].replace('0.60%', fee + '%'), path: '/guides/' + slug, body, ld });
}

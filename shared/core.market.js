// Market data + route comparison (2026-12 renewal).
// - market(): real ZEC/USD candles from Coinbase Exchange public API, Kraken as fallback. Cached at the edge.
// - compare(): asks NEAR Intents 1Click for real dry quotes for the same USD amount across stablecoin routes,
//   so users can see which network/stablecoin gets them the most ZEC (or the most stablecoins when selling).
const UA = { 'user-agent': 'zecroute.com market (+https://zecroute.com)', accept: 'application/json' };
export const RANGES = {
  '1d': { cb: 300, n: 288, kr: 5, label: '24H' },
  '7d': { cb: 3600, n: 168, kr: 60, label: '7D' },
  '30d': { cb: 21600, n: 120, kr: 240, label: '30D' },
  '180d': { cb: 86400, n: 180, kr: 1440, label: '6M' }
};
const MEMM = new Map();
async function getJson(url, ms = 8000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { headers: UA, signal: ctl.signal }); if (!r.ok) throw new Error(url.split('/')[2] + ' ' + r.status); return await r.json(); } finally { clearTimeout(t); }
}
async function fromCoinbase(R) {
  const end = Math.floor(Date.now() / 1000), start = end - R.cb * R.n;
  const iso = s => new Date(s * 1000).toISOString();
  const [c, st] = await Promise.all([
    getJson('https://api.exchange.coinbase.com/products/ZEC-USD/candles?granularity=' + R.cb + '&start=' + iso(start) + '&end=' + iso(end)),
    getJson('https://api.exchange.coinbase.com/products/ZEC-USD/stats')
  ]);
  if (!Array.isArray(c) || c.length < 5) throw new Error('coinbase: no candles');
  const pts = c.map(x => [x[0], Number(x[4])]).filter(x => isFinite(x[1]) && x[1] > 0).sort((a, b) => a[0] - b[0]);
  const last = Number(st.last) || pts[pts.length - 1][1], open24 = Number(st.open) || null;
  return { source: 'Coinbase Exchange', sourceUrl: 'https://exchange.coinbase.com/trade/ZEC-USD', points: pts, last, open24, high24: Number(st.high) || null, low24: Number(st.low) || null, volume24: Number(st.volume) || null };
}
async function fromKraken(R) {
  const d = await getJson('https://api.kraken.com/0/public/OHLC?pair=ZECUSD&interval=' + R.kr);
  const k = d && d.result && Object.keys(d.result).find(x => x !== 'last'); const rows = k ? d.result[k] : [];
  if (!rows.length) throw new Error('kraken: no candles');
  const span = R.cb * R.n, now = Date.now() / 1000;
  const pts = rows.map(x => [Number(x[0]), Number(x[4])]).filter(x => x[0] >= now - span && x[1] > 0);
  const day = rows.filter(x => Number(x[0]) >= now - 86400);
  const last = pts[pts.length - 1][1];
  return { source: 'Kraken', sourceUrl: 'https://pro.kraken.com/app/trade/zec-usd', points: pts, last, open24: day.length ? Number(day[0][1]) : null, high24: day.length ? Math.max(...day.map(x => Number(x[2]))) : null, low24: day.length ? Math.min(...day.map(x => Number(x[3]))) : null, volume24: day.length ? day.reduce((a, x) => a + Number(x[6]), 0) : null };
}
export async function market(range) {
  const key = RANGES[range] ? range : '7d', R = RANGES[key];
  const ttl = key === '1d' ? 60000 : 300000;
  const m = MEMM.get(key); if (m && Date.now() - m.t < ttl) return m.v;
  const cache = typeof caches !== 'undefined' ? caches.default : null, ck = new Request('https://cache.internal/zec-market-v1/' + key);
  if (cache) { const hit = await cache.match(ck).catch(() => null); if (hit) { const v = await hit.json(); if (Date.now() - Date.parse(v.at) < ttl) { MEMM.set(key, { t: Date.now(), v }); return v; } } }
  let d = null, errs = [];
  for (const f of [fromCoinbase, fromKraken]) { try { d = await f(R); break; } catch (e) { errs.push(String(e.message || e).slice(0, 80)); } }
  if (!d) { if (m) return { ...m.v, stale: true }; throw Object.assign(new Error('Market data is temporarily unavailable.'), { status: 503 }); }
  const first = d.points[0][1];
  const v = { pair: 'ZEC/USD', range: key, label: R.label, at: new Date().toISOString(), ...d, change24Pct: d.open24 ? Math.round((d.last / d.open24 - 1) * 10000) / 100 : null, changeRangePct: Math.round((d.last / first - 1) * 10000) / 100, note: 'Exchange spot price for reference. Your swap rate comes from NEAR Intents market makers and is shown in the quote.' };
  MEMM.set(key, { t: Date.now(), v });
  if (cache) await cache.put(ck, new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=' + Math.round(ttl / 1000) } })).catch(() => {});
  return v;
}
// Stablecoin routes compared against one anchor asset (default ZEC). chain:SYMBOL keys from the 1Click token list.
export const STABLE_ROUTES = ['eth:USDT', 'eth:USDC', 'eth:DAI', 'tron:USDT', 'sol:USDC', 'sol:USDT', 'base:USDC', 'arb:USDC', 'arb:USDT0', 'bsc:USDT', 'bsc:USDC', 'pol:USDC', 'avax:USDC', 'op:USDC', 'ton:USDT', 'near:USDC', 'near:USDT'];
async function pool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]).then(v => ({ ok: true, v }), e => ({ ok: false, e })); } })); return out; }
export async function compare(list, estimateFn, q) {
  const side = q.side === 'sell' ? 'sell' : 'buy';
  const usd = Number(q.usd);
  if (!isFinite(usd) || usd < 5 || usd > 250000) throw Object.assign(new Error('usd must be between 5 and 250000'), { status: 400, code: 'bad_input' });
  const find = k => { const [c, s] = k.split(':'); return list.find(t => t.blockchain === c && t.symbol === s); };
  const anchor = list.find(t => t.assetId === q.asset) || find(q.asset || 'zec:ZEC');
  if (!anchor) throw Object.assign(new Error('Unsupported asset'), { status: 400, code: 'bad_input' });
  const routes = STABLE_ROUTES.map(find).filter(t => t && t.assetId !== anchor.assetId && !/DEPRECATED/i.test(t.symbol));
  const dp = (t, x) => { const d = Math.min(t.decimals, 6); return (Math.floor(x * 10 ** d) / 10 ** d).toFixed(d).replace(/\.?0+$/, ''); };
  const anchorPrice = Number(anchor.price) || null;
  if (side === 'sell' && !anchorPrice) throw Object.assign(new Error('No price for ' + anchor.symbol), { status: 503 });
  const res = await pool(routes, 6, async t => {
    const p = Number(t.price) || 1;
    const r = side === 'buy' ? await estimateFn({ from: t.assetId, to: anchor.assetId, amount: dp(t, usd / p) }) : await estimateFn({ from: anchor.assetId, to: t.assetId, amount: dp(anchor, usd / anchorPrice) });
    return r;
  });
  const rows = res.map((x, i) => {
    const t = routes[i];
    if (!x.ok) return { asset: t.assetId, symbol: t.symbol, chain: t.blockchain, ok: false, error: String(x.e?.message || 'no quote').slice(0, 120) };
    const r = x.v;
    return { asset: t.assetId, symbol: t.symbol, chain: t.blockchain, ok: true, amountIn: r.amountIn, amountInUsd: r.amountInUsd, amountOut: r.amountOut, amountOutUsd: r.amountOutUsd, allInCostPct: r.allInCostPct, etaSeconds: r.etaSeconds };
  });
  const ok = rows.filter(r => r.ok).sort((a, b) => side === 'buy' ? Number(b.amountOut) - Number(a.amountOut) : Number(b.amountOut) * 1 - Number(a.amountOut) * 1);
  // For sell, outputs are different stablecoins (all ~$1) so rank by USD value received.
  if (side === 'sell') ok.sort((a, b) => (b.amountOutUsd || 0) - (a.amountOutUsd || 0));
  const fastest = ok.reduce((m, r) => r.etaSeconds != null && (m == null || r.etaSeconds < m.etaSeconds) ? r : m, null);
  return { side, usd, anchor: { assetId: anchor.assetId, symbol: anchor.symbol, chain: anchor.blockchain, priceUsd: anchorPrice }, at: new Date().toISOString(), best: ok[0]?.asset || null, fastest: fastest?.asset || null,
    routes: [...ok, ...rows.filter(r => !r.ok)],
    note: 'Live dry quotes from NEAR Intents 1Click for the same USD amount, fees included. Excludes the network gas your own wallet pays to send (e.g. Ethereum gas is usually higher than Tron, Solana, Base or Arbitrum).' };
}

import * as LG from '../shared/legal.js';
// ZEC Route worker: swap/routing, agent API + MCP, transparency, verify. Non-custodial (NEAR Intents 1Click).
import { makeCore, shield, scheduled as coreCron, withRefCookie, html, SEC, ensureSchema, tokens as tokenList } from '../shared/core.js';
import * as P from '../shared/pages.js';
import A from './legacy-assets.json';
import BRAND from '../shared/brand-zecroute.svg.txt';
import APPLE_B64 from '../shared/apple-route.b64.txt';
import OG_B64 from '../shared/og-zecroute.b64.txt';
import * as G from '../shared/guides.js';
const RECIPIENTS = ['0x0e0289E7B3Ecc36e03332C3950F8192EEfE0334C', '0x419c16E22a8f6D76F4D8F60fba76C3E57CbFAA45'];
const cfg = { site: 'zecroute', name: 'ZEC Route', origin: 'https://zecroute.com', primary: true, feeRecipient: RECIPIENTS[0], allFeeRecipients: RECIPIENTS, feeBps: 60, refSharePct: 40, referral: 'zecroute', legacy: true, ogB64: OG_B64.trim(),
  blocked: new Set(['KR', 'KP', 'IR', 'CU', 'SY', 'RU', 'BY']), icon: '/favicon.svg', rumToken: '', gscToken: '',
  nav: [['/', 'Swap'], ['/#routes', 'Compare'], ['/stablecoins', 'Stablecoins'], ['/assets', 'Assets'], ['/verify', 'Verify'], ['/transparency', 'Transparency'], ['/referral', 'Earn'], ['/docs', 'API & MCP']],
  footer: [['/how-it-works', 'How it works'], ['/guides', 'Guides'], ['/swap', 'All pairs'], ['/buy-zec-and-shield', 'Shield ZEC'], ['/request', 'Payment links'], ['/widget', 'Widget'], ['/status', 'Status'], ['/zh/', '中文'], ['https://zecpocket.com', 'ZecPocket wallet']] };
const core = makeCore(cfg);
const SITEMAP = ['/', '/zh/', '/stablecoins', '/assets', '/swap', '/guides', ...G.GUIDES.map(g => '/guides/' + g[0]), ...P.PAIRS.map(p => '/swap/' + p[0]), '/buy-zec-and-shield', '/how-it-works', '/verify', '/transparency', '/referral', '/docs', '/request', '/widget', '/status', '/security', '/legal', ...LG.LEGAL_ORDER];
const blockedPage = () => P.layout(cfg, { title: 'Not available in your region | ZEC Route', desc: 'Not available in your region.', path: '/', noindex: true, body: '<article class="zx-doc"><h1>Not available in your region</h1><p>ZEC Route is not offered in your country or region (sanctioned jurisdictions, Russia, Belarus and the Republic of Korea). See the <a href="/terms">Terms</a>.</p></article>' });
const js = (src, ttl = 300) => new Response(src, { headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'public, max-age=' + ttl, ...SEC } });
const legacyHtml = (name, extra = {}) => html(A[name].replaceAll('{{ORIGIN}}', cfg.origin), 200, extra);
// ---- Cron fan-out (free plan: no new cron triggers). On the existing */10 schedule, also run the
// scheduled jobs of zecroute-compute and zecroute-oss through service bindings, authenticated by CRON_FANOUT_SECRET.
// Each target throttles itself (run-at-most-every-N-minutes), so the shared frequency cannot over-run them.
async function fanout(env) {
  const out = {};
  const targets = [['compute', env.COMPUTE, 'https://compute.internal/compute/internal/cron'], ['oss', env.OSS, 'https://oss.internal/oss/internal/cron']];
  for (const [name, svc, url] of targets) {
    if (!svc || !env.CRON_FANOUT_SECRET) { out[name] = 'not_configured'; continue; }
    try {
      const r = await svc.fetch(url, { method: 'POST', headers: { 'x-cron-fanout': env.CRON_FANOUT_SECRET } });
      const t = await r.text();
      try { out[name] = { status: r.status, body: JSON.parse(t) }; } catch { out[name] = { status: r.status, body: t.slice(0, 300) }; }
    } catch (e) { out[name] = { error: String(e?.message || e).slice(0, 200) }; }
  }
  return out;
}
function fanoutSecretOk(req, env) {
  const want = env.CRON_FANOUT_SECRET || '', got = req.headers.get('x-cron-fanout') || '';
  if (want.length < 32 || got.length !== want.length) return false;
  let d = 0; for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return d === 0;
}
// Preview URLs (<version>-zecroute.sbae36175.workers.dev) are served as-is for testing, never indexed.
const PREVIEW_RE = /^[a-z0-9-]+-zecroute\.sbae36175\.workers\.dev$/;
async function previewWrap(req, res) { if (!PREVIEW_RE.test(new URL(req.url).hostname)) return res; const r2 = new Response(res.body, res); r2.headers.set('x-robots-tag', 'noindex, nofollow'); return r2; }
export default {
  async fetch(req, env, ctx) { cfg.rumToken = typeof env?.CF_RUM_TOKEN === 'string' ? env.CF_RUM_TOKEN : ''; return previewWrap(req, await handle(req, env, ctx)); },
  async scheduled(ev, env, ctx) { cfg.rumToken = typeof env?.CF_RUM_TOKEN === 'string' ? env.CF_RUM_TOKEN : ''; return cron(ev, env, ctx); }
};
async function handle(req, env, ctx) {
    const u0 = new URL(req.url);
    if (u0.pathname === '/internal/cron-fanout') {
      if (req.method !== 'POST' || !fanoutSecretOk(req, env)) return new Response('Not found', { status: 404 });
      return new Response(JSON.stringify({ ok: true, at: new Date().toISOString(), fanout: await fanout(env) }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    const url = new URL(req.url), p = url.pathname;
    const s = await shield(req, env, ctx, url); if (s) return s;
    if (url.hostname !== 'zecroute.com' && url.hostname !== 'localhost' && !PREVIEW_RE.test(url.hostname) && (req.method === 'GET' || req.method === 'HEAD') && !p.startsWith('/api/') && p !== '/mcp') return Response.redirect('https://zecroute.com' + p + url.search, 301);
    if (p === '/robots.txt') return new Response('User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /pay\nDisallow: /embed\nDisallow: /s/\nDisallow: /referral/dashboard\n\nSitemap: https://zecroute.com/sitemap.xml\n', { headers: { 'content-type': 'text/plain', 'cache-control': 'public, max-age=3600' } });
    if (p === '/sitemap.xml') return new Response(P.sitemap(cfg, SITEMAP), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    if (typeof env?.INDEXNOW_KEY === 'string' && env.INDEXNOW_KEY && p === '/' + env.INDEXNOW_KEY + '.txt') return new Response(env.INDEXNOW_KEY, { headers: { 'content-type': 'text/plain' } });
    if (p === '/favicon.svg') return new Response(BRAND, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
    if (p === '/favicon.ico') return Response.redirect('https://zecroute.com/favicon.svg', 301);
    if (p === '/apple-touch-icon.png' || p === '/apple-touch-icon-precomposed.png') { const b = atob(APPLE_B64.trim()), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Response(u, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=604800' } }); }
    if (p === '/style.css') return new Response(A.CSS, { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    if (p === '/qr.js') return js(A.QRJS, 86400);
    if (p === '/pay.js') return js(A.PAYJS);
    if (p === '/request.js') return js(A.REQJS);
    if (p === '/widget.js') return js(A.WIDGETJS.replaceAll('{{ORIGIN}}', cfg.origin));
    if (p === '/widget-docs.js') return js(A.WIDGETDOCSJS);
    if (p === '/app.js') return Response.redirect('https://zecroute.com/ui.js', 302);
    const r = await core.handle(req, env, ctx, url); if (r) return r.headers.get('content-type')?.startsWith('text/html') ? withRefCookie(r, url) : r;
    const cc = req.cf?.country || 'XX';
    let page = null;
    if (p === '/') page = P.home(cfg, { path: '/', title: 'ZEC Route — the fastest way into and out of Zcash (ZEC), non-custodial', desc: 'Swap BTC, ETH, USDT, USDC, SOL and 200+ assets to Zcash and back. Live price before any address, flat ' + (cfg.feeBps / 100).toFixed(2) + '% fee, every swap verifiable on-chain. Powered by NEAR Intents.', h1: 'The fastest way into and out of ZEC', lead: 'See the live price first. Swap from 200+ assets with no account. We never hold your funds — NEAR Intents settles, and every swap is verifiable on-chain.', from: 'eth:USDT', to: 'zec:ZEC' });
    else if (p === '/zh' || p === '/zh/') page = P.homeZh(cfg);
    else if (p === '/swap') page = P.pairIndex(cfg);
    else if (p === '/stablecoins') page = P.stablecoins(cfg);
    else if (p === '/assets') page = P.assetsPage(cfg, await tokenList());
    else if (p.startsWith('/swap/')) { const pr = P.PAIRS.find(x => x[0] === p.slice(6)); let more = ''; if (pr) { const q = await G.exampleQuote(core, cfg, env, ctx, pr[1], pr[2]); more = G.pairMore(cfg, { from: pr[1], to: pr[2], A: pr[3], B: pr[4] }, q); } page = P.pairPage(cfg, p.slice(6), more); }
    else if (p === '/guides') page = G.guideIndex(cfg);
    else if (p.startsWith('/guides/')) { const gs = p.slice(8); let qs = null; if (gs === 'buy-zec-with-usdt') qs = await Promise.all([G.exampleQuote(core, cfg, env, ctx, 'eth:USDT', 'zec:ZEC', 100), G.exampleQuote(core, cfg, env, ctx, 'tron:USDT', 'zec:ZEC', 100)]); else if (gs === 'sell-zec-for-usdt') qs = await Promise.all([G.exampleQuote(core, cfg, env, ctx, 'zec:ZEC', 'tron:USDT', 1), G.exampleQuote(core, cfg, env, ctx, 'zec:ZEC', 'sol:USDC', 1)]); else if (gs === 'zcash-swap-api-for-ai-agents') qs = [await G.exampleQuote(core, cfg, env, ctx, 'eth:USDC', 'zec:ZEC', 100)]; page = G.guidePage(cfg, gs, qs); }
    else if (p === '/buy-zec-and-shield') page = P.shieldGuide(cfg);
    else if (p === '/request') return withRefCookie(legacyHtml('REQUEST'), url);
    else if (p === '/widget') return legacyHtml('WIDGET');
    else if (p === '/pay') return legacyHtml('PAY', { 'x-robots-tag': 'noindex' });
    else if (p === '/embed') { const h = new Headers({ 'content-type': 'text/html; charset=utf-8', ...SEC, 'content-security-policy': SEC['content-security-policy'].replace("frame-ancestors 'none'", 'frame-ancestors *'), 'x-robots-tag': 'noindex' }); h.delete('x-frame-options'); return new Response(A.PAY.replaceAll('{{ORIGIN}}', cfg.origin).replace('<body>', '<body class="embed">'), { headers: h }); }
    if (page) { if (cfg.blocked.has(cc)) return html(blockedPage(), 451, { 'cache-control': 'no-store' }); return withRefCookie(html(page), url); }
    return html(P.layout(cfg, { title: 'Not found | ZEC Route', desc: 'Not found', path: p, noindex: true, body: '<article class="zx-doc"><h1>Page not found</h1><p><a href="/">Go to the swap</a> · <a href="/verify">Verify a swap</a></p></article>' }), 404);
}
async function cron(ev, env, ctx) {
    ctx.waitUntil((async () => {
      try { await coreCron(env, cfg); } catch (e) { console.log('core cron', e?.message); }
      try { console.log('fanout', JSON.stringify(await fanout(env)).slice(0, 1500)); } catch (e) { console.log('fanout', e?.message); }
    })());
  }


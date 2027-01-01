// Hackathon entry point. It serves the existing ZEC Route bundle unchanged and adds the testnet
// private route in front of it. Production does not load this file.
import base from '../live/worker.js';
import { Maker, SCHEMA, config } from './lib/maker.js';
import { page, verifyPage, CSS } from './page.js';
import { buildTx, payToKeyHash } from './lib/zcash.js';
import { signTx } from './lib/bsc.js';

const PRODUCTION = 'zecroute.com';
const reply = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const on = env => env.PRIVATE_ROUTE === 'on';

// The deployed demo's config, written once when the isolate starts. A matching request returns this text.
const CONFIG_JSON = '{"chainId":97,"vault":"0x46e756657cbd5cac1d7bc2d3c0e46e589a055d61","bscRpc":"https://bsc-testnet-rpc.publicnode.com","lwd":"https://testnet.lwd.zfnd.org","amounts":["0.0001","0.0002","0.0005"],"rate":2,"bnbConfirmations":3,"zecConfirmations":2,"bscExplorer":"https://testnet.bscscan.com/tx/","zecExplorer":"https://testnet.zecblock.com/tx/"}';
const PAGES = { private: page(), verify: verifyPage() };
let cachedConfig;

function configBody(env) {
  const c = config(env), rpc = env.PUBLIC_BSC_RPC || c.bscRpc, explorers = [env.BSC_EXPLORER || '', env.ZEC_EXPLORER || ''];
  if (c.vault === '0x46e756657cbd5cac1d7bc2d3c0e46e589a055d61' && rpc === 'https://bsc-testnet-rpc.publicnode.com' && c.lwd === 'https://testnet.lwd.zfnd.org' && c.amounts.join() === '0.0001,0.0002,0.0005' && c.rate === 2 && c.bnbConf === 3 && c.zecConf === 2 && explorers[0] === 'https://testnet.bscscan.com/tx/' && explorers[1] === 'https://testnet.zecblock.com/tx/') return CONFIG_JSON;
  const key = [c.vault, rpc, c.lwd, c.amounts.join(), c.rate, c.bnbConf, c.zecConf, ...explorers].join('|');
  if (cachedConfig?.key !== key) cachedConfig = { key, body: JSON.stringify({ chainId: 97, vault: c.vault, bscRpc: rpc, lwd: c.lwd, amounts: c.amounts, rate: c.rate, bnbConfirmations: c.bnbConf, zecConfirmations: c.zecConf, bscExplorer: explorers[0], zecExplorer: explorers[1] }) };
  return cachedConfig.body;
}

// Nothing on this host is meant for search engines. Production is a different Worker and keeps its own tags.
const ROBOTS = 'noindex, nofollow';
function noindex(res, p) {
  if (p === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain; charset=utf-8', 'x-robots-tag': ROBOTS, 'cache-control': 'no-store' } });
  if (p === '/sitemap.xml') return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>', { headers: { 'content-type': 'application/xml; charset=utf-8', 'x-robots-tag': ROBOTS, 'cache-control': 'no-store' } });
  const html = res.headers.get('content-type')?.startsWith('text/html');
  const out = html ? new HTMLRewriter()
    .on('meta[name="robots"]', { element: e => { e.setAttribute('content', ROBOTS); } })
    .on('link[rel="canonical"]', { element: e => { e.remove(); } })
    .on('head', { element: e => { e.append(`<meta name="robots" content="${ROBOTS}">`, { html: true }); } })
    .transform(res) : new Response(res.body, res);
  out.headers.set('x-robots-tag', ROBOTS);
  return out;
}

// The first signature builds curve tables, which costs several times the free plan's 10 ms per request.
// Startup has its own, larger allowance, so spend it here on a throwaway transaction.
{
  const key = new Uint8Array(32).fill(1), script = payToKeyHash(new Uint8Array(20));
  for (let i = 0; i < 3; i++) { buildTx({ branch: 1, inputs: [{ txid: '00'.repeat(32), vout: 0, value: 2, script, key }], outputs: [{ value: 1, script }] }); signTx({ key, nonce: i, gasPrice: 1n, gas: 21000, to: '0x' + '00'.repeat(20) }); }
}

let schema;
const ready = env => schema ||= env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))).catch(e => { schema = null; throw e; });

const hits = new Map();
function limited(req, max) {
  const k = (req.headers.get('cf-connecting-ip') || 'local') + ':' + Math.floor(Date.now() / 3600000), n = (hits.get(k) || 0) + 1;
  if (hits.size > 5000) hits.clear();
  hits.set(k, n); return n > max;
}

let csp;
function html(body, env) {
  const nodes = [...new Set([env.PUBLIC_BSC_RPC || env.BSC_RPC, env.ZEC_LWD].filter(Boolean).map(u => new URL(u).origin))].join(' ');
  if (csp?.nodes !== nodes) csp = { nodes, value: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ${nodes}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` };
  return new Response(body, { headers: {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
    'content-security-policy': csp.value
  } });
}

async function api(req, env, ctx, path) {
  if (path === 'config' && req.method === 'GET') {
    return new Response(configBody(env), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  }
  const maker = new Maker(env); await ready(env);
  if (path === 'orders' && req.method === 'POST') {
    if (limited(req, 60)) return reply({ error: 'Too many swaps from this connection. Try again in an hour.' }, 429);
    const b = await req.json().catch(() => null); if (!b) return reply({ error: 'Bad request' }, 400);
    return reply(await maker.quote(b), 201);
  }
  const m = /^orders\/([0-9a-f]{32})(\/claim)?$/.exec(path);
  if (m && (m[2] ? req.method === 'POST' : req.method === 'GET')) {
    const hint = m[2] ? String((await req.json().catch(() => ({}))).txid || '') : undefined;
    let o = await maker.advance(m[1], hint);
    if (o?.status === 'secret_seen') o = await maker.advance(m[1]);
    return o ? reply(maker.view(o)) : reply({ error: 'Swap not found' }, 404);
  }
  return reply({ error: 'Not found' }, 404);
}

// The existing bundle knows only its production host and has a regional policy for real-money swaps.
// This deployment moves no real money, so it reads pages from it and refuses anything that would trade.
async function existingSite(req, env, ctx, url) {
  const p = url.pathname, readOnly = req.method === 'GET' || req.method === 'HEAD';
  if (!readOnly && p !== '/api/v1/quote') return reply({ error: 'This is a testnet demo. Swaps with real funds run only on ' + PRODUCTION + '.', code: 'testnet_demo' }, 403);
  if (p.startsWith('/api/admin') || p.startsWith('/internal')) return reply({ error: 'Not found' }, 404);
  const target = new URL(url); target.protocol = 'https:'; target.host = PRODUCTION; target.port = '';
  const res = await base.fetch(new Request(target, { method: req.method, headers: req.headers, body: readOnly ? undefined : req.body, cf: {} }), env, ctx);
  if (!on(env) || !res.headers.get('content-type')?.startsWith('text/html')) return res;
  const out = new HTMLRewriter()
    .on('script[data-cf-beacon]', { element: e => { e.remove(); } })
    .on('nav.zx-nav', { element: e => { e.prepend('<a href="/private">Private swap</a>', { html: true }); } })
    .on('body', { element: e => { e.prepend('<div style="background:#f4b728;color:#111;text-align:center;font-weight:700;font-size:14px;padding:8px 14px">Hackathon testnet demo. <a href="/private" style="color:#111;text-decoration:underline">Open the private swap</a>. Swaps on this page are switched off here.</div>', { html: true }); } })
    .transform(res);
  out.headers.set('cache-control', 'no-store');
  return out;
}

export default {
  async fetch(req, env, ctx) {
    const res = await route(req, env, ctx);
    return on(env) ? noindex(res, new URL(req.url).pathname) : res;
  },
  async scheduled(_, env) { if (on(env)) { await ready(env); console.log(JSON.stringify(await new Maker(env).tick(6))); } }
};

async function route(req, env, ctx) {
  const url = new URL(req.url), p = url.pathname;
  if (on(env)) {
    if (p === '/private' || p === '/private/') return html(PAGES.private, env);
    if (p === '/private/verify') return html(PAGES.verify, env);
    if (p === '/private.css') return new Response(CSS, { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=300' } });
    if (p.startsWith('/api/private/')) {
      try { return await api(req, env, ctx, p.slice(13)); }
      catch (e) { if (!e.status) console.log('private api', e.stack || e); return reply({ error: e.status ? e.message : 'A testnet node did not answer. The swap is safe; retrying.' }, e.status || 502); }
    }
  }
  return existingSite(req, env, ctx, url);
}

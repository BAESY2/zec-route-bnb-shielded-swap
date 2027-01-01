// Shared server core for zecroute.com and zecpocket.com (Cloudflare Workers free tier).
// Non-custodial: only calls the NEAR Intents 1Click API; users send funds to 1Click one-time deposit addresses.
import * as P from './pages.js';
import * as LG from './legal.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import UI_JS from '../dist/ui.js.txt';
import UI_CSS from './ui.css.txt';
import { tokenIconResponse } from './tokenicons.js';
import { market, compare } from './core.market.js';

const API = 'https://1click.chaindefuser.com/v0';
export const ONECLICK_BPS = 0; // measured 2026-12-11: without an API key 1Click passes our appFee through 1:1 and adds no fee of its own (stable pair test)
const OFAC_BASE = 'https://raw.githubusercontent.com/0xB10C/ofac-sanctioned-digital-currency-addresses/lists/sanctioned_addresses_';
const OFAC_SYMS = ['XBT', 'ETH', 'USDT', 'USDC', 'TRX', 'ZEC', 'LTC', 'BSC', 'BCH', 'DASH', 'ETC', 'ARB', 'XRP', 'SOL', 'XMR', 'XVG', 'BTG'];
export const SCANNER = /(?:^|\/)(?:\.env|\.git|\.svn|\.hg|\.aws|\.ssh|\.ds_store|\.vscode|\.idea|wp-[a-z]|wordpress|xmlrpc|phpmyadmin|pma\/|cgi-bin|vendor\/phpunit|actuator|telescope|_profiler|server-status|boaform|hnap1)|\.(?:php\d?|asp|aspx|jsp|cgi|sql|bak|old|orig|swp|ini|log|ya?ml|env|tar|gz|rar|7z)(?:$|[\/?])/i;
const BAD_UA = /(zgrab|masscan|nikto|sqlmap|nuclei|censysinspect|expanse|nmap|dirbuster|gobuster|ffuf|wpscan|mozlila|l9explore|fuzz)/i;
const EVM = new Set(['eth', 'base', 'arb', 'bsc', 'pol', 'op', 'avax', 'gnosis', 'bera', 'monad', 'plasma', 'xlayer', 'adi', 'sonic', 'linea', 'scroll', 'zksync', 'blast', 'mantle', 'abstract']);
const DEFAULT_CHAIN = { DAI: 'eth', USD1: 'eth', ZEC: 'zec', BTC: 'btc', ETH: 'eth', SOL: 'sol', USDC: 'eth', USDT: 'eth', NEAR: 'near', DOGE: 'doge', LTC: 'ltc', XRP: 'xrp', BNB: 'bsc', TRX: 'tron', TON: 'ton', SUI: 'sui', ADA: 'cardano', BCH: 'bch', DASH: 'dash', XLM: 'stellar', APT: 'aptos' };
const FINAL = new Set(['SUCCESS', 'REFUNDED', 'FAILED']);
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export const rid = (n = 10) => { const a = 'abcdefghijkmnpqrstuvwxyz23456789'; return [...crypto.getRandomValues(new Uint8Array(n))].map(x => a[x % a.length]).join(''); };
const now = () => Date.now();
const day = (t = now()) => new Date(t).toISOString().slice(0, 10);
const safeEq = (a, b) => { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-api-key,x-ref-secret,mcp-session-id,mcp-protocol-version,authorization', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS', 'access-control-expose-headers': 'retry-after' };
export const CSP = "default-src 'none'; script-src 'self' https://static.cloudflareinsights.com https://challenges.cloudflare.com 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; frame-src https://challenges.cloudflare.com; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
export const SEC = { 'content-security-policy': CSP, 'strict-transport-security': 'max-age=63072000; includeSubDomains', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()', 'cross-origin-opener-policy': 'same-origin' };
export const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...CORS, ...extra } });
const err = (code, msg, status = 400, extra = {}) => json({ error: msg, code, ...extra }, status);
export const html = (body, status = 200, extra = {}) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=120', ...SEC, ...extra } });
const text = (body, type = 'text/plain; charset=utf-8', extra = {}) => new Response(body, { headers: { 'content-type': type, 'cache-control': 'public, max-age=600', ...CORS, ...extra } });

// ---------- per-isolate memory ----------
const MEM = { tokens: null, tokensAt: 0, est: new Map(), rl: new Map(), screen: null, screenAt: 0, block: new Map() };
function memLimit(key, max, winMs) { const w = Math.floor(now() / winMs); const k = key + ':' + w; const n = (MEM.rl.get(k) || 0) + 1; MEM.rl.set(k, n); if (MEM.rl.size > 5000) MEM.rl.clear(); return n <= max; }

// ---------- D1 ----------
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS agents(id TEXT PRIMARY KEY, address TEXT, wallet_verified INTEGER, pubkey TEXT, token_hash TEXT, caps TEXT, label TEXT, status TEXT, created INTEGER, expires INTEGER, last_seen INTEGER, throttled_until INTEGER)",
  "CREATE TABLE IF NOT EXISTS agent_chal(id TEXT PRIMARY KEY, address TEXT, pubkey TEXT, message TEXT, exp INTEGER)",
  "CREATE TABLE IF NOT EXISTS nonces(k TEXT PRIMARY KEY, exp INTEGER)",
  "CREATE TABLE IF NOT EXISTS idem(k TEXT PRIMARY KEY, body_hash TEXT, resp TEXT, exp INTEGER)",
  "CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, ts INTEGER, day TEXT, site TEXT, ev TEXT, path TEXT, ref TEXT, sid TEXT, country TEXT, lang TEXT, meta TEXT)",
  "CREATE INDEX IF NOT EXISTS ev_day ON events(day, site, ev)",
  "CREATE INDEX IF NOT EXISTS ev_ref ON events(ref, ev)",
  "CREATE TABLE IF NOT EXISTS swaps(id TEXT PRIMARY KEY, ts INTEGER, site TEXT, via TEXT, from_asset TEXT, to_asset TEXT, from_sym TEXT, to_sym TEXT, from_chain TEXT, to_chain TEXT, amount_in TEXT, amount_in_usd REAL, amount_out TEXT, amount_out_usd REAL, min_out TEXT, deposit_address TEXT, deposit_memo TEXT, deadline TEXT, recipient TEXT, refund_to TEXT, sender TEXT, ref TEXT, ref_bps INTEGER, op_bps INTEGER, ref_onchain INTEGER, api_key TEXT, status TEXT, status_ts INTEGER, origin_tx TEXT, dest_tx TEXT, correlation_id TEXT, ip_hash TEXT, country TEXT)",
  "CREATE INDEX IF NOT EXISTS sw_dep ON swaps(deposit_address)",
  "CREATE INDEX IF NOT EXISTS sw_ts ON swaps(ts)",
  "CREATE INDEX IF NOT EXISTS sw_ref ON swaps(ref)",
  "CREATE INDEX IF NOT EXISTS sw_status ON swaps(status, ts)",
  "CREATE TABLE IF NOT EXISTS refs(code TEXT PRIMARY KEY, key_hash TEXT, payout TEXT, payout_chain TEXT, onchain INTEGER, label TEXT, created INTEGER, disabled INTEGER DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS payouts(id INTEGER PRIMARY KEY, code TEXT, amount_usd REAL, ts INTEGER, note TEXT)",
  "CREATE TABLE IF NOT EXISTS apikeys(key_hash TEXT PRIMARY KEY, prefix TEXT, name TEXT, ref TEXT, created INTEGER, disabled INTEGER DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS blocklist(address TEXT PRIMARY KEY, note TEXT, added INTEGER)",
  "CREATE TABLE IF NOT EXISTS ratelimit(k TEXT PRIMARY KEY, win INTEGER, n INTEGER)",
  "CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT)",
  "CREATE TABLE IF NOT EXISTS holds(id TEXT PRIMARY KEY, ts INTEGER, site TEXT, reason TEXT, recipient TEXT, refund_to TEXT, ip_hash TEXT, amount_usd REAL, status TEXT, note TEXT)",
  "CREATE TABLE IF NOT EXISTS allowlist(address TEXT PRIMARY KEY, until INTEGER, note TEXT)"
];
export const SCHEMA_SQL = SCHEMA.join(';\n') + ';';
export async function ensureSchema(env) { await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))); }
async function d1Limit(env, key, max, winSec) {
  const w = Math.floor(now() / 1000 / winSec);
  const r = await env.DB.prepare("INSERT INTO ratelimit(k,win,n) VALUES(?1,?2,1) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN win = ?2 THEN n + 1 ELSE 1 END, win = ?2 RETURNING n").bind(key, w).first();
  return (r?.n || 1) <= max;
}

// ---------- shield: scanner 404 + KV offender list with 24h expiry + tarpit. Purely defensive. ----------
const ipOf = req => req.headers.get('cf-connecting-ip') || '0.0.0.0';
async function isOffender(env, ip) {
  if (!env.SHIELD) return false;
  const c = MEM.block.get(ip); if (c && c.exp > now()) return c.v;
  let v = false; try { v = !!(await env.SHIELD.get('ban:' + ip, { cacheTtl: 300 })); } catch (e) {}
  MEM.block.set(ip, { v, exp: now() + 60000 }); if (MEM.block.size > 5000) MEM.block.clear();
  return v;
}
function strike(env, ctx, ip, why) {
  if (!env.SHIELD) return;
  if (!memLimit('strike:' + ip, 6, 600000)) { // >6 bad hits in 10 min -> ban 24h
    MEM.block.set(ip, { v: true, exp: now() + 600000 });
    ctx.waitUntil(env.SHIELD.put('ban:' + ip, JSON.stringify({ why, at: new Date().toISOString() }), { expirationTtl: 86400 }).catch(() => {}));
  }
}
const tarpit = ms => new Promise(r => setTimeout(r, ms));
export async function shield(req, env, ctx, url) {
  const p = url.pathname, ua = req.headers.get('user-agent') || '';
  const agentRoute = p.startsWith('/api/v1/') || p === '/mcp' || p === '/openapi.json' || p === '/llms.txt' || p.startsWith('/.well-known/');
  const ip = ipOf(req);
  if (SCANNER.test(p) || (!agentRoute && BAD_UA.test(ua))) {
    strike(env, ctx, ip, 'scanner');
    if (await isOffender(env, ip)) await tarpit(4000);
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', 'cache-control': 'public, max-age=3600' } });
  }
  if (await isOffender(env, ip)) {
    if (p.startsWith('/api/') || p === '/mcp') return err('blocked', 'Too many bad requests from this IP. Try again later.', 429, { 'retry-after': '3600' });
    await tarpit(2000);
  }
  return null;
}

// ---------- tokens / assets ----------
export async function tokens() {
  if (MEM.tokens && now() - MEM.tokensAt < 120000) return MEM.tokens;
  const cache = caches.default, key = new Request('https://cache.internal/1click-tokens-v2');
  let res = await cache.match(key);
  if (!res) {
    const up = await fetch(API + '/tokens');
    if (!up.ok) { if (MEM.tokens) return MEM.tokens; throw Object.assign(new Error('Price service unavailable, try again shortly'), { status: 502 }); }
    const list = (await up.json()).filter(t => t.assetId && t.symbol && typeof t.decimals === 'number' && !t.assetId.startsWith('1cs_v1:'))
      .map(t => ({ assetId: t.assetId, symbol: t.symbol, blockchain: t.blockchain, decimals: t.decimals, price: t.price }));
    res = new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=180' } });
    await cache.put(key, res.clone());
  }
  MEM.tokens = await res.json(); MEM.tokensAt = now();
  return MEM.tokens;
}
export function resolveAsset(list, s) {
  if (!s) return null; s = String(s).trim();
  const t = list.find(x => x.assetId === s); if (t) return t;
  let chain = null, sym; const m = s.split(/[:@/]/);
  if (m.length === 2) { const [a, b] = m; if (list.some(x => x.blockchain === a.toLowerCase())) { chain = a.toLowerCase(); sym = b.toUpperCase(); } else { sym = a.toUpperCase(); chain = b.toLowerCase(); } }
  else { sym = s.toUpperCase(); chain = DEFAULT_CHAIN[sym] || null; }
  return list.find(x => x.symbol.toUpperCase() === sym && (!chain || x.blockchain === chain)) || null;
}
function toUnits(dec, decimals) {
  dec = String(dec ?? '').trim().replace(',', '.');
  if (!/^\d{1,15}(\.\d{1,24})?$/.test(dec)) throw Object.assign(new Error('Enter a valid amount'), { status: 400 });
  const [i, f = ''] = dec.split('.');
  if (f.length > decimals) throw Object.assign(new Error('Too many decimals for this token'), { status: 400 });
  const u = (BigInt(i) * 10n ** BigInt(decimals) + BigInt((f + '0'.repeat(decimals)).slice(0, decimals) || '0')).toString();
  if (u === '0') throw Object.assign(new Error('Amount must be greater than 0'), { status: 400 });
  return u;
}
const addrOk = a => typeof a === 'string' && a.length >= 20 && a.length <= 512 && /^[A-Za-z0-9._:\-]+$/.test(a);
const tAddr = a => /^t[13][1-9A-HJ-NP-Za-km-z]{33}$/.test(a || '');
export function checkAddress(chain, a, role) {
  if (!a) return 'Enter your ' + role + ' address';
  if (chain === 'zec') return tAddr(a) ? null : 'ZEC ' + role + ' address must be transparent (t1… or t3…). NEAR Intents cannot deliver to shielded u1/zs addresses yet; shield it in your wallet after it arrives.';
  if (EVM.has(chain)) return /^0x[0-9a-fA-F]{40}$/.test(a) ? null : 'Enter a valid 0x… ' + role + ' address';
  if (chain === 'btc') return /^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(a) ? null : 'Enter a valid Bitcoin ' + role + ' address';
  if (chain === 'near') return /^([a-f0-9]{64}|0x[0-9a-f]{40}|(([a-z0-9]+[-_])*[a-z0-9]+\.)+(near|tg))$/.test(a) ? null : 'Enter a valid NEAR account (name.near or 64-hex implicit account)';
  if (chain === 'tron') return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a) ? null : 'Enter a valid Tron T… ' + role + ' address';
  if (chain === 'sol') return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) ? null : 'Enter a valid Solana ' + role + ' address';
  return addrOk(a) ? null : 'Enter a valid ' + role + ' address';
}

// ---------- screening: OFAC SDN digital-currency addresses (refreshed daily) + owner blocklist ----------
async function screenSet(env) {
  if (MEM.screen && now() - MEM.screenAt < 600000) return MEM.screen;
  const s = new Set();
  const r = await env.DB.prepare("SELECT v FROM meta WHERE k='ofac'").first(); if (r?.v) for (const a of JSON.parse(r.v)) s.add(a);
  const { results } = await env.DB.prepare('SELECT address FROM blocklist').all(); for (const x of results) s.add(String(x.address).toLowerCase());
  if (s.size < 100) throw Object.assign(new Error('Screening list unavailable, try again shortly'), { status: 503 }); // fail closed
  MEM.screen = s; MEM.screenAt = now(); return s;
}
export async function screen(env, addrs) { const s = await screenSet(env); return addrs.some(a => a && s.has(String(a).trim().toLowerCase())); }
export async function refreshOfac(env) {
  const all = new Set(); const per = {};
  await Promise.all(OFAC_SYMS.map(async sym => {
    try { const r = await fetch(OFAC_BASE + sym + '.txt'); if (!r.ok) return; const lines = (await r.text()).split(/\s+/).map(x => x.trim()).filter(x => x.length >= 20); per[sym] = lines.length; lines.forEach(x => all.add(x.toLowerCase())); } catch (e) {}
  }));
  if (all.size < 100) throw new Error('OFAC refresh returned too few addresses: ' + all.size);
  await env.DB.batch([env.DB.prepare("INSERT OR REPLACE INTO meta(k,v) VALUES('ofac',?)").bind(JSON.stringify([...all])), env.DB.prepare("INSERT OR REPLACE INTO meta(k,v) VALUES('ofac_meta',?)").bind(JSON.stringify({ at: new Date().toISOString(), count: all.size, per, source: 'US Treasury OFAC SDN list via github.com/0xB10C/ofac-sanctioned-digital-currency-addresses' }))]);
  MEM.screen = null; return { count: all.size, per };
}
const BLOCK_MSG = 'This swap cannot be processed. See our Acceptable Use Policy.';

// ---------- fees and referrals ----------
const onchainRecipient = a => /^0x[0-9a-fA-F]{40}$/.test(a) || /^[a-z0-9_\-]+(\.[a-z0-9_\-]+)*\.near$/.test(a) || /^[0-9a-f]{64}$/.test(a);
async function refInfo(env, cfg, code) {
  if (!code) return null; code = String(code).trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(code)) { if (cfg.allFeeRecipients.some(x => x.toLowerCase() === code.toLowerCase())) return null; return { code: code.toLowerCase(), payout: code, onchain: 1 }; }
  if (!/^[a-z0-9]{4,16}$/i.test(code)) return null;
  const r = await env.DB.prepare('SELECT code, payout, onchain, disabled FROM refs WHERE code = ?').bind(code.toLowerCase()).first();
  return r && !r.disabled ? r : null;
}
export function sharePct(cfg, env) { return Math.max(0, Math.min(80, Number(env.REF_SHARE_PCT || cfg.refSharePct || 40))); }
export function feePlan(cfg, env, ref) {
  const refBps = ref ? Math.round(cfg.feeBps * sharePct(cfg, env) / 100) : 0;
  const split = ref && ref.onchain && refBps > 0;
  const appFees = split ? [{ recipient: cfg.feeRecipient, fee: cfg.feeBps - refBps }, { recipient: ref.payout, fee: refBps }] : [{ recipient: cfg.feeRecipient, fee: cfg.feeBps }];
  for (const f of appFees) if (/^0x/i.test(f.recipient)) f.recipient = f.recipient.toLowerCase();
  return { appFees, refBps, opBps: split ? cfg.feeBps - refBps : cfg.feeBps, totalBps: cfg.feeBps + ONECLICK_BPS, refOnchain: ref ? (ref.onchain ? 1 : 0) : 0 };
}

// ---------- 1Click ----------
const fmtAsset = t => ({ assetId: t.assetId, symbol: t.symbol, chain: t.blockchain, decimals: t.decimals, priceUsd: t.price ?? null });
async function oneclickQuote(body) {
  let up; try { up = await fetch(API + '/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch (e) { throw Object.assign(new Error('Price service unreachable, try again'), { status: 502 }); }
  const d = await up.json().catch(() => ({}));
  if (!up.ok || !d.quote) {
    let m = String(d.message || ('Quote failed (' + up.status + ')'));
    if (/failed to get quote/i.test(m)) m = 'No market maker can fill this right now. Try a larger amount or another pair.';
    else if (/too low|minimum|amount is too small/i.test(m)) m = 'Amount is below the minimum for this route. Try a larger amount.';
    else if (/recipient|refund|address/i.test(m)) m = 'One of the addresses is not valid for its chain: ' + m;
    else if (up.status >= 500 || /internal server error/i.test(m)) m = 'The price service could not build this swap. Check that each address belongs to the selected network, or try again in a minute.';
    else m = m.replace(/[^\x20-\x7e]/g, '').slice(0, 200);
    throw Object.assign(new Error(m), { status: up.status >= 500 ? 502 : 400 });
  }
  return d;
}
function summarize(cfg, from, to, q, fp, extra = {}) {
  const inUsd = Number(q.amountInUsd) || null, outUsd = Number(q.amountOutUsd) || null;
  const cost = inUsd && outUsd ? Math.max(fp.totalBps / 100, (1 - outUsd / inUsd) * 100) : null;
  const warnings = [];
  if (inUsd != null && inUsd < 15) warnings.push('Small swap: fixed network costs are a large share. Around $25+ is much cheaper per dollar.');
  if (to.blockchain === 'zec' || from.blockchain === 'zec') warnings.push('ZEC is delivered and refunded to transparent (t1/t3) addresses only. Shield it in your wallet afterwards.');
  return { from: fmtAsset(from), to: fmtAsset(to), amountIn: q.amountInFormatted, amountInUsd: inUsd, amountOut: q.amountOutFormatted, amountOutUsd: outUsd,
    minAmountOut: q.minAmountOut ? (Number(q.minAmountOut) / 10 ** to.decimals).toString() : null,
    rate: Number(q.amountInFormatted) > 0 ? Number(q.amountOutFormatted) / Number(q.amountInFormatted) : null,
    fees: { siteBps: cfg.feeBps - fp.refBps * (fp.refOnchain ? 1 : 0), referrerBps: fp.refBps, oneclickBps: ONECLICK_BPS, totalBps: fp.totalBps },
    allInCostPct: cost == null ? null : Math.round(cost * 100) / 100, etaSeconds: q.timeEstimate ?? null, warnings, ...extra };
}
function assets(list, p) {
  const from = resolveAsset(list, p.from), to = resolveAsset(list, p.to);
  if (!from || !to) throw Object.assign(new Error('Unsupported asset. See GET /api/v1/tokens.'), { status: 400 });
  if (from.assetId === to.assetId) throw Object.assign(new Error('Pick two different assets'), { status: 400 });
  return { from, to };
}
export async function estimate(env, cfg, p) {
  const { from, to } = assets(await tokens(), p);
  const exactOut = p.mode === 'exact_out';
  const amount = toUnits(p.amount, exactOut ? to.decimals : from.decimals);
  const ref = await refInfo(env, cfg, p.ref).catch(() => null), fp = feePlan(cfg, env, ref);
  const key = [from.assetId, to.assetId, amount, exactOut, JSON.stringify(fp.appFees)].join('|');
  const c = MEM.est.get(key); if (c && now() - c.t < 15000) return c.v;
  const d = await oneclickQuote({ dry: true, swapType: exactOut ? 'EXACT_OUTPUT' : 'EXACT_INPUT', slippageTolerance: 100, originAsset: from.assetId, depositType: 'ORIGIN_CHAIN', destinationAsset: to.assetId, amount,
    refundTo: cfg.feeRecipient.toLowerCase(), refundType: 'INTENTS', recipient: cfg.feeRecipient.toLowerCase(), recipientType: 'INTENTS', deadline: new Date(now() + 600000).toISOString(), referral: cfg.referral, quoteWaitingTimeMs: 0, appFees: fp.appFees });
  const v = summarize(cfg, from, to, d.quote, fp, { estimate: true, referral: ref ? ref.code : null });
  MEM.est.set(key, { t: now(), v }); if (MEM.est.size > 500) MEM.est.clear();
  return v;
}
export async function createSwap(env, ctx, cfg, p, meta) {
  const { from, to } = assets(await tokens(), p);
  const recipient = String(p.recipient || '').trim(), refundTo = String(p.refundTo || '').trim();
  const e1 = checkAddress(to.blockchain, recipient, 'receive') || checkAddress(from.blockchain, refundTo, 'refund');
  if (e1) throw Object.assign(new Error(e1), { status: 400, code: 'bad_address' });
  if (await screen(env, [recipient, refundTo, meta.sender])) {
    ctx.waitUntil(logEvent(env, cfg, { ev: 'screen_block', path: meta.via, country: meta.country }).catch(() => {}));
    throw Object.assign(new Error(BLOCK_MSG), { status: 403, code: 'not_permitted' });
  }
  const exactOut = p.mode === 'exact_out';
  const amount = toUnits(p.amount, exactOut ? to.decimals : from.decimals);
  const slip = [50, 100, 200, 300].includes(Number(p.slippage)) ? Number(p.slippage) : 100;
  const ref = await refInfo(env, cfg, p.ref), fp = feePlan(cfg, env, ref);
  const confirm = p.confirm === true;
  if (confirm) {
    meta.ipHash = await sha((env.IP_SALT || 'salt') + meta.ip);
    const lk = meta.apiKey ? 'k:' + meta.apiKey : 'ip:' + meta.ipHash;
    if (!(await d1Limit(env, 'swap:' + lk, meta.apiKey ? 200 : 20, 3600))) throw Object.assign(new Error('Too many swaps created from here this hour. Try later or use an API key.'), { status: 429, code: 'rate_limited' });
    const px = exactOut ? to.price : from.price; const usdEst = px ? Number(p.amount) * Number(px) : 0;
    const hold = await amlCheck(env, ctx, cfg, { recipient, refundTo, ipHash: meta.ipHash, usd: usdEst });
    if (meta.capCheck) await meta.capCheck(usdEst, recipient, refundTo);
    if (hold) throw Object.assign(new Error('This swap needs a manual compliance review before it can proceed. Contact legal@zecroute.com with reference ' + hold + '.'), { status: 403, code: 'review_required', hold });
  }
  const d = await oneclickQuote({ dry: !confirm, swapType: exactOut ? 'EXACT_OUTPUT' : 'EXACT_INPUT', slippageTolerance: slip, originAsset: from.assetId, depositType: 'ORIGIN_CHAIN', destinationAsset: to.assetId, amount,
    refundTo, refundType: 'ORIGIN_CHAIN', recipient, recipientType: 'DESTINATION_CHAIN', deadline: new Date(now() + (confirm ? 120 : 10) * 60000).toISOString(), referral: cfg.referral, quoteWaitingTimeMs: 3000, appFees: fp.appFees });
  const q = d.quote;
  const out = summarize(cfg, from, to, q, fp, { dry: !confirm, referral: ref ? ref.code : null });
  if (!confirm) return out;
  if (!q.depositAddress) throw Object.assign(new Error('No deposit address returned, please try again'), { status: 502 });
  const id = rid(12);
  await env.DB.prepare('INSERT INTO swaps(id,ts,site,via,from_asset,to_asset,from_sym,to_sym,from_chain,to_chain,amount_in,amount_in_usd,amount_out,amount_out_usd,min_out,deposit_address,deposit_memo,deadline,recipient,refund_to,sender,ref,ref_bps,op_bps,ref_onchain,api_key,status,status_ts,correlation_id,ip_hash,country) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, now(), cfg.site, meta.via, from.assetId, to.assetId, from.symbol, to.symbol, from.blockchain, to.blockchain, q.amountInFormatted, Number(q.amountInUsd) || null, q.amountOutFormatted, Number(q.amountOutUsd) || null, out.minAmountOut, q.depositAddress, q.depositMemo || null, q.deadline || null, recipient, refundTo, meta.sender || null, ref ? ref.code : null, fp.refBps, fp.opBps, fp.refOnchain, meta.apiKey || null, 'PENDING_DEPOSIT', now(), d.correlationId || null, meta.ipHash || null, meta.country || null).run();
  return { id, ...out, depositAddress: q.depositAddress, depositMemo: q.depositMemo || null, deadline: q.deadline, status: 'PENDING_DEPOSIT',
    statusUrl: cfg.origin + '/api/v1/status/' + id, trackUrl: cfg.origin + '/?swap=' + id, receiptUrl: cfg.origin + '/s/' + id,
    instructions: 'Send exactly ' + q.amountInFormatted + ' ' + from.symbol + ' (' + from.blockchain + ' network) to depositAddress' + (q.depositMemo ? ' with depositMemo' : '') + ' before the deadline. Output goes to the recipient; if the swap cannot complete, funds are refunded to refundTo.' };
}
export async function swapStatus(env, cfg, sel) {
  const row = sel.id ? await env.DB.prepare('SELECT * FROM swaps WHERE id = ?').bind(sel.id).first()
    : sel.depositAddress ? await env.DB.prepare('SELECT * FROM swaps WHERE deposit_address = ? ORDER BY ts DESC LIMIT 1').bind(sel.depositAddress).first() : null;
  const depositAddress = row?.deposit_address || sel.depositAddress, memo = row?.deposit_memo || sel.depositMemo;
  if (!depositAddress || !addrOk(depositAddress)) throw Object.assign(new Error('Unknown swap'), { status: 404 });
  let st = row?.status, sd = {};
  if (!row || !FINAL.has(row.status)) {
    const qs = new URLSearchParams({ depositAddress }); if (memo) qs.set('depositMemo', memo);
    const up = await fetch(API + '/status?' + qs).catch(() => null); const d = up ? await up.json().catch(() => ({})) : {};
    if (!up || !up.ok) { if (!row) throw Object.assign(new Error(d.message || 'Status unavailable'), { status: up?.status === 404 ? 404 : 502 }); }
    else {
      st = d.status; sd = d.swapDetails || {};
      if (row && st !== row.status) {
        const h = a => (a || []).map(x => x.hash || x).filter(Boolean).join(',') || null;
        await env.DB.prepare('UPDATE swaps SET status=?, status_ts=?, origin_tx=COALESCE(?,origin_tx), dest_tx=COALESCE(?,dest_tx), amount_out=COALESCE(?,amount_out), amount_out_usd=COALESCE(?,amount_out_usd) WHERE id=?')
          .bind(st, now(), h(sd.originChainTxHashes), h(sd.destinationChainTxHashes), sd.amountOutFormatted || null, Number(sd.amountOutUsd) || null, row.id).run();
        if (st === 'SUCCESS') await caches.default.delete('https://cache.internal/recent-v1').catch(() => {});
      }
    }
  }
  const tx = (a, s) => a && a.length ? a.map(x => x.hash || x) : (s ? String(s).split(',') : []);
  return { id: row?.id || null, fromChain: row?.from_chain || null, toChain: row?.to_chain || null, status: st || 'UNKNOWN', final: FINAL.has(st), from: row?.from_sym || null, to: row?.to_sym || null, amountIn: row?.amount_in || null, amountOut: sd.amountOutFormatted || row?.amount_out || null,
    refundedAmount: sd.refundedAmountFormatted || null, originTx: tx(sd.originChainTxHashes, row?.origin_tx), destinationTx: tx(sd.destinationChainTxHashes, row?.dest_tx),
    depositAddress, deadline: row?.deadline || null, createdAt: row ? new Date(row.ts).toISOString() : null };
}
async function submitTx(env, b) {
  const row = b.id ? await env.DB.prepare('SELECT deposit_address, deposit_memo FROM swaps WHERE id=?').bind(String(b.id)).first() : null;
  const depositAddress = row?.deposit_address || b.depositAddress, memo = row?.deposit_memo || b.depositMemo;
  if (!addrOk(depositAddress) || !addrOk(b.txHash)) throw Object.assign(new Error('Enter a valid transaction hash'), { status: 400 });
  const up = await fetch(API + '/deposit/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ depositAddress, txHash: b.txHash, ...(memo ? { memo } : {}) }) });
  return { ok: up.ok };
}
async function recent(env) {
  const c = await caches.default.match('https://cache.internal/recent-v1'); if (c) return c.json();
  const { results } = await env.DB.prepare("SELECT from_sym, to_sym, amount_in_usd, status_ts, ts FROM swaps WHERE status='SUCCESS' ORDER BY status_ts DESC LIMIT 12").all();
  const tot = await env.DB.prepare("SELECT COUNT(*) n, COALESCE(SUM(amount_in_usd),0) v FROM swaps WHERE status='SUCCESS'").first();
  const bucket = v => v == null ? null : v < 25 ? '<$25' : v < 100 ? '$25–100' : v < 500 ? '$100–500' : v < 2500 ? '$500–2.5k' : '$2.5k+';
  const out = { completedSwaps: tot?.n || 0, completedVolumeUsd: Math.round(tot?.v || 0), recent: results.map(r => ({ pair: r.from_sym + '→' + r.to_sym, size: bucket(r.amount_in_usd), minutes: Math.max(1, Math.round((r.status_ts - r.ts) / 60000)), at: new Date(r.status_ts).toISOString() })), note: 'Real completed swaps only. Sizes are bucketed for privacy.' };
  await caches.default.put('https://cache.internal/recent-v1', new Response(JSON.stringify(out), { headers: { 'cache-control': 'max-age=60' } }));
  return out;
}
const EVS = new Set(['pv', 'est_shown', 'continue', 'swap_req', 'swap_err', 'ref_click', 'share', 'screen_block', 'copy_addr', 'ref_created']);
export async function logEvent(env, cfg, e) {
  if (!EVS.has(e.ev)) return;
  const ref = e.ref && /^([a-z0-9]{4,16}|0x[0-9a-f]{40})$/i.test(e.ref) ? String(e.ref).toLowerCase() : null;
  await env.DB.prepare('INSERT INTO events(ts,day,site,ev,path,ref,sid,country,lang,meta) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .bind(now(), day(), cfg.site, e.ev, String(e.path || '').slice(0, 120), ref, e.sid ? String(e.sid).slice(0, 24) : null, e.country || null, e.lang ? String(e.lang).slice(0, 5) : null, e.meta ? String(e.meta).slice(0, 200) : null).run();
}
async function apiKeyOf(env, req) {
  const k = req.headers.get('x-api-key') || (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!k || !/^zk_[a-z0-9]{24}$/.test(k)) return null;
  const h = await sha(k); const r = await env.DB.prepare('SELECT ref, disabled FROM apikeys WHERE key_hash=?').bind(h).first();
  return r && !r.disabled ? { id: h.slice(0, 16), ref: r.ref } : null;
}
function isAdmin(req, env) { const k = req.headers.get('x-admin-key') || ''; return !!env.ADMIN_KEY && safeEq(k, env.ADMIN_KEY); }
async function adminStats(env, days) {
  const since = day(now() - days * 86400000);
  const funnel = (await env.DB.prepare('SELECT day, site, ev, COUNT(*) n, COUNT(DISTINCT sid) sessions FROM events WHERE day >= ? GROUP BY day, site, ev ORDER BY day').bind(since).all()).results;
  const swaps = (await env.DB.prepare("SELECT date(ts/1000,'unixepoch') day, site, via, status, COUNT(*) n, ROUND(SUM(amount_in_usd),2) volume_usd, ROUND(SUM(amount_in_usd*op_bps/10000.0),4) operator_fee_usd FROM swaps WHERE ts >= ? GROUP BY 1,2,3,4 ORDER BY 1").bind(now() - days * 86400000).all()).results;
  const countries = (await env.DB.prepare("SELECT country, COUNT(DISTINCT sid) sessions FROM events WHERE ev='pv' AND day >= ? GROUP BY country ORDER BY sessions DESC LIMIT 15").bind(since).all()).results;
  const ofac = await env.DB.prepare("SELECT v FROM meta WHERE k='ofac_meta'").first();
  const blocks = await env.DB.prepare("SELECT COUNT(*) n FROM events WHERE ev='screen_block' AND day >= ?").bind(since).first();
  const holds = await env.DB.prepare("SELECT COUNT(*) n FROM holds WHERE status='open'").first();
  return { since, funnel, swaps, pvCountries: countries, screeningBlocks: blocks?.n || 0, openHolds: holds?.n || 0, ofac: ofac ? JSON.parse(ofac.v) : null, note: 'operator_fee_usd is an estimate from quoted USD values; count only status=SUCCESS as earned.' };
}
async function owed(env) {
  return (await env.DB.prepare("SELECT r.code, r.payout, r.payout_chain, r.onchain, r.disabled, COUNT(s.id) swaps, ROUND(COALESCE(SUM(s.amount_in_usd),0),2) volume_usd, ROUND(COALESCE(SUM(s.amount_in_usd*s.ref_bps/10000.0),0),4) earned_usd, (SELECT ROUND(COALESCE(SUM(amount_usd),0),4) FROM payouts p WHERE p.code=r.code) paid_usd FROM refs r LEFT JOIN swaps s ON s.ref=r.code AND s.status='SUCCESS' GROUP BY r.code ORDER BY earned_usd DESC").all()).results
    .map(x => ({ ...x, owed_usd: x.onchain ? 0 : Math.max(0, Math.round((x.earned_usd - x.paid_usd) * 10000) / 10000), mode: x.onchain ? 'on-chain (automatic via 1Click appFees)' : 'manual payout' }));
}
async function exportSwaps(env, url) {
  const w = [], b = [];
  const a = url.searchParams.get('address'); if (a) { w.push('(lower(recipient)=lower(?) OR lower(refund_to)=lower(?) OR lower(deposit_address)=lower(?) OR lower(sender)=lower(?))'); b.push(a, a, a, a); }
  const tx = url.searchParams.get('tx'); if (tx) { w.push('(origin_tx LIKE ? OR dest_tx LIKE ? OR correlation_id = ? OR id = ?)'); b.push('%' + tx + '%', '%' + tx + '%', tx, tx); }
  const f = url.searchParams.get('from'); if (f && !isNaN(Date.parse(f))) { w.push('ts >= ?'); b.push(Date.parse(f)); }
  const t = url.searchParams.get('to'); if (t && !isNaN(Date.parse(t))) { w.push('ts <= ?'); b.push(Date.parse(t) + 86399999); }
  const { results } = await env.DB.prepare('SELECT * FROM swaps' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY ts DESC LIMIT 5000').bind(...b).all();
  const rows = results.map(r => ({ ...r, ts: new Date(r.ts).toISOString(), status_ts: r.status_ts ? new Date(r.status_ts).toISOString() : null }));
  if (url.searchParams.get('format') === 'csv') {
    const cols = rows.length ? Object.keys(rows[0]) : ['id']; const esc = v => v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
    return new Response([cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="swaps-export.csv"', 'cache-control': 'no-store' } });
  }
  return json({ count: rows.length, rows });
}
// NEAR JSON-RPC: rpc.mainnet.near.org is deprecated (intermittent -429 "endpoint deprecated" replies).
// Try free public providers in order; move on for network errors, timeouts (8 s), non-2xx (incl. 429), non-JSON, or JSON-RPC/contract errors.
const NEAR_RPCS = ['https://free.rpc.fastnear.com', 'https://rpc.mainnet.fastnear.com', 'https://near.drpc.org'];
async function nearRpcQuery(params) {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'query', params });
  const errs = [];
  for (const url of NEAR_RPCS) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(8000) });
      const txt = await res.text();
      if (!res.ok) { errs.push(new URL(url).host + ': HTTP ' + res.status); continue; }
      let d; try { d = JSON.parse(txt); } catch { errs.push(new URL(url).host + ': non-JSON reply'); continue; }
      if (d.error || !d.result?.result) { errs.push(new URL(url).host + ': ' + JSON.stringify(d.error || d.result?.error || 'empty result').slice(0, 160)); continue; }
      return d;
    } catch (e) { errs.push(new URL(url).host + ': ' + String(e && e.name === 'TimeoutError' ? 'timeout' : e).slice(0, 120)); }
  }
  return { error: { message: 'all NEAR RPC providers failed: ' + errs.join(' | ') } };
}
async function earnings(accts) {
  const call = async (acct, method, args) => { const d = await nearRpcQuery({ request_type: 'call_function', finality: 'final', account_id: 'intents.near', method_name: method, args_base64: btoa(JSON.stringify(args)) }); if (d.error || !d.result?.result) return { error: JSON.stringify(d.error || d.result?.error).slice(0, 200) }; return JSON.parse(new TextDecoder().decode(new Uint8Array(d.result.result))); };
  const list = await tokens().catch(() => []);
  const out = {};
  for (const a of accts) {
    try {
      const toks = await call(a, 'mt_tokens_for_owner', { account_id: a.toLowerCase() }); if (toks.error) { out[a] = toks; continue; }
      const ids = toks.map(t => t.token_id || t).filter(x => typeof x === 'string');
      const bals = ids.length ? await call(a, 'mt_batch_balance_of', { account_id: a.toLowerCase(), token_ids: ids }) : [];
      out[a] = ids.map((id, i) => { const t = list.find(x => x.assetId === id || x.assetId === 'nep141:' + id.replace(/^nep141:/, '')); const raw = Array.isArray(bals) ? bals[i] : null; return t ? (Number(raw) / 10 ** t.decimals).toLocaleString('en-US', { maximumFractionDigits: 6 }) + ' ' + t.symbol + ' (' + t.blockchain + ')' : id + ': ' + raw; });
    } catch (e) { out[a] = { error: String(e).slice(0, 120) }; }
  }
  return out;
}

// ---------- AML: structuring / velocity rules -> auto-hold (refuse to issue a deposit address) + admin alert ----------
export const AML = { maxSwaps24h: 8, maxUsd24h: 10000, structLow: 9000, structHigh: 10000, structCount72h: 3, singleReviewUsd: 25000 };
export async function amlCheck(env, ctx, cfg, { recipient, refundTo, ipHash, usd }) {
  const allow = await env.DB.prepare('SELECT 1 FROM allowlist WHERE address IN (?,?) AND until > ? LIMIT 1').bind(recipient.toLowerCase(), refundTo.toLowerCase(), now()).first();
  if (allow) return null;
  const t24 = now() - 86400000, t72 = now() - 3 * 86400000;
  const w = '(lower(recipient)=?1 OR lower(refund_to)=?2 OR lower(recipient)=?2 OR lower(refund_to)=?1' + (ipHash ? ' OR ip_hash=?3' : '') + ')';
  const a = await env.DB.prepare('SELECT COUNT(*) n, COALESCE(SUM(amount_in_usd),0) v FROM swaps WHERE ts > ?4 AND ' + w).bind(recipient.toLowerCase(), refundTo.toLowerCase(), ipHash || '', t24).first();
  const s = await env.DB.prepare('SELECT COUNT(*) n FROM swaps WHERE ts > ?4 AND amount_in_usd >= ' + AML.structLow + ' AND amount_in_usd < ' + AML.structHigh + ' AND ' + w).bind(recipient.toLowerCase(), refundTo.toLowerCase(), ipHash || '', t72).first();
  let reason = null;
  if (usd >= AML.singleReviewUsd) reason = 'single swap >= $' + AML.singleReviewUsd;
  else if ((a?.n || 0) + 1 > AML.maxSwaps24h) reason = 'velocity: > ' + AML.maxSwaps24h + ' swaps in 24h for same address/IP';
  else if ((a?.v || 0) + usd >= AML.maxUsd24h) reason = 'volume: >= $' + AML.maxUsd24h + ' in 24h for same address/IP';
  else if (usd >= AML.structLow && usd < AML.structHigh && (s?.n || 0) + 1 >= AML.structCount72h) reason = 'structuring: repeated swaps just under $10k in 72h';
  if (!reason) return null;
  const id = 'H' + rid(8);
  await env.DB.prepare('INSERT INTO holds(id,ts,site,reason,recipient,refund_to,ip_hash,amount_usd,status) VALUES(?,?,?,?,?,?,?,?,?)').bind(id, now(), cfg.site, reason, recipient, refundTo, ipHash || null, usd, 'open').run();
  ctx.waitUntil(alert(env, '[' + cfg.site + '] AML hold ' + id + ': ' + reason + ' ($' + Math.round(usd) + ')').catch(() => {}));
  return id;
}
async function alert(env, msg) {
  await env.DB.prepare("INSERT INTO events(ts,day,site,ev,meta) VALUES(?,?,?,?,?)").bind(now(), day(), 'admin', 'alert', msg.slice(0, 200)).run();
  if (env.ALERT_TG_TOKEN && env.ALERT_TG_CHAT) await fetch('https://api.telegram.org/bot' + env.ALERT_TG_TOKEN + '/sendMessage', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: env.ALERT_TG_CHAT, text: msg }) });
}

// ---------- MCP (Streamable HTTP, stateless, JSON responses) ----------
export const MCP_TOOLS = [
  { name: 'get_tokens', description: 'List swappable assets (symbol, chain, assetId, decimals, USD price). Optional query filters by symbol or chain.', inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'e.g. "USDC" or "sol"' } } } },
  { name: 'get_quote', description: 'Indicative price for a swap. No addresses needed and nothing is created. Assets: "ZEC", "BTC", "USDC:eth", "sol:USDC" or a full assetId.', inputSchema: { type: 'object', required: ['from', 'to', 'amount'], properties: { from: { type: 'string' }, to: { type: 'string' }, amount: { type: 'string', description: 'Decimal amount of the input asset (output asset if mode=exact_out)' }, mode: { type: 'string', enum: ['exact_in', 'exact_out'] }, ref: { type: 'string', description: 'Referral code (optional)' } } } },
  { name: 'create_swap', description: 'Create a non-custodial swap and get a one-time deposit address. Nothing moves until funds are sent there. Output goes to recipient, refunds to refund_to. Addresses are sanctions-screened. ZEC addresses must be transparent (t1/t3). Ask the user to confirm amount and addresses first.', inputSchema: { type: 'object', required: ['from', 'to', 'amount', 'recipient', 'refund_to'], properties: { from: { type: 'string' }, to: { type: 'string' }, amount: { type: 'string' }, recipient: { type: 'string' }, refund_to: { type: 'string' }, slippage_bps: { type: 'integer', enum: [50, 100, 200, 300] }, mode: { type: 'string', enum: ['exact_in', 'exact_out'] }, ref: { type: 'string', description: 'Your referral code: earns the referral share of the site fee' } } } },
  { name: 'get_status', description: 'Status of a swap: PENDING_DEPOSIT, KNOWN_DEPOSIT_TX, PROCESSING, SUCCESS, INCOMPLETE_DEPOSIT, REFUNDED or FAILED.', inputSchema: { type: 'object', required: ['swap_id'], properties: { swap_id: { type: 'string' } } } }
];
async function mcp(req, env, ctx, cfg, meta, url) {
  if (req.method === 'GET') return new Response('MCP endpoint: POST JSON-RPC 2.0 (Streamable HTTP, stateless). See ' + cfg.origin + '/docs', { status: 405, headers: { allow: 'POST', ...CORS } });
  if (req.method === 'DELETE') return new Response(null, { status: 204, headers: CORS });
  const bodyText = (await req.text()).slice(0, 16384); let body = null; try { body = JSON.parse(bodyText); } catch (e) {}
  if (Array.isArray(body) && body.length > 10) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Batch too large' } }, 400);
  const ipH = await sha((env.IP_SALT || 'salt') + meta.ip);
  let ag = null; try { ag = await verifyAgent(req, env, ctx, cfg, url, bodyText, ipH); } catch (e) { return json({ jsonrpc: '2.0', id: body && body.id !== undefined ? body.id : null, error: { code: -32001, message: e.message } }, e.status || 401); }
  if (!body || typeof body !== 'object') return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  const one = async m => {
    if (m == null || m.id === undefined || m.id === null) return null;
    const ok = result => ({ jsonrpc: '2.0', id: m.id, result }), fail = (code, message) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
    try {
      if (m.method === 'initialize') return ok({ protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: cfg.site + '-swap', title: cfg.name + ' — non-custodial ZEC swaps', version: '1.0.0' }, instructions: 'Call get_quote first, show the user the price, then create_swap with the user\'s own receive and refund addresses. The user sends funds to the returned deposit address; poll get_status. ' + cfg.name + ' never holds funds. All-in routing fee ' + (cfg.feeBps + ONECLICK_BPS) / 100 + '%. Illegal use and sanctions evasion are prohibited. Docs: ' + cfg.origin + '/docs' });
      if (m.method === 'ping') return ok({});
      if (m.method === 'tools/list') return ok({ tools: MCP_TOOLS });
      if (m.method === 'resources/list') return ok({ resources: [] });
      if (m.method === 'prompts/list') return ok({ prompts: [] });
      if (m.method === 'tools/call') {
        const tk = toolKeys(m.params?.name); if (!tk) return fail(-32602, 'Unknown tool');
        let a; try { a = strictArgs(m.params?.arguments, tk); } catch (e) { await abuse(env, ctx, cfg, 'bad_input', 'ip:' + ipH); return ok({ content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true }); }
        let r;
        const blocked = cfg.blocked.has(meta.country);
        if (blocked && m.params?.name !== 'get_tokens') return ok({ content: [{ type: 'text', text: 'Error: not available in your region.' }], isError: true });
        if (m.params?.name === 'get_tokens') { const q = String(a.query || '').toLowerCase(); r = { items: (await tokens()).filter(t => !q || t.symbol.toLowerCase().includes(q) || t.blockchain === q).slice(0, 300).map(fmtAsset) }; }
        else if (m.params?.name === 'get_quote') r = await estimate(env, cfg, { ...a, ref: a.ref || meta.keyRef });
        else if (m.params?.name === 'create_swap') { const m2 = ag ? { ...meta, apiKey: 'ag:' + ag.id, capCheck: agentCapCheck(env, ag) } : meta; r = await idempotent(env, ag ? 'ag:' + ag.id : meta.apiKey ? 'k:' + meta.apiKey : 'ip:' + ipH, a.idempotency_key || '', await sha(JSON.stringify(a)), () => createSwap(env, ctx, cfg, { from: a.from, to: a.to, amount: a.amount, mode: a.mode, recipient: a.recipient, refundTo: a.refund_to, slippage: a.slippage_bps, ref: a.ref || meta.keyRef, confirm: true }, { ...m2, via: ag ? 'mcp-agent' : 'mcp' })); }
        else if (m.params?.name === 'get_status') r = await swapStatus(env, cfg, { id: String(a.swap_id || '') });
        else return fail(-32602, 'Unknown tool');
        return ok({ content: [{ type: 'text', text: JSON.stringify(r) }], structuredContent: r });
      }
      return fail(-32601, 'Method not found');
    } catch (e) { return ok({ content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true }); }
  };
  if (Array.isArray(body)) { const r = (await Promise.all(body.map(one))).filter(Boolean); return r.length ? json(r) : new Response(null, { status: 202, headers: CORS }); }
  const r = await one(body); return r ? json(r) : new Response(null, { status: 202, headers: CORS });
}

export function cookieRef(req) { const c = req.headers.get('cookie') || ''; const m = c.match(/(?:^|;\s*)zx_ref=([a-z0-9]{4,16}|0x[0-9a-f]{40})/i); return m ? m[1].toLowerCase() : null; }
export function withRefCookie(res, url) {
  const r = url.searchParams.get('ref'); if (!r || !/^([a-z0-9]{4,16}|0x[0-9a-fA-F]{40})$/.test(r)) return res;
  const h = new Headers(res.headers); h.append('set-cookie', 'zx_ref=' + r.toLowerCase() + '; Max-Age=2592000; Path=/; Secure; SameSite=Lax'); h.set('cache-control', 'private, no-store');
  return new Response(res.body, { status: res.status, headers: h });
}


// ---------- trading feed: one read-only D1 row written by the operator's trading system ----------
const EMPTY_FEED = { total_fees_usdt: 0, tranches_funded: 0, trades: [], open_positions: [], equity_curve: [], updated_at: null };
export async function tradingFeed(env) {
  let f = null;
  try { const r = await env.DB.prepare("SELECT v FROM meta WHERE k='trading_feed'").first(); if (r && r.v) f = JSON.parse(r.v); } catch (e) {}
  if (!f && env.TREASURY_FEED_URL) { try { const r = await fetch(env.TREASURY_FEED_URL, { headers: { accept: 'application/json' } }); if (r.ok) f = await r.json(); } catch (e) {} }
  if (!f || typeof f !== 'object') return { ...EMPTY_FEED };
  const arr = x => Array.isArray(x) ? x : [];
  return { total_fees_usdt: Number(f.total_fees_usdt) || 0, tranches_funded: Number(f.tranches_funded) || 0, trades: arr(f.trades).slice(-500), open_positions: arr(f.open_positions).slice(0, 50), equity_curve: arr(f.equity_curve).slice(-1000), updated_at: f.updated_at || null };
}
// ---------- transparency data (real only) ----------
async function transparency(env, cfg) {
  const c = await caches.default.match('https://cache.internal/transparency-v2'); if (c) return c.json();
  const a = await env.DB.prepare("SELECT COUNT(*) n, COALESCE(SUM(amount_in_usd),0) v, COALESCE(SUM(amount_in_usd*op_bps/10000.0),0) f FROM swaps WHERE status='SUCCESS'").first();
  const feed = await tradingFeed(env);
  const out = { swaps: a?.n || 0, volume: Math.round((a?.v || 0) * 100) / 100, fees: Math.round((a?.f || 0) * 100) / 100, onchain: await earnings(cfg.allFeeRecipients).catch(() => ({})), feed, feedUrl: '/api/v1/trading-feed', generatedAt: new Date().toISOString() };
  await caches.default.put('https://cache.internal/transparency-v2', new Response(JSON.stringify(out), { headers: { 'cache-control': 'max-age=60' } }));
  return out;
}

// ---------- router ----------
let SCHEMA_READY = null;
export function makeCore(cfg) {
  async function handle(req, env, ctx, url) {
    const p = url.pathname, m = req.method, cc = req.cf?.country || 'XX';
    if (m === 'OPTIONS' && (p.startsWith('/api/') || p === '/mcp')) return new Response(null, { status: 204, headers: { ...CORS, 'access-control-max-age': '86400' } });
    const blocked = cfg.blocked.has(cc), ip = ipOf(req);
    if (env.DB && !SCHEMA_READY && (p.startsWith('/api/') || p === '/mcp' || p === '/transparency' || p.startsWith('/s/') || p === '/status' || p.startsWith('/referral'))) { SCHEMA_READY = ensureSchema(env).catch(() => { SCHEMA_READY = null; }); } if (SCHEMA_READY) await SCHEMA_READY;
    if (p === '/ui.js') return new Response(UI_JS, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=300' } });
    if (p.startsWith('/tokens/')) { const tr = tokenIconResponse(p); if (tr) return tr; }
    if (p === '/ui.css') return new Response(UI_CSS, { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=300' } });
    if (p === '/openapi.json') return text(JSON.stringify(P.openapi(cfg), null, 1), 'application/json; charset=utf-8');
    if (p === '/llms.txt') return text(P.llms(cfg));
    if (p === '/.well-known/ai-plugin.json') return text(JSON.stringify(P.aiPlugin(cfg), null, 1), 'application/json');
    if (p === '/.well-known/mcp.json' || p === '/.well-known/mcp/server-card.json') return text(JSON.stringify(P.mcpCard(cfg, MCP_TOOLS), null, 1), 'application/json');
    if (p === '/.well-known/security.txt') return text(P.securityTxt(cfg));
    if (p === '/law-enforcement') return Response.redirect(cfg.origin + '/compliance#7-cooperation-with-lawful-requests', 301);
    if (p === '/legal') return html(LG.legalIndex(cfg));
    if (LG.legalDocExists(p)) return html(LG.legalDoc(cfg, p));
    const lp = P.legal(cfg, p); if (lp) return html(lp);
    if (p === '/docs' || p === '/developers') return html(P.docs(cfg));
    if (p === '/verify') return html(P.verifyPage(cfg));
    if (p === '/api/v1/trading-feed') { if (!cfg.primary) return Response.redirect('https://zecroute.com' + p, 301); return json(await tradingFeed(env), 200, { 'cache-control': 'public, max-age=60' }); }
    if (p === '/transparency' || p === '/api/v1/transparency') {
      if (!cfg.primary) return Response.redirect('https://zecroute.com' + p, 301);
      const d = await transparency(env, cfg);
      return p === '/transparency' ? html(P.transparencyPage(cfg, d), 200, { 'cache-control': 'public, max-age=60' }) : json(d, 200, { 'cache-control': 'public, max-age=60' });
    }
    if (p === '/og.png' && cfg.ogB64) { const bin = atob(cfg.ogB64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return new Response(u8, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } }); }
    if (p === '/og.svg') return new Response(P.ogSvg(cfg), { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
    if (p === '/status') {
      const t0 = Date.now(); let oneclick = false, assets = 0; try { const r = await fetch(API + '/tokens'); oneclick = r.ok; if (r.ok) assets = (await r.json()).length; } catch (e) {}
      let db = true, completed = 0, ofacAt = null, ofacCount = 0; try { completed = (await env.DB.prepare("SELECT COUNT(*) n FROM swaps WHERE status='SUCCESS'").first()).n; const m = await env.DB.prepare("SELECT v FROM meta WHERE k='ofac_meta'").first(); if (m) { const j = JSON.parse(m.v); ofacAt = j.at.slice(0, 16).replace('T', ' ') + ' UTC'; ofacCount = j.count; } } catch (e) { db = false; }
      return html(P.statusPage(cfg, { at: new Date().toISOString().slice(0, 19).replace('T', ' '), oneclick, oneclickMs: Date.now() - t0, assets, db, completed, ofacOk: ofacCount > 100, ofacAt, ofacCount }), 200, { 'cache-control': 'no-store' });
    }
    if (p === '/referral') return html(P.referralPage(cfg, sharePct(cfg, env)));
    if (p === '/referral/dashboard') return html(P.refDashPage(cfg), 200, { 'x-robots-tag': 'noindex' });
    { const mm = p.match(/^\/s\/([a-z0-9]{8,16})$/); if (mm) { const row = await env.DB.prepare('SELECT id, ts, status, status_ts, from_sym, to_sym, from_chain, to_chain, amount_in, amount_out, origin_tx, dest_tx FROM swaps WHERE id=?').bind(mm[1]).first(); return html(P.receiptPage(cfg, row), row ? 200 : 404, { 'x-robots-tag': 'noindex', 'cache-control': 'public, max-age=30' }); } }
    if (!p.startsWith('/api/') && p !== '/mcp') return null;

    if (p.startsWith('/api/admin/')) {
      if (!isAdmin(req, env)) { await tarpit(800); return err('unauthorized', 'Unauthorized', 401); }
      const a = p.slice(11);
      try {
        if (a === 'agents' && m === 'GET') return json((await env.DB.prepare('SELECT id, address, wallet_verified, caps, label, status, created, expires, last_seen, throttled_until FROM agents ORDER BY created DESC LIMIT 500').all()).results);
        if (a === 'agents' && m === 'POST') { const b = await req.json().catch(() => ({})); const st = { suspend: 'suspended', activate: 'active', revoke: 'revoked' }[b.action]; if (!st || !/^(ag_)?[a-z0-9]{16}$/.test(String(b.id || ''))) return err('bad_input', 'id and action (suspend|activate|revoke) required', 400); await env.DB.prepare('UPDATE agents SET status=?, throttled_until=0 WHERE id=?').bind(st, String(b.id).replace(/^ag_/, '')).run(); return json({ ok: true, status: st }); }
        if (a === 'stats') return json(await adminStats(env, Math.min(90, Number(url.searchParams.get('days')) || 14)));
        if (a === 'payouts' && m === 'GET') return json({ sharePct: sharePct(cfg, env), refs: await owed(env), payouts: (await env.DB.prepare('SELECT * FROM payouts ORDER BY ts DESC LIMIT 200').all()).results });
        if (a === 'payouts' && m === 'POST') { const b = await req.json(); if (!b.code || !(Number(b.amountUsd) > 0)) return err('bad', 'code and amountUsd required'); await env.DB.prepare('INSERT INTO payouts(code,amount_usd,ts,note) VALUES(?,?,?,?)').bind(String(b.code).toLowerCase(), Number(b.amountUsd), now(), String(b.note || '').slice(0, 200)).run(); return json({ ok: true }); }
        if (a === 'export') return exportSwaps(env, url);
        if (a === 'blocklist' && m === 'GET') return json((await env.DB.prepare('SELECT * FROM blocklist ORDER BY added DESC').all()).results);
        if (a === 'blocklist' && m === 'POST') { const b = await req.json(); if (!addrOk(b.address)) return err('bad', 'address required'); await env.DB.prepare('INSERT OR REPLACE INTO blocklist(address,note,added) VALUES(?,?,?)').bind(String(b.address).trim().toLowerCase(), String(b.note || '').slice(0, 200), now()).run(); MEM.screen = null; return json({ ok: true }); }
        if (a === 'blocklist' && m === 'DELETE') { await env.DB.prepare('DELETE FROM blocklist WHERE address=?').bind((url.searchParams.get('address') || '').trim().toLowerCase()).run(); MEM.screen = null; return json({ ok: true }); }
        if (a === 'ofac-refresh' && m === 'POST') return json(await refreshOfac(env));
        if (a === 'earnings') return json(await earnings(cfg.allFeeRecipients));
        if (a === 'ref-disable' && m === 'POST') { const b = await req.json(); await env.DB.prepare('UPDATE refs SET disabled=? WHERE code=?').bind(b.disabled === false ? 0 : 1, String(b.code || '').toLowerCase()).run(); return json({ ok: true }); }
        if (a === 'unban' && m === 'POST') { const b = await req.json(); if (env.SHIELD) await env.SHIELD.delete('ban:' + b.ip); MEM.block.delete(b.ip); return json({ ok: true }); }
        if (a === 'holds' && m === 'GET') return json((await env.DB.prepare('SELECT * FROM holds ORDER BY ts DESC LIMIT 200').all()).results);
        if (a === 'holds' && m === 'POST') { const b = await req.json(); const hd = await env.DB.prepare('SELECT * FROM holds WHERE id=?').bind(String(b.id || '')).first(); if (!hd) return err('not_found', 'no such hold', 404);
          if (b.action === 'release') { const until = now() + 7 * 86400000; await env.DB.batch([env.DB.prepare('INSERT OR REPLACE INTO allowlist(address,until,note) VALUES(?,?,?)').bind(hd.recipient.toLowerCase(), until, 'release ' + hd.id), env.DB.prepare('INSERT OR REPLACE INTO allowlist(address,until,note) VALUES(?,?,?)').bind(hd.refund_to.toLowerCase(), until, 'release ' + hd.id), env.DB.prepare("UPDATE holds SET status='released', note=? WHERE id=?").bind(String(b.note || '').slice(0, 200), hd.id)]); }
          else if (b.action === 'block') { await env.DB.batch([env.DB.prepare('INSERT OR REPLACE INTO blocklist(address,note,added) VALUES(?,?,?)').bind(hd.recipient.toLowerCase(), 'hold ' + hd.id, now()), env.DB.prepare('INSERT OR REPLACE INTO blocklist(address,note,added) VALUES(?,?,?)').bind(hd.refund_to.toLowerCase(), 'hold ' + hd.id, now()), env.DB.prepare("UPDATE holds SET status='blocked', note=? WHERE id=?").bind(String(b.note || '').slice(0, 200), hd.id)]); MEM.screen = null; }
          else return err('bad', 'action must be release or block'); return json({ ok: true }); }
        if (a === 'alerts') return json((await env.DB.prepare("SELECT ts, meta FROM events WHERE site='admin' AND ev='alert' ORDER BY ts DESC LIMIT 100").all()).results.map(x => ({ at: new Date(x.ts).toISOString(), msg: x.meta })));
        if (a === 'swap' && m === 'GET') return json(await env.DB.prepare('SELECT * FROM swaps WHERE id=?').bind(url.searchParams.get('id') || '').first());
      } catch (e) { return err('error', e.message, 500); }
      return err('not_found', 'Unknown admin route', 404);
    }
    if (p === '/api/earnings') return err('unauthorized', 'Unauthorized', 401);

    const key = await apiKeyOf(env, req).catch(() => null);
    const meta = { ip, country: cc, apiKey: key?.id || null, keyRef: key?.ref || null };
    if (!memLimit((key ? 'k:' + key.id : 'ip:' + ip) + ':api', key ? 900 : 120, 60000)) { strike(env, ctx, ip, 'rate'); return err('rate_limited', 'Rate limit exceeded. Slow down or get a free API key (POST /api/v1/keys).', 429, { 'retry-after': '60' }); }
    const geo = () => err('region_blocked', 'Not available in your region.', 451);
    try {
      if (p === '/api/v1/health' || p === '/api/health') return json({ ok: true, site: cfg.site });
      if (p === '/api/v1/geo' || p === '/api/geo') return json({ country: cc, swapAllowed: !blocked });
      if (p === '/api/v1/ev' && m === 'POST') { if (memLimit('ev:' + ip, 60, 60000)) { const b = await req.json().catch(() => ({})); ctx.waitUntil(logEvent(env, cfg, { ...b, country: cc }).catch(() => {})); } return new Response(null, { status: 204, headers: CORS }); }
      if (p === '/api/v1/recent') return json(await recent(env), 200, { 'cache-control': 'public, max-age=60' });
      if (p === '/api/v1/fees') return json({ siteBps: cfg.feeBps, oneclickBps: ONECLICK_BPS, totalBps: cfg.feeBps + ONECLICK_BPS, referralSharePctOfSiteFee: sharePct(cfg, env), feeRecipient: cfg.feeRecipient });
      if (p === '/api/v1/tokens' || p === '/api/tokens') { if (blocked && p === '/api/tokens') return geo(); const t = await tokens(); return json(p === '/api/v1/tokens' ? t.map(fmtAsset) : t, 200, { 'cache-control': 'public, max-age=120' }); }
      if (p === '/api/v1/ref' && m === 'POST') {
        if (blocked) return geo();
        if (!(await d1Limit(env, 'refc:' + (await sha((env.IP_SALT || '') + ip)), 5, 3600))) return err('rate_limited', 'Too many referral codes from here. Try later.', 429);
        const b = await req.json().catch(() => ({})); const payout = String(b.payout || '').trim(); const chain = String(b.chain || '').replace(/[^a-z0-9 _-]/gi, '').slice(0, 20);
        if (!addrOk(payout)) return err('bad_payout', 'Enter a valid payout address.');
        if (await screen(env, [payout])) return err('not_permitted', BLOCK_MSG, 403);
        const onchain = onchainRecipient(payout) ? 1 : 0;
        if (!onchain && chain === 'zec' && !tAddr(payout) && !/^u1[0-9a-z]{50,}$/.test(payout)) return err('bad_payout', 'Enter a valid ZEC address.');
        let code = String(b.code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (code && (code.length < 4 || code.length > 16)) return err('bad_code', 'Custom code must be 4–16 letters or digits.');
        if (!code) code = rid(6);
        const secret = 'rk_' + rid(20);
        try { await env.DB.prepare('INSERT INTO refs(code,key_hash,payout,payout_chain,onchain,label,created) VALUES(?,?,?,?,?,?,?)').bind(code, await sha(secret), payout, onchain ? 'near-intents' : (chain || 'other'), onchain, String(b.label || '').slice(0, 60), now()).run(); }
        catch (e) { return err('code_taken', 'That code is taken. Pick another.', 409); }
        ctx.waitUntil(logEvent(env, cfg, { ev: 'ref_created', ref: code, country: cc }).catch(() => {}));
        return json({ code, secret, onchain: !!onchain, link: cfg.origin + '/?ref=' + code, dashboard: cfg.origin + '/referral/dashboard', sharePct: sharePct(cfg, env),
          payoutMode: onchain ? 'Automatic: on every referred swap your share is a second appFee recipient and settles to ' + payout + ' inside NEAR Intents (withdraw any time at near-intents.org).' : 'Manual: earnings accrue in our ledger; the operator pays them to ' + payout + ' once they reach $10.' });
      }
      { const mm = p.match(/^\/api\/v1\/ref\/([a-z0-9]{4,16})$/); if (mm && m === 'GET') {
        const code = mm[1]; const r = await env.DB.prepare('SELECT * FROM refs WHERE code=?').bind(code).first();
        const sec = req.headers.get('x-ref-secret') || '';
        if (!r || !safeEq(await sha(sec), r.key_hash)) { await tarpit(600); return err('unauthorized', 'Wrong code or secret key', 401); }
        const clicks = await env.DB.prepare("SELECT COUNT(*) n, COUNT(DISTINCT sid) u FROM events WHERE ref=? AND ev='ref_click'").bind(code).first();
        const sw = (await env.DB.prepare("SELECT status, COUNT(*) n, ROUND(COALESCE(SUM(amount_in_usd),0),2) usd, ROUND(COALESCE(SUM(amount_in_usd*ref_bps/10000.0),0),4) earned FROM swaps WHERE ref=? GROUP BY status").bind(code).all()).results;
        const paid = await env.DB.prepare('SELECT ROUND(COALESCE(SUM(amount_usd),0),4) v FROM payouts WHERE code=?').bind(code).first();
        const last = (await env.DB.prepare('SELECT from_sym, to_sym, amount_in_usd, status, ts FROM swaps WHERE ref=? ORDER BY ts DESC LIMIT 20').bind(code).all()).results.map(x => ({ pair: x.from_sym + '→' + x.to_sym, usd: x.amount_in_usd, status: x.status, at: new Date(x.ts).toISOString() }));
        const succ = sw.find(x => x.status === 'SUCCESS') || { n: 0, usd: 0, earned: 0 };
        const started = sw.reduce((a, x) => a + x.n, 0);
        return json({ code, payout: r.payout, onchain: !!r.onchain, disabled: !!r.disabled, sharePct: sharePct(cfg, env), link: cfg.origin + '/?ref=' + code, clicks: clicks?.n || 0, uniqueVisitors: clicks?.u || 0, swapsStarted: started, swapsCompleted: succ.n, volumeUsd: succ.usd, earnedUsd: succ.earned, paidUsd: r.onchain ? null : (paid?.v || 0), owedUsd: r.onchain ? 0 : Math.max(0, Math.round((succ.earned - (paid?.v || 0)) * 10000) / 10000), recent: last });
      } }
      if (p === '/api/v1/keys' && m === 'POST') {
        if (!(await d1Limit(env, 'key:' + (await sha((env.IP_SALT || '') + ip)), 3, 86400))) return err('rate_limited', 'Too many keys from here today.', 429);
        const b = await req.json().catch(() => ({})); const k = 'zk_' + rid(24);
        const ref = b.ref ? (await refInfo(env, cfg, b.ref))?.code || null : null;
        await env.DB.prepare('INSERT INTO apikeys(key_hash,prefix,name,ref,created) VALUES(?,?,?,?,?)').bind(await sha(k), k.slice(0, 7), String(b.name || '').slice(0, 60), ref, now()).run();
        return json({ apiKey: k, ref, limits: { requestsPerMinute: 900, swapsPerHour: 200 }, note: 'Send as X-API-Key header. Shown once. Free. Without a key: 120 requests/min and 20 swaps/hour per IP.' });
      }
      if (blocked) return geo();
      if (p === '/api/v1/market') return json(await market(url.searchParams.get('range') || '7d'), 200, { 'cache-control': 'public, max-age=60' });
      if (p === '/api/v1/compare') {
        if (!memLimit('cmp:' + ip, 12, 60000)) return err('rate_limited', 'Too many comparisons. Wait a minute.', 429, { 'retry-after': '60' });
        const sp = url.searchParams; const list = await tokens();
        return json(await compare(list, q => estimate(env, cfg, { ...q, ref: sp.get('ref') || meta.keyRef || cookieRef(req) }), { side: sp.get('side'), usd: sp.get('usd'), asset: sp.get('asset') }), 200, { 'cache-control': 'no-store' });
      }
      if (p === '/api/v1/quote') { const q0 = m === 'POST' ? await req.json().catch(() => ({})) : Object.fromEntries([...url.searchParams].filter(([k]) => REST_QUOTE_KEYS.includes(k))); const q = strictArgs(q0, REST_QUOTE_KEYS); return json(await estimate(env, cfg, { ...q, ref: q.ref || meta.keyRef || cookieRef(req) })); }
      if (p === '/api/v1/swap' && m === 'POST') {
        const bodyText = (await req.text()).slice(0, 8192); let raw; try { raw = JSON.parse(bodyText || '{}'); } catch (e) { return err('bad_input', 'Body must be JSON', 400); }
        const ipH = await sha((env.IP_SALT || 'salt') + ip);
        let b; try { b = strictArgs(raw, REST_SWAP_KEYS); } catch (e) { await abuse(env, ctx, cfg, 'bad_input', 'ip:' + ipH); throw e; }
        const ag = await verifyAgent(req, env, ctx, cfg, url, bodyText, ipH);
        const via = ag ? 'agent' : b.via === 'ui' ? 'ui' : 'api';
        const m2 = ag ? { ...meta, apiKey: 'ag:' + ag.id, capCheck: agentCapCheck(env, ag) } : meta;
        const idk = req.headers.get('idempotency-key') || b.idempotency_key || '';
        return json(await idempotent(env, ag ? 'ag:' + ag.id : meta.apiKey ? 'k:' + meta.apiKey : 'ip:' + ipH, idk, await sha(bodyText), () => createSwap(env, ctx, cfg, { from: b.from, to: b.to, amount: b.amount, mode: b.mode, recipient: b.recipient, refundTo: b.refundTo || b.refund_to, slippage: b.slippage ?? b.slippage_bps, ref: b.ref || meta.keyRef || cookieRef(req), confirm: b.confirm !== false }, { ...m2, via, sender: b.sender })));
      }
      { const mm = p.match(/^\/api\/v1\/status\/([a-z0-9]{8,16})$/); if (mm) return json(await swapStatus(env, cfg, { id: mm[1] })); }
      if (p === '/api/v1/verify') { const a = url.searchParams.get('depositAddress') || ''; if (!addrOk(a)) return err('bad', 'Enter a swap ID or deposit address'); return json(await swapStatus(env, cfg, { depositAddress: a })); }
      if (p === '/api/v1/submit' && m === 'POST') return json(await submitTx(env, await req.json().catch(() => ({}))));
      if (p.startsWith('/api/v1/agents/')) return await agentRoutes(req, env, ctx, cfg, url, p, await sha((env.IP_SALT || 'salt') + ip));
      if (p === '/mcp') return mcp(req, env, ctx, cfg, meta, url);
      if (cfg.legacy && p === '/api/quote' && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        const r = await createSwap(env, ctx, cfg, { ...b, ref: b.ref || cookieRef(req), confirm: b.confirm === true }, { ...meta, via: 'legacy' });
        return json({ dry: !!r.dry, from: { assetId: r.from.assetId, symbol: r.from.symbol, blockchain: r.from.chain, decimals: r.from.decimals }, to: { assetId: r.to.assetId, symbol: r.to.symbol, blockchain: r.to.chain, decimals: r.to.decimals }, quote: { amountInFormatted: r.amountIn, amountInUsd: r.amountInUsd, amountOutFormatted: r.amountOut, amountOutUsd: r.amountOutUsd, minAmountOutFormatted: r.minAmountOut, timeEstimate: r.etaSeconds, depositAddress: r.depositAddress, depositMemo: r.depositMemo, deadline: r.deadline }, feeBps: r.fees.totalBps, ref: r.referral || '' });
      }
      if (cfg.legacy && p === '/api/status') { const s = await swapStatus(env, cfg, { depositAddress: url.searchParams.get('depositAddress') || '', depositMemo: url.searchParams.get('depositMemo') }); return json({ status: s.status, amountOutFormatted: s.amountOut, refundedAmountFormatted: s.refundedAmount }); }
      if (cfg.legacy && p === '/api/submit' && m === 'POST') return json(await submitTx(env, await req.json().catch(() => ({}))));
    } catch (e) { const st = Number(e.status) || 502; return err(e.code || (st === 429 ? 'rate_limited' : 'error'), e.message || 'Temporary error, try again', st >= 500 ? (st === 503 ? 503 : 502) : st); }
    return null;
  }
  return { handle, cfg };
}

// ---------- cron: status reconcile (every 10 min), OFAC daily, retention ----------
export async function scheduled(env, cfg) {
  await ensureSchema(env);
  const meta = await env.DB.prepare("SELECT v FROM meta WHERE k='ofac_meta'").first();
  if (!meta || (now() - Date.parse(JSON.parse(meta.v).at)) > 20 * 3600000) await refreshOfac(env).catch(e => console.log('ofac refresh failed', e.message));
  const { results } = await env.DB.prepare("SELECT id FROM swaps WHERE status NOT IN ('SUCCESS','REFUNDED','FAILED') AND ts > ? ORDER BY ts DESC LIMIT 25").bind(now() - 48 * 3600000).all();
  for (const r of results) await swapStatus(env, cfg, { id: r.id }).catch(() => {});
  const d = new Date();
  if (d.getUTCHours() === 3 && d.getUTCMinutes() < 10) {
    await env.DB.batch([env.DB.prepare('DELETE FROM swaps WHERE ts < ?').bind(now() - 365 * 86400000), env.DB.prepare('DELETE FROM events WHERE ts < ?').bind(now() - 365 * 86400000), env.DB.prepare('DELETE FROM holds WHERE ts < ?').bind(now() - 365 * 86400000), env.DB.prepare('DELETE FROM ratelimit')]);
  }
  {
    await env.DB.batch([env.DB.prepare('DELETE FROM nonces WHERE exp < ?').bind(now()), env.DB.prepare('DELETE FROM idem WHERE exp < ?').bind(now()), env.DB.prepare('DELETE FROM agent_chal WHERE exp < ?').bind(now())]);
  }
}

// ---------- ZecPocket in-wallet swap path (raw 1Click shape) with the same screening, AML, limits and logging ----------
export async function walletQuote(env, ctx, cfg, req, b) {
  const cc = req.cf?.country || 'XX';
  if (cfg.blocked.has(cc)) return json({ error: 'region_blocked', message: 'Swaps are not available in your region (' + cc + ').' }, 451);
  const isStr = (s, max = 300) => typeof s === 'string' && s.length > 0 && s.length <= max;
  if (!isStr(b.originAsset) || !isStr(b.destinationAsset) || !/^\d{1,40}$/.test(b.amount || '') || !isStr(b.recipient) || !isStr(b.refundTo)) return json({ error: 'bad_request', message: 'Missing or invalid swap fields.' }, 400);
  const list = await tokens(); const from = list.find(t => t.assetId === b.originAsset), to = list.find(t => t.assetId === b.destinationAsset);
  if (!from || !to) return json({ error: 'bad_request', message: 'Unsupported asset.' }, 400);
  const e1 = checkAddress(to.blockchain, b.recipient, 'receive') || checkAddress(from.blockchain, b.refundTo, 'refund');
  if (e1) return json({ error: 'bad_address', message: e1 }, 400);
  try { if (await screen(env, [b.recipient, b.refundTo, b.sender])) { ctx.waitUntil(logEvent(env, cfg, { ev: 'screen_block', path: 'wallet', country: cc }).catch(() => {})); return json({ error: 'not_permitted', message: BLOCK_MSG }, 403); } }
  catch (e) { return json({ error: 'unavailable', message: e.message }, 503); }
  const dry = b.dry !== false;
  const ref = await refInfo(env, cfg, b.ref || cookieRef(req)).catch(() => null), fp = feePlan(cfg, env, ref);
  let ipHash = null;
  if (!dry) {
    ipHash = await sha((env.IP_SALT || 'salt') + (req.headers.get('cf-connecting-ip') || ''));
    if (!(await d1Limit(env, 'swap:ip:' + ipHash, 20, 3600))) return json({ error: 'rate_limited', message: 'Too many swaps created from here this hour.' }, 429);
    const usd = from.price ? Number(b.amount) / 10 ** from.decimals * Number(from.price) : 0;
    const hold = await amlCheck(env, ctx, cfg, { recipient: b.recipient, refundTo: b.refundTo, ipHash, usd });
    if (hold) return json({ error: 'review_required', message: 'This swap needs a manual compliance review. Contact legal@zecroute.com with reference ' + hold + '.' }, 403);
  }
  const slip = Math.min(Math.max(parseInt(b.slippageTolerance) || 100, 10), 500);
  const body = { dry, swapType: 'EXACT_INPUT', slippageTolerance: slip, originAsset: from.assetId, depositType: 'ORIGIN_CHAIN', destinationAsset: to.assetId, amount: b.amount, refundTo: b.refundTo, refundType: 'ORIGIN_CHAIN', recipient: b.recipient, recipientType: 'DESTINATION_CHAIN', deadline: new Date(now() + 3600000).toISOString(), referral: cfg.referral, quoteWaitingTimeMs: 3000, appFees: fp.appFees };
  const up = await fetch(API + '/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const d = await up.json().catch(() => ({}));
  const q = d.quote;
  if (!dry && up.ok && q?.depositAddress) {
    await env.DB.prepare('INSERT INTO swaps(id,ts,site,via,from_asset,to_asset,from_sym,to_sym,from_chain,to_chain,amount_in,amount_in_usd,amount_out,amount_out_usd,min_out,deposit_address,deposit_memo,deadline,recipient,refund_to,sender,ref,ref_bps,op_bps,ref_onchain,status,status_ts,correlation_id,ip_hash,country) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(rid(12), now(), cfg.site, 'wallet', from.assetId, to.assetId, from.symbol, to.symbol, from.blockchain, to.blockchain, q.amountInFormatted, Number(q.amountInUsd) || null, q.amountOutFormatted, Number(q.amountOutUsd) || null, q.minAmountOut ? (Number(q.minAmountOut) / 10 ** to.decimals).toString() : null, q.depositAddress, q.depositMemo || null, q.deadline || null, b.recipient, b.refundTo, b.sender || null, ref ? ref.code : null, fp.refBps, fp.opBps, fp.refOnchain, 'PENDING_DEPOSIT', now(), d.correlationId || null, ipHash, cc).run();
  }
  return json(d, up.status);
}

// ---------- Agent security + non-custodial agent wallets ----------
// Agents keep their own keys. We store: wallet address (public), Ed25519 request-signing PUBLIC key, sha256 of a session token, caps.
const b64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), c => c.charCodeAt(0));
const hexb = h => Uint8Array.from(String(h).replace(/^0x/, '').match(/../g) || [], x => parseInt(x, 16));
const AGENT_MAX = { maxUsdPerSwap: 5000, maxUsdPerDay: 20000 }, AGENT_UNVERIFIED = { maxUsdPerSwap: 1000, maxUsdPerDay: 2000 };
const SAFE = /^[\x20-\x7e]*$/;
// strict allowlisted input: unknown keys rejected, printable ASCII only, bounded length, typed. Input text is data, never instructions.
const FIELDS = { from: [/^[A-Za-z0-9:._-]{1,120}$/], to: [/^[A-Za-z0-9:._-]{1,120}$/], amount: [/^\d{1,20}(\.\d{1,24})?$/], mode: [/^(exact_in|exact_out)$/], recipient: [/^[A-Za-z0-9:._-]{2,128}$/], refund_to: [/^[A-Za-z0-9:._-]{2,128}$/], refundTo: [/^[A-Za-z0-9:._-]{2,128}$/], slippage_bps: [/^(50|100|200|300)$/], slippage: [/^(50|100|200|300)$/], ref: [/^[A-Za-z0-9_-]{2,42}$/], query: [/^[A-Za-z0-9 ._:-]{0,40}$/], swap_id: [/^[a-z0-9]{8,16}$/], idempotency_key: [/^[A-Za-z0-9_-]{8,64}$/], sender: [/^[A-Za-z0-9:._-]{20,128}$/], via: [/^(ui|api)$/], confirm: ['bool'] };
const TOOL_KEYS = { get_tokens: ['query'], get_quote: ['from', 'to', 'amount', 'mode', 'ref'], create_swap: ['from', 'to', 'amount', 'mode', 'recipient', 'refund_to', 'slippage_bps', 'ref', 'idempotency_key'], get_status: ['swap_id'] };
export function strictArgs(a, keys) {
  if (a == null) a = {};
  if (typeof a !== 'object' || Array.isArray(a)) throw Object.assign(new Error('Arguments must be an object'), { status: 400, code: 'bad_input' });
  const out = {};
  for (const [k, v] of Object.entries(a)) {
    if (!keys.includes(k) || !FIELDS[k]) throw Object.assign(new Error('Unknown parameter: ' + String(k).replace(/[^A-Za-z0-9_]/g, '').slice(0, 30)), { status: 400, code: 'bad_input' });
    if (v === undefined || v === null || v === '') continue;
    const rule = FIELDS[k][0];
    if (rule === 'bool') { if (typeof v !== 'boolean') throw Object.assign(new Error('Invalid ' + k), { status: 400, code: 'bad_input' }); out[k] = v; continue; }
    const s = typeof v === 'number' && Number.isFinite(v) ? String(v) : v;
    if (typeof s !== 'string' || !SAFE.test(s) || !rule.test(s.trim())) throw Object.assign(new Error('Invalid ' + k), { status: 400, code: 'bad_input' });
    out[k] = s.trim();
  }
  return out;
}
export const toolKeys = n => TOOL_KEYS[n];
const REST_SWAP_KEYS = ['from', 'to', 'amount', 'mode', 'recipient', 'refundTo', 'refund_to', 'slippage', 'slippage_bps', 'ref', 'sender', 'via', 'confirm', 'idempotency_key'];
const REST_QUOTE_KEYS = ['from', 'to', 'amount', 'mode', 'ref'];
export { REST_SWAP_KEYS, REST_QUOTE_KEYS };

// abuse strikes: D1 counter per subject; >= 10 bad events in 10 min -> throttle (agent) / 1h IP ban (KV) + admin alert
export async function abuse(env, ctx, cfg, kind, subj) {
  try {
    const ok = await d1Limit(env, 'strike:' + subj, 10, 600);
    ctx.waitUntil(logEvent(env, cfg, { ev: 'abuse', path: kind }).catch(() => {}));
    if (!ok) {
      if (subj.startsWith('ag:')) await env.DB.prepare("UPDATE agents SET status='throttled', throttled_until=? WHERE id=?").bind(now() + 3600000, subj.slice(3)).run();
      else if (subj.startsWith('ip:') && env.SHIELD) await env.SHIELD.put('ban:' + subj.slice(3), '1', { expirationTtl: 3600 });
      ctx.waitUntil(alert(env, 'Auto-throttle: ' + kind + ' from ' + subj.slice(0, 20)).catch(() => {}));
    }
  } catch (e) {}
}
async function evmRecover(message, sigHex) {
  const sig = hexb(sigHex); if (sig.length !== 65) return null;
  const m = enc.encode(message), pre = enc.encode('\x19Ethereum Signed Message:\n' + m.length), buf = new Uint8Array(pre.length + m.length); buf.set(pre); buf.set(m, pre.length);
  const h = keccak_256(buf); let v = sig[64]; if (v >= 27) v -= 27; if (v > 1) return null;
  const pub = secp256k1.Signature.fromBytes(sig.slice(0, 64), 'compact').addRecoveryBit(v).recoverPublicKey(h).toBytes(false);
  return '0x' + hex(keccak_256(pub.slice(1)).slice(-20));
}
async function edVerify(pubB64, sigB64, data) {
  try { const k = await crypto.subtle.importKey('raw', b64u(pubB64), { name: 'Ed25519' }, false, ['verify']); return await crypto.subtle.verify('Ed25519', k, b64u(sigB64), enc.encode(data)); } catch (e) { return false; }
}

// Signed agent request: headers x-agent-id, x-agent-token, x-agent-ts (ms), x-agent-nonce, x-agent-sig = Ed25519 over
// "ZXR1\n" + METHOD + "\n" + path+query + "\n" + ts + "\n" + nonce + "\n" + sha256hex(body)
export async function verifyAgent(req, env, ctx, cfg, url, bodyText, ipHash) {
  const id = req.headers.get('x-agent-id'); if (!id) return null;
  const bad = async (kind, msg, status = 401) => { await abuse(env, ctx, cfg, kind, 'ip:' + ipHash); if (/^ag_[a-z0-9]{16}$/.test(id)) await abuse(env, ctx, cfg, kind, 'ag:' + id.slice(3)); throw Object.assign(new Error(msg), { status, code: 'agent_auth' }); };
  const tok = req.headers.get('x-agent-token') || '', ts = Number(req.headers.get('x-agent-ts')), nonce = req.headers.get('x-agent-nonce') || '', sig = req.headers.get('x-agent-sig') || '';
  if (!/^ag_[a-z0-9]{16}$/.test(id) || !/^zas_[a-z0-9]{32}$/.test(tok) || !/^[A-Za-z0-9_-]{16,64}$/.test(nonce) || !/^[A-Za-z0-9_-]{80,100}$/.test(sig)) return bad('bad_auth_format', 'Invalid agent credentials');
  if (!Number.isFinite(ts) || Math.abs(now() - ts) > 300000) return bad('stale_ts', 'Request timestamp outside the 5-minute window');
  const ag = await env.DB.prepare('SELECT * FROM agents WHERE id=?').bind(id.slice(3)).first();
  if (!ag || !safeEq(await sha(tok), ag.token_hash)) return bad('bad_token', 'Invalid agent credentials');
  if (ag.status === 'revoked' || ag.status === 'suspended') throw Object.assign(new Error('Agent is ' + ag.status), { status: 403, code: 'agent_disabled' });
  if (ag.status === 'throttled' && ag.throttled_until > now()) throw Object.assign(new Error('Agent temporarily throttled after repeated errors'), { status: 429, code: 'throttled' });
  if (ag.expires < now()) throw Object.assign(new Error('Agent session expired, register again'), { status: 401, code: 'agent_expired' });
  const canon = 'ZXR1\n' + req.method + '\n' + url.pathname + url.search + '\n' + ts + '\n' + nonce + '\n' + (await sha(bodyText || ''));
  if (!(await edVerify(ag.pubkey, sig, canon))) return bad('bad_sig', 'Invalid agent signature');
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO nonces(k, exp) VALUES(?, ?)').bind(ag.id + ':' + nonce, now() + 900000).run();
  if (!ins.meta?.changes) return bad('replay', 'Replayed request (nonce already used)', 409);
  if (!(await d1Limit(env, 'agent:' + ag.id, 600, 3600))) throw Object.assign(new Error('Agent rate limit: 600 signed requests per hour'), { status: 429, code: 'rate_limited' });
  ctx.waitUntil(env.DB.prepare('UPDATE agents SET last_seen=? WHERE id=?').bind(now(), ag.id).run().catch(() => {}));
  return { ...ag, caps: JSON.parse(ag.caps || '{}') };
}
export function agentCapCheck(env, ag) {
  return async (usd, recipient, refundTo) => {
    const c = ag.caps;
    if (c.maxUsdPerSwap && usd > c.maxUsdPerSwap) throw Object.assign(new Error('Above this agent\'s per-swap cap ($' + c.maxUsdPerSwap + ')'), { status: 403, code: 'cap_exceeded' });
    const d = await env.DB.prepare("SELECT COALESCE(SUM(amount_in_usd),0) v FROM swaps WHERE api_key=? AND ts>?").bind('ag:' + ag.id, now() - 86400000).first();
    if (c.maxUsdPerDay && (d?.v || 0) + usd > c.maxUsdPerDay) throw Object.assign(new Error('Above this agent\'s 24h cap ($' + c.maxUsdPerDay + ')'), { status: 403, code: 'cap_exceeded' });
    const al = (c.allowedRecipients || []).map(x => x.toLowerCase());
    if (al.length && !al.includes(recipient.toLowerCase())) throw Object.assign(new Error('Recipient is not on this agent\'s allowlist'), { status: 403, code: 'cap_exceeded' });
    if (c.refundToWallet && ag.address && refundTo.toLowerCase() !== ag.address.toLowerCase() && /^0x/i.test(refundTo)) throw Object.assign(new Error('Refund address must be the agent\'s registered wallet'), { status: 403, code: 'cap_exceeded' });
  };
}
// Idempotency-Key: same key + same body -> stored response (no second deposit address); same key + different body -> 409.
export async function idempotent(env, scope, key, bodyHash, fn) {
  if (!key) return fn();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(key)) throw Object.assign(new Error('Invalid Idempotency-Key'), { status: 400, code: 'bad_input' });
  const k = scope + ':' + key;
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO idem(k, body_hash, resp, exp) VALUES(?, ?, NULL, ?)').bind(k, bodyHash, now() + 86400000).run();
  if (!ins.meta?.changes) {
    const r = await env.DB.prepare('SELECT body_hash, resp FROM idem WHERE k=?').bind(k).first();
    if (!r || r.body_hash !== bodyHash) throw Object.assign(new Error('Idempotency-Key reused with a different request'), { status: 409, code: 'idempotency_conflict' });
    if (!r.resp) throw Object.assign(new Error('A request with this Idempotency-Key is still in progress'), { status: 409, code: 'idempotency_in_progress' });
    return { ...JSON.parse(r.resp), idempotentReplay: true };
  }
  try { const out = await fn(); await env.DB.prepare('UPDATE idem SET resp=? WHERE k=?').bind(JSON.stringify(out), k).run(); return out; }
  catch (e) { await env.DB.prepare('DELETE FROM idem WHERE k=?').bind(k).run().catch(() => {}); throw e; }
}

function boundCaps(c, verified) {
  const M = verified ? AGENT_MAX : AGENT_UNVERIFIED; c = c && typeof c === 'object' ? c : {};
  const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : max; };
  const al = Array.isArray(c.allowedRecipients) ? c.allowedRecipients.filter(x => typeof x === 'string' && FIELDS.recipient[0].test(x)).slice(0, 20) : [];
  return { maxUsdPerSwap: num(c.maxUsdPerSwap, M.maxUsdPerSwap), maxUsdPerDay: num(c.maxUsdPerDay, M.maxUsdPerDay), allowedRecipients: al, refundToWallet: c.refundToWallet === true };
}
export async function agentRoutes(req, env, ctx, cfg, url, p, ipHash) {
  if (!p.startsWith('/api/v1/agents/')) return null;
  const m = req.method, bodyText = m === 'POST' ? (await req.text()).slice(0, 8192) : '';
  let b = {}; if (bodyText) { try { b = JSON.parse(bodyText); } catch (e) { return err('bad_input', 'Body must be JSON', 400); } }
  if (typeof b !== 'object' || b === null || Array.isArray(b)) return err('bad_input', 'Body must be a JSON object', 400);
  if (p === '/api/v1/agents/challenge' && m === 'POST') {
    if (!(await d1Limit(env, 'agchal:' + ipHash, 10, 3600))) return err('rate_limited', 'Too many registrations from here this hour', 429);
    const address = String(b.address || '').trim(), key = String(b.signingKey || '');
    if (!FIELDS.recipient[0].test(address)) return err('bad_input', 'address must be your agent wallet\'s public address', 400);
    if (!/^[A-Za-z0-9_-]{43}$/.test(key) || b64u(key).length !== 32) return err('bad_input', 'signingKey must be a base64url Ed25519 public key (32 bytes)', 400);
    if (await screen(env, [address])) { await abuse(env, ctx, cfg, 'screen_block', 'ip:' + ipHash); return err('not_permitted', BLOCK_MSG, 403); }
    const id = rid(16), exp = now() + 600000;
    const message = cfg.name + ' agent registration\nWallet: ' + address + '\nSigning key: ' + key + '\nChallenge: ' + id + '\nExpires: ' + new Date(exp).toISOString() + '\nThis signature does not move funds or give ' + cfg.name + ' access to your keys.';
    await env.DB.prepare('INSERT INTO agent_chal(id, address, pubkey, message, exp) VALUES(?,?,?,?,?)').bind(id, address, key, message, exp).run();
    return json({ challengeId: id, message, expiresAt: new Date(exp).toISOString(), next: 'POST /api/v1/agents/register with keySignature (Ed25519 over message, base64url) and optional walletSignature (EIP-191 personal_sign by the 0x wallet) to raise caps.' });
  }
  if (p === '/api/v1/agents/register' && m === 'POST') {
    const id = String(b.challengeId || '');
    if (!/^[a-z0-9]{16}$/.test(id)) return err('bad_input', 'challengeId required', 400);
    const ch = await env.DB.prepare('SELECT * FROM agent_chal WHERE id=?').bind(id).first();
    if (!ch || ch.exp < now()) return err('bad_input', 'Challenge expired or unknown, request a new one', 400);
    if (!(await edVerify(ch.pubkey, String(b.keySignature || ''), ch.message))) { await abuse(env, ctx, cfg, 'bad_sig', 'ip:' + ipHash); return err('agent_auth', 'keySignature does not verify', 401); }
    let verified = false;
    if (b.walletSignature && /^0x[a-fA-F0-9]{40}$/.test(ch.address)) {
      let rec = null; try { rec = await evmRecover(ch.message, String(b.walletSignature)); } catch (e) {}
      if (!rec || rec.toLowerCase() !== ch.address.toLowerCase()) { await abuse(env, ctx, cfg, 'bad_sig', 'ip:' + ipHash); return err('agent_auth', 'walletSignature does not match the wallet address', 401); }
      verified = true;
    }
    await env.DB.prepare('DELETE FROM agent_chal WHERE id=?').bind(id).run();
    const aid = rid(16), tok = 'zas_' + rid(32), caps = boundCaps(b.caps, verified), exp = now() + 30 * 86400000;
    const label = String(b.label || '').replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 40);
    await env.DB.prepare('INSERT INTO agents(id, address, wallet_verified, pubkey, token_hash, caps, label, status, created, expires, last_seen, throttled_until) VALUES(?,?,?,?,?,?,?,?,?,?,?,0)').bind(aid, ch.address, verified ? 1 : 0, ch.pubkey, await sha(tok), JSON.stringify(caps), label, 'active', now(), exp, now()).run();
    ctx.waitUntil(logEvent(env, cfg, { ev: 'agent_registered', path: verified ? 'verified' : 'unverified' }).catch(() => {}));
    return json({ agentId: 'ag_' + aid, sessionToken: tok, expiresAt: new Date(exp).toISOString(), address: ch.address, walletVerified: verified, caps, custody: 'none — your private keys never leave your agent; we store only the public address, the signing public key and a hash of this token', signing: 'Headers x-agent-id, x-agent-token, x-agent-ts (ms), x-agent-nonce (16-64 url-safe chars, single use), x-agent-sig = base64url Ed25519 over "ZXR1\\n" + METHOD + "\\n" + path?query + "\\n" + ts + "\\n" + nonce + "\\n" + sha256hex(body)', note: 'sessionToken is shown once. Lost it? Register again.' });
  }
  const ag = await verifyAgent(req, env, ctx, cfg, url, bodyText, ipHash);
  if (!ag) return err('agent_auth', 'Signed agent headers required', 401);
  if (p === '/api/v1/agents/me' && m === 'GET') {
    const u = await env.DB.prepare("SELECT COUNT(*) n, COALESCE(SUM(amount_in_usd),0) v FROM swaps WHERE api_key=? AND ts>?").bind('ag:' + ag.id, now() - 86400000).first();
    return json({ agentId: 'ag_' + ag.id, address: ag.address, walletVerified: !!ag.wallet_verified, caps: ag.caps, status: ag.status, usage24h: { swaps: u?.n || 0, usd: Math.round((u?.v || 0) * 100) / 100 }, expiresAt: new Date(ag.expires).toISOString() });
  }
  if (p === '/api/v1/agents/caps' && m === 'POST') { const caps = boundCaps(b.caps, !!ag.wallet_verified); await env.DB.prepare('UPDATE agents SET caps=? WHERE id=?').bind(JSON.stringify(caps), ag.id).run(); return json({ caps }); }
  if (p === '/api/v1/agents/revoke' && m === 'POST') { await env.DB.prepare("UPDATE agents SET status='revoked' WHERE id=?").bind(ag.id).run(); return json({ revoked: true }); }
  return err('not_found', 'Unknown agent endpoint', 404);
}

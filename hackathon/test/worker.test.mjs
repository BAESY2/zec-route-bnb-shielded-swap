// The demo must be open to every judge, must not trade real money, and must leave the site alone when off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { fileURLToPath } from 'node:url';

const { outputFiles: [{ text: script }] } = await build({ entryPoints: [fileURLToPath(new URL('../worker.js', import.meta.url))], bundle: true, write: false, format: 'esm', loader: { '.css': 'text' }, logLevel: 'error' });
const make = bindings => new Miniflare(convertV4MiniflareOptions({ modules: true, script, compatibilityDate: '2026-09-01', d1Databases: ['DB'], kvNamespaces: ['SHIELD'], bindings }));
const demo = make({ PRIVATE_ROUTE: 'on', VAULT_ADDRESS: '0x' + '1'.repeat(40), BSC_RPC: 'http://127.0.0.1:9', ZEC_LWD: 'http://127.0.0.1:9', MAKER_BSC_KEY: '1'.repeat(64), MAKER_ZEC_KEY: '2'.repeat(64) }), off = make({ PRIVATE_ROUTE: 'off' });
test.after(() => Promise.all([demo.dispose(), off.dispose()]));
const get = (m, path, country, init = {}) => m.dispatchFetch('https://zecroute-hackathon.example.workers.dev' + path, { redirect: 'manual', cf: { country }, headers: { 'user-agent': 'Mozilla/5.0' }, ...init });

for (const cc of ['KR', 'RU', 'US']) test('open from ' + cc, async () => {
  for (const path of ['/private', '/private/verify', '/', '/how-it-works', '/api/private/config', '/ui.css']) assert.equal((await get(demo, path, cc)).status, 200, path);
});
test('no real-money actions', async () => {
  for (const [path, method] of [['/api/v1/swap', 'POST'], ['/api/quote', 'POST'], ['/mcp', 'POST'], ['/api/v1/agents/register', 'POST'], ['/api/v1/submit', 'POST']]) assert.equal((await get(demo, path, 'US', { method, body: '{}' })).status, 403, path);
  assert.equal((await get(demo, '/api/admin/stats', 'US')).status, 404);
});
test('existing pages carry a demo notice and no production analytics', async () => {
  const t = await (await get(demo, '/', 'US')).text(); assert.match(t, /Hackathon testnet demo/); assert.doesNotMatch(t, /cloudflareinsights\.com\/beacon/);
});
test('every demo route asks not to be indexed', async () => {
  for (const path of ['/', '/terms', '/private', '/private/verify', '/api/private/config', '/private.css', '/robots.txt', '/sitemap.xml']) {
    const r = await get(demo, path, 'US'); assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow', path);
  }
  for (const path of ['/', '/terms', '/private', '/private/verify']) {
    const t = await (await get(demo, path, 'US')).text();
    assert.match(t, /<meta name="robots" content="noindex, nofollow">/, path);
    assert.doesNotMatch(t, /rel="canonical"/, path);
    assert.doesNotMatch(t, /index,follow/, path);
  }
  assert.match(await (await get(demo, '/private', 'US')).text(), /Refunded automatically if the swap doesn't finish/);
  assert.match(await (await get(demo, '/robots.txt', 'US')).text(), /Disallow: \//);
  assert.doesNotMatch(await (await get(demo, '/sitemap.xml', 'US')).text(), /zecroute\.com/);
  const cfg = await (await get(demo, '/api/private/config', 'US')).json();
  assert.equal(cfg.chainId, 97); assert.deepEqual(cfg.amounts, ['0.0001', '0.0002', '0.0005']);
});
test('with the flag off the new route does not exist', async () => {
  assert.equal((await get(off, '/private', 'US')).status, 404); assert.equal((await get(off, '/api/private/config', 'US')).status, 404);
  const t = await (await get(off, '/', 'US')).text(); assert.doesNotMatch(t, /Hackathon|\/private/);
});
test('an unconfigured deployment says what is missing', async () => {
  const m = make({ PRIVATE_ROUTE: 'on', VAULT_ADDRESS: '0x' + '0'.repeat(40), BSC_RPC: 'http://x', ZEC_LWD: 'http://x' }), r = await get(m, '/api/private/config', 'US');
  assert.equal(r.status, 503); assert.match((await r.json()).error, /VAULT_ADDRESS/); await m.dispose();
});
test('control: the same request from Korea is still refused by the unchanged production bundle', async () => {
  const { outputFiles: [{ text }] } = await build({ entryPoints: [fileURLToPath(new URL('../../live/worker.js', import.meta.url))], bundle: true, write: false, format: 'esm', logLevel: 'error' });
  const m = new Miniflare(convertV4MiniflareOptions({ modules: true, script: text, compatibilityDate: '2026-09-01', d1Databases: ['DB'], kvNamespaces: ['SHIELD'] }));
  const ask = country => m.dispatchFetch('https://zecroute.com/', { redirect: 'manual', cf: { country }, headers: { 'user-agent': 'Mozilla/5.0' } });
  assert.equal((await ask('KR')).status, 451);
  const home = await ask('US'); assert.equal(home.status, 200);
  const page = await home.text(); assert.match(page, /index,follow/); assert.match(page, /rel="canonical" href="https:\/\/zecroute\.com\/"/);
  assert.notEqual(home.headers.get('x-robots-tag'), 'noindex, nofollow');
  await m.dispose();
});

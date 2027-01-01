// Measures the CPU time a local Worker spends on each request. It sits in front of `wrangler dev`, lets
// one request through at a time, and records a V8 profile of the Worker around it.
// Time spent waiting on the network, D1 or KV is not counted, as on Cloudflare.
import http from 'node:http';
import { sleep } from './localnet.mjs';

async function inspector(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json(), ws = new WebSocket(list[0].webSocketDebuggerUrl, { headers: { origin: 'https://devtools.devprod.cloudflare.dev' } }), waiting = new Map(); let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('No inspector on port ' + port)); });
  ws.onmessage = m => { const r = JSON.parse(m.data), w = waiting.get(r.id); if (!w) return; waiting.delete(r.id); r.error ? w[1](new Error(r.error.message)) : w[0](r.result); };
  return { call: (method, params = {}) => new Promise((...w) => { waiting.set(++n, w); ws.send(JSON.stringify({ id: n, method, params })); }), close: () => ws.close() };
}

/** CPU ms in a profile, and how much of it was outside the Worker's own functions. */
export function cpuOf({ nodes, samples = [], timeDeltas = [] }) {
  const name = new Map(nodes.map(n => [n.id, n.callFrame.functionName])), by = {};
  // A delta is the time since the previous sample, so it belongs to the sample before it.
  for (let i = 0; i < samples.length - 1; i++) { const k = name.get(samples[i]); by[k] = (by[k] || 0) + timeDeltas[i + 1] / 1000; }
  const idle = (by['(idle)'] || 0) + (by['(root)'] || 0), program = by['(program)'] || 0, all = Object.values(by).reduce((a, b) => a + b, 0);
  const all_ = Object.entries(by).filter(([k]) => !['(idle)', '(root)', '(program)', '(garbage collector)'].includes(k)).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k || '(anonymous)'} ${v.toFixed(1)}`);
  const top = Object.entries(by).filter(([k]) => !['(idle)', '(root)', '(program)', '(garbage collector)'].includes(k)).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k, v]) => `${k || '(anonymous)'} ${v.toFixed(1)}`);
  return { js: all - idle - program, program, idle, gc: by['(garbage collector)'] || 0, top, all: all_ };
}

export async function cpuProxy({ target, inspector: ip, port }) {
  const dev = await inspector(ip), log = []; let queue = Promise.resolve(), last = {};
  await dev.call('Profiler.enable'); await dev.call('Profiler.setSamplingInterval', { interval: 100 });
  const one = async (req, res) => {
    const t0 = performance.now(), body = []; for await (const c of req) body.push(c);
    await dev.call('Profiler.start');
    const r = await fetch(target + req.url, { method: req.method, headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['host', 'connection', 'content-length'].includes(k))), body: body.length ? Buffer.concat(body) : undefined, redirect: 'manual' });
    const out = Buffer.from(await r.arrayBuffer());
    const wall = performance.now() - t0, { profile } = await dev.call('Profiler.stop'), path = req.url.replace(/[0-9a-f]{32}/, ':id');
    let state = ''; if (path.includes('/orders')) try { const o = JSON.parse(out); state = `${last[o.id] || 'new'} > ${o.status}`; last[o.id] = o.status; } catch {}
    log.push({ wall, path: req.method + ' ' + path, state, status: r.status, ...cpuOf(profile) });
    const h = Object.fromEntries(r.headers); for (const k of ['content-encoding', 'content-length', 'transfer-encoding', 'connection']) delete h[k];
    res.writeHead(r.status, h); res.end(out);
  };
  const server = http.createServer((q, s) => { queue = queue.then(() => one(q, s)).catch(e => { console.log('proxy', e.message); s.destroy(); }); });
  await new Promise(ok => server.listen(port, '127.0.0.1', ok));
  return { url: 'http://localhost:' + port, log, stop() { server.close(); server.closeAllConnections(); dev.close(); } };
}

// Functions in which the Worker waits on the network or on D1. Cloudflare does not count that wait as CPU time.
const WAITING = new Set(['fetch', 'fetcher', '_send', '_sendOrThrow', '_wrappedFetch', 'api', 'rpc', 'timeout', 'run', 'call', 'text', 'json', 'toJson', 'first', 'all', 'batch', 'get', 'set', 'D1PreparedStatement', 'mapD1Result', 'toArrayOfObjects', 'aobject2', 'serializeUrlencoded', 'parseUrlencoded', 'enterSpan', 'setAttributes', 'withSpan', 'addD1MetaToSpan', 'set tracing']);
const compute = x => (x.all || []).reduce((n, f) => { const i = f.lastIndexOf(' '); return WAITING.has(f.slice(0, i)) ? n : n + Number(f.slice(i + 1)); }, 0);

export function report(log) {
  const g = {}; for (const x of log) if (!/\.(js|wasm|css|svg|png|ico|txt|woff2?)$/.test(x.path)) (g[x.path + (x.state ? ' (' + x.state + ')' : '')] ||= []).push(x);
  if (process.env.CPU_DETAIL) for (const x of log) if (x.js > 5) console.log(x.path, x.state, x.js.toFixed(1), 'wall', x.wall.toFixed(0), '|', x.all.join(', '));
  return ['| Request | Times | Median CPU ms | Highest CPU ms | Highest wall ms |', '|---|---|---|---|---|', ...Object.entries(g).map(([k, v]) => { const c = v.map(compute).sort((a, b) => a - b); return `| ${k} | ${v.length} | ${c[c.length >> 1].toFixed(1)} | ${c.at(-1).toFixed(1)} | ${Math.max(...v.map(x => x.wall)).toFixed(0)} |`; })].join('\n');
}

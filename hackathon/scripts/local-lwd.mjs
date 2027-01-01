// Local stand-in for lightwalletd: answers the five gRPC-Web calls this app uses from a zebrad node.
import http from 'node:http';
import { decode, encode } from '../lib/zcash.js';
import { hex, unhex, concat, utf8, reversed } from '../lib/bytes.js';

export const rpc = (url) => async (method, ...params) => {
  const r = await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  if (r.error) throw new Error(r.error.message);
  return r.result;
};
export function serve({ zebra, port }) {
  const z = rpc(zebra), text = v => new TextDecoder().decode(v[0]);
  const raw = t => encode({ 1: unhex(t.hex), 2: Math.max(t.height ?? 0, 0) });
  const methods = {
    async GetLightdInfo() { const i = await z('getblockchaininfo'); return [encode({ 4: utf8('test'), 6: utf8(i.consensus.nextblock), 7: i.blocks })]; },
    async GetAddressUtxos(m) { const u = await z('getaddressutxos', { addresses: [text(m[1])] }); return [encode({ 1: u.map(x => encode({ 1: reversed(unhex(x.txid)), 2: x.outputIndex, 3: unhex(x.script), 4: x.satoshis, 5: x.height, 6: utf8(x.address) })) })]; },
    async GetTransaction(m) { return [raw(await z('getrawtransaction', hex(reversed(m[3][0])), 1))]; },
    async GetTaddressTransactions(m) { const r = decode(m[2][0]), h = f => Number(decode(r[f][0])[1][0]); const ids = await z('getaddresstxids', { addresses: [text(m[1])], start: h(1), end: h(2) }); return Promise.all(ids.map(async id => raw(await z('getrawtransaction', id, 1)))); },
    async SendTransaction(m) { try { await z('sendrawtransaction', hex(m[1][0])); return [encode({})]; } catch (e) { return [encode({ 1: 1, 2: utf8(e.message) })]; } }
  };
  const frame = (flag, b) => { const h = new Uint8Array(5); h[0] = flag; new DataView(h.buffer).setUint32(1, b.length); return concat(h, b); };
  return new Promise(ok => {
    const s = http.createServer(async (q, a) => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
      if (q.method === 'OPTIONS') return a.writeHead(204, cors).end();
      const parts = []; for await (const c of q) parts.push(c);
      let out = [], status = '0', msg = '';
      try { out = await methods[q.url.split('/').pop()](decode(new Uint8Array(Buffer.concat(parts)).slice(5))); } catch (e) { status = '5'; msg = encodeURIComponent(e.message); }
      a.writeHead(200, { ...cors, connection: 'close', 'content-type': 'application/grpc-web+proto' });
      a.end(concat(...out.map(b => frame(0, b)), frame(128, utf8('grpc-status:' + status + '\r\ngrpc-message:' + msg + '\r\n'))));
    }).listen(port, '127.0.0.1', () => ok(s));
  });
}
if (process.argv[1]?.endsWith('local-lwd.mjs')) { await serve({ zebra: process.env.ZEBRA_RPC || 'http://127.0.0.1:18232', port: +(process.env.PORT || 19067) }); console.log('lightwalletd stand-in ready'); }

export const $ = (s, r = document) => r.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const short = (s, a = 8, b = 6) => s && s.length > a + b + 1 ? s.slice(0, a) + '…' + s.slice(-b) : s || '';
export const units = (v, d) => { const s = BigInt(v).toString().padStart(d + 1, '0'); return (s.slice(0, -d) + '.' + s.slice(-d)).replace(/\.?0+$/, ''); };
export const NET = 'test';

let worker, seq = 0; const waiting = new Map();
export function prove(fn, ...args) {
  if (!worker) {
    worker = new Worker('/private/prover-worker.js', { type: 'module' });
    worker.onmessage = ({ data }) => { const p = waiting.get(data.id); waiting.delete(data.id); data.error ? p.reject(new Error(data.error)) : p.resolve(data.value); };
    worker.onerror = () => { for (const p of waiting.values()) p.reject(new Error('The proof engine could not start in this browser')); waiting.clear(); worker = null; };
  }
  return new Promise((resolve, reject) => { waiting.set(++seq, { resolve, reject }); worker.postMessage({ id: seq, fn, args }); });
}
export async function api(path, body) {
  const r = await fetch('/api/private/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'The server did not answer');
  return j;
}
export function save(name, data) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const link = (base, txid, label) => !txid ? '' : base ? `<a href="${esc(base + txid)}" target="_blank" rel="noopener">${esc(label)}</a>` : `<span title="${esc(txid)}">${esc(short(txid))}</span>`;

const PAIRS = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
export const hex = b => { let s = ''; for (let i = 0; i < b.length; i++) s += PAIRS[b[i]]; return s; };
export function unhex(s) {
  const h = String(s).replace(/^0x/, '');
  if (h.length % 2 || !/^[0-9a-fA-F]*$/.test(h)) throw new Error('Invalid hex');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}
export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export const utf8 = s => new TextEncoder().encode(s);
export const reversed = b => Uint8Array.from(b).reverse();
export const u32le = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
export const u64le = n => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return b; };
export const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export const random = n => crypto.getRandomValues(new Uint8Array(n));

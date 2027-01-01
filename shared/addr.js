// Client-side address checks with real checksums (no network). Used by the swap card before any deposit address is created.
// The server re-checks format and OFAC screening; this only catches typos and wrong address types early.
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export function sha256(msg) {
  const l = msg.length, nb = ((l + 9 + 63) >> 6) << 6, p = new Uint8Array(nb); p.set(msg); p[l] = 0x80;
  const bits = l * 8; const dv = new DataView(p.buffer); dv.setUint32(nb - 4, bits >>> 0); dv.setUint32(nb - 8, Math.floor(bits / 2 ** 32));
  const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]), W = new Uint32Array(64);
  const r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < nb; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const a = W[i - 15], b = W[i - 2]; W[i] = (W[i - 16] + (r(a, 7) ^ r(a, 18) ^ (a >>> 3)) + W[i - 7] + (r(b, 17) ^ r(b, 19) ^ (b >>> 10))) >>> 0; }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) { const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0; }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  const out = new Uint8Array(32), ov = new DataView(out.buffer); H.forEach((x, i) => ov.setUint32(i * 4, x)); return out;
}
const M64 = (1n << 64n) - 1n;
const RC = ['1','8082','800000000000808a','8000000080008000','808b','80000001','8000000080008081','8000000000008009','8a','88','80008009','8000000a','8000808b','800000000000008b','8000000000008089','8000000000008003','8000000000008002','8000000000000080','800a','800000008000000a','8000000080008081','8000000000008080','80000001','8000000080008008'].map(x => BigInt('0x' + x));
const RO = [0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14];
const rot = (v, n) => n ? ((v << BigInt(n)) | (v >> BigInt(64 - n))) & M64 : v;
export function keccak256(bytes) {
  const rate = 136, st = new Array(25).fill(0n);
  const p = new Uint8Array(Math.floor(bytes.length / rate + 1) * rate); p.set(bytes); p[bytes.length] ^= 1; p[p.length - 1] ^= 0x80;
  for (let o = 0; o < p.length; o += rate) {
    for (let i = 0; i < rate / 8; i++) { let v = 0n; for (let b = 7; b >= 0; b--) v = (v << 8n) | BigInt(p[o + i * 8 + b]); st[i] ^= v; }
    for (let rd = 0; rd < 24; rd++) {
      const C = [0, 1, 2, 3, 4].map(x => st[x] ^ st[x + 5] ^ st[x + 10] ^ st[x + 15] ^ st[x + 20]);
      for (let x = 0; x < 5; x++) { const D = C[(x + 4) % 5] ^ rot(C[(x + 1) % 5], 1); for (let y = 0; y < 25; y += 5) st[x + y] ^= D; }
      const B = new Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rot(st[x + 5 * y], RO[x + 5 * y]);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 25; y += 5) st[x + y] = B[x + y] ^ ((~B[(x + 1) % 5 + y] & M64) & B[(x + 2) % 5 + y]);
      st[0] ^= RC[rd];
    }
  }
  const out = new Uint8Array(32); for (let i = 0; i < 4; i++) { let v = st[i]; for (let b = 0; b < 8; b++) { out[i * 8 + b] = Number(v & 255n); v >>= 8n; } } return out;
}
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const A58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58decode(s) {
  let n = 0n; for (const c of s) { const i = A58.indexOf(c); if (i < 0) return null; n = n * 58n + BigInt(i); }
  const bytes = []; while (n > 0n) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
  for (const c of s) { if (c === '1') bytes.unshift(0); else break; }
  return new Uint8Array(bytes);
}
function b58check(s) { const b = b58decode(s); if (!b || b.length < 5) return null; const body = b.slice(0, -4), cs = sha256(sha256(body)).slice(0, 4); return cs.every((x, i) => x === b[b.length - 4 + i]) ? body : false; }
const CH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function polymod(v) { const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]; let c = 1; for (const x of v) { const b = c >>> 25; c = ((c & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((b >>> i) & 1) c ^= G[i]; } return c >>> 0; }
export function bech32(s) {
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return null;
  const l = s.toLowerCase(), pos = l.lastIndexOf('1'); if (pos < 1 || pos + 7 > l.length) return null;
  const hrp = l.slice(0, pos), data = []; for (const c of l.slice(pos + 1)) { const v = CH.indexOf(c); if (v < 0) return null; data.push(v); }
  const pm = polymod([...[...hrp].map(c => c.charCodeAt(0) >> 5), 0, ...[...hrp].map(c => c.charCodeAt(0) & 31), ...data]);
  return { hrp, data: data.slice(0, -6), enc: pm === 1 ? 'bech32' : pm === 0x2bc830a3 ? 'bech32m' : null };
}
export function eip55(a) {
  const low = a.slice(2).toLowerCase(), h = hex(keccak256(new TextEncoder().encode(low)));
  return '0x' + [...low].map((c, i) => parseInt(h[i], 16) >= 8 ? c.toUpperCase() : c).join('');
}
const EVM = new Set(['eth', 'base', 'arb', 'bsc', 'pol', 'op', 'avax', 'gnosis', 'bera', 'monad', 'plasma', 'xlayer', 'sonic', 'linea', 'scroll', 'zksync', 'blast', 'mantle', 'abstract', 'adi']);
// Returns { ok, kind, msg, tone } where tone is 'ok' | 'warn' | 'bad'. role = 'receive' | 'refund'.
export function addrInfo(chain, a, role) {
  a = (a || '').trim();
  if (!a) return { ok: false, msg: '', tone: '' };
  if (/\s/.test(a)) return { ok: false, tone: 'bad', msg: 'Remove spaces or line breaks from the address.' };
  if (chain === 'zec') {
    if (/^t[13]/.test(a)) { const b = b58check(a); if (b === null) return { ok: false, tone: 'bad', msg: 'Not a valid Zcash address (bad characters or length).' }; if (b === false) return { ok: false, tone: 'bad', msg: 'Checksum failed: this t-address has a typo. Copy it again from your wallet.' }; if (b.length !== 22 || b[0] !== 0x1c || (b[1] !== 0xb8 && b[1] !== 0xbd)) return { ok: false, tone: 'bad', msg: 'Not a mainnet Zcash transparent address.' }; return { ok: true, tone: 'ok', kind: b[1] === 0xb8 ? 'Transparent (P2PKH)' : 'Transparent (P2SH)', msg: 'Valid Zcash transparent address, checksum OK.' }; }
    if (/^tex1/i.test(a)) { const r = bech32(a); return { ok: false, tone: 'bad', kind: 'TEX (ZIP 320)', msg: (r && r.enc === 'bech32m' ? 'Valid TEX address, but ' : '') + 'NEAR Intents cannot pay tex1… addresses. Use your wallet\'s transparent t1… address.' }; }
    if (/^u1/i.test(a)) { const r = bech32(a); return { ok: false, tone: 'bad', kind: 'Unified', msg: (r && r.enc === 'bech32m' ? 'Valid unified address, but ' : '') + 'swaps can only pay a transparent t1… address. In Zashi: Receive → Transparent. In Zingo/Ywallet: Receive → Transparent tab. Shield the ZEC after it arrives.' }; }
    if (/^zs1/i.test(a)) { const r = bech32(a); return { ok: false, tone: 'bad', kind: 'Sapling (shielded)', msg: (r && r.enc === 'bech32' ? 'Valid shielded address, but ' : '') + 'swaps can only pay a transparent t1… address. Use your wallet\'s transparent address, then shield.' }; }
    if (/^zc/i.test(a)) return { ok: false, tone: 'bad', msg: 'Sprout addresses are retired. Use a transparent t1… address.' };
    return { ok: false, tone: 'bad', msg: 'A Zcash receive address starts with t1 (or t3).' };
  }
  if (EVM.has(chain)) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return { ok: false, tone: 'bad', msg: 'Enter a 0x… address (42 characters).' };
    if (/^0x0{40}$/.test(a)) return { ok: false, tone: 'bad', msg: 'That is the zero address. Funds sent there are lost.' };
    const mixed = /[a-f]/.test(a.slice(2)) && /[A-F]/.test(a.slice(2));
    if (mixed && eip55(a) !== a) return { ok: false, tone: 'bad', msg: 'Checksum (EIP-55) failed: one character is wrong. Copy the address again.' };
    return { ok: true, tone: mixed ? 'ok' : 'warn', kind: 'EVM', msg: mixed ? 'Valid address, checksum OK. Make sure it is your own wallet, not an exchange deposit that needs a memo.' : 'Valid format (no checksum in all-lowercase addresses, so double-check it).' };
  }
  if (chain === 'btc') {
    if (/^(bc1|BC1)/.test(a)) { const r = bech32(a); if (!r || r.hrp !== 'bc') return { ok: false, tone: 'bad', msg: 'Not a valid Bitcoin address.' }; const v = r.data[0]; if (!r.enc || (v === 0 && r.enc !== 'bech32') || (v > 0 && r.enc !== 'bech32m')) return { ok: false, tone: 'bad', msg: 'Checksum failed: this bc1 address has a typo.' }; return { ok: true, tone: 'ok', kind: v === 0 ? 'SegWit' : v === 1 ? 'Taproot' : 'SegWit v' + v, msg: 'Valid Bitcoin address, checksum OK.' }; }
    if (/^[13]/.test(a)) { const b = b58check(a); if (!b) return { ok: false, tone: 'bad', msg: b === false ? 'Checksum failed: this Bitcoin address has a typo.' : 'Not a valid Bitcoin address.' }; if (b.length !== 21 || (b[0] !== 0 && b[0] !== 5)) return { ok: false, tone: 'bad', msg: 'Not a mainnet Bitcoin address.' }; return { ok: true, tone: 'ok', kind: b[0] ? 'P2SH' : 'Legacy', msg: 'Valid Bitcoin address, checksum OK.' }; }
    return { ok: false, tone: 'bad', msg: 'A Bitcoin address starts with bc1, 1 or 3.' };
  }
  if (chain === 'tron') { if (!/^T/.test(a)) return { ok: false, tone: 'bad', msg: 'A Tron address starts with T.' }; const b = b58check(a); if (!b) return { ok: false, tone: 'bad', msg: b === false ? 'Checksum failed: this Tron address has a typo.' : 'Not a valid Tron address.' }; if (b.length !== 21 || b[0] !== 0x41) return { ok: false, tone: 'bad', msg: 'Not a Tron mainnet address.' }; return { ok: true, tone: 'ok', kind: 'Tron', msg: 'Valid Tron address, checksum OK.' }; }
  if (chain === 'sol') { const b = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) ? b58decode(a) : null; if (!b || b.length !== 32) return { ok: false, tone: 'bad', msg: 'Not a valid Solana address (must decode to 32 bytes).' }; return { ok: true, tone: 'warn', kind: 'Solana', msg: 'Valid Solana address format (Solana has no checksum, so double-check it).' }; }
  if (chain === 'ltc') { if (/^ltc1/i.test(a)) { const r = bech32(a); return r && r.hrp === 'ltc' && r.enc ? { ok: true, tone: 'ok', kind: 'Litecoin', msg: 'Valid Litecoin address, checksum OK.' } : { ok: false, tone: 'bad', msg: 'Checksum failed: this ltc1 address has a typo.' }; } const b = b58check(a); return b ? { ok: true, tone: 'ok', kind: 'Litecoin', msg: 'Valid Litecoin address, checksum OK.' } : { ok: false, tone: 'bad', msg: 'Not a valid Litecoin address.' }; }
  if (chain === 'doge') { const b = b58check(a); return b && b[0] === 0x1e || b && b[0] === 0x16 ? { ok: true, tone: 'ok', kind: 'Dogecoin', msg: 'Valid Dogecoin address, checksum OK.' } : { ok: false, tone: 'bad', msg: 'Not a valid Dogecoin address.' }; }
  if (chain === 'near') return /^([a-z0-9_-]+\.)*[a-z0-9_-]+\.near$|^[0-9a-f]{64}$/.test(a) ? { ok: true, tone: 'warn', kind: 'NEAR', msg: 'Looks like a valid NEAR account. Double-check it.' } : { ok: false, tone: 'bad', msg: 'Enter a NEAR account like name.near or a 64-character implicit account.' };
  return a.length >= 20 ? { ok: true, tone: 'warn', msg: 'Format looks plausible. Double-check it on ' + chain.toUpperCase() + '.' } : { ok: false, tone: 'bad', msg: 'Enter a valid address.' };
}

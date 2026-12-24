// The page proves with every request that it has the key of its sign-in, and never sends the key itself: whoever answers on KAC's
// address while KAC is off learns nothing that opens KAC later. A proof is good for one address, one request with its content, and two minutes.
// Own SHA-256, because browsers offer crypto.subtle only on https and loopback, and an EventSource address must be ready at once.
const K = new Uint32Array(64), H0 = new Uint32Array(8);
for (let n = 2, i = 0; i < 64; n++) { let prime = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false; if (prime) { const frac = (x: number) => ((x - Math.floor(x)) * 2 ** 32) | 0; if (i < 8) H0[i] = frac(n ** (1 / 2)); K[i++] = frac(n ** (1 / 3)); } }
const rot = (x: number, n: number) => (x >>> n) | (x << (32 - n));

function sha256(msg: Uint8Array): Uint8Array {
  const n = msg.length, all = new Uint8Array((((n + 8) >> 6) + 1) << 6), view = new DataView(all.buffer), h = H0.slice(), w = new Uint32Array(64);
  all.set(msg); all[n] = 0x80; view.setUint32(all.length - 8, Math.floor(n / 2 ** 29)); view.setUint32(all.length - 4, n << 3);
  for (let at = 0; at < all.length; at += 64) {
    for (let i = 0; i < 64; i++) w[i] = i < 16 ? view.getUint32(at + i * 4) : (w[i - 16] + (rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0;
    let [a, b, c, d, e, f, g, x] = h;
    for (let i = 0; i < 64; i++) { const t = (x + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, u = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0; x = g; g = f; f = e; e = (d + t) | 0; d = c; c = b; b = a; a = (t + u) | 0; }
    [a, b, c, d, e, f, g, x].forEach((v, i) => { h[i] = (h[i] + v) | 0; });
  }
  const out = new Uint8Array(32); h.forEach((v, i) => new DataView(out.buffer).setUint32(i * 4, v)); return out;
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); const bytes = (s: string) => new TextEncoder().encode(s); const join = (a: Uint8Array, b: Uint8Array) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
export const digest = (text: string) => hex(sha256(bytes(text)));
export function hmac(key: string, text: string): string {
  const k = new Uint8Array(64), kb = bytes(key); k.set(kb.length > 64 ? sha256(kb) : kb);
  return hex(sha256(join(k.map((x) => x ^ 0x5c), sha256(join(k.map((x) => x ^ 0x36), bytes(text))))));
}

export const PROOF_MS = 120_000;
/** What is signed. `host` is the address as the page sees it, `url` the path with its query, `body` the digest of what is sent. */
export const claim = (at: number, method: string, host: string, url: string, body: string) => ['kac', at, method, host, url, body].join('\n');
/** `<time>.<digest of the body>.<signature>` */
export const makeProof = (key: string, at: number, method: string, host: string, url: string, body = '') => { const b = digest(body); return `${at}.${b}.${hmac(key, claim(at, method, host, url, b))}`; };

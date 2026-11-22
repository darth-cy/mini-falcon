/* ═══════════════════════════════════════════════════════════════════════════
   FALCON SIGNATURE VISUALIZER — the engine: Falcon v1.2 at n = 8, q = 257.

   A line-by-line twin of mini-falcon/python/falcon_toy.py, which follows the
   specification (falcon-sign.info/falcon.pdf, v1.2; algorithm numbers below
   are the spec's). The Node harness holds this file to the Python reference
   bit for bit: keys, every node of the Falcon tree, every sampled integer,
   every signature byte. Floating point is safe to compare because the
   algorithms use only + − × ÷ and √, which IEEE 754 rounds identically in
   both languages, in the same order.

   What differs from Falcon-512, and why:
     - n = 8, q = 257. x^8 + 1 has the roots 2, 8, 32, 128, −2, −8, −32, −128
       mod 257 (2^8 = 256 = −1), so the NTT works as in Falcon.
     - σ_min = 1.147528535373367, the value of the Falcon team's Python
       reference at n = 8; σ and ⌊β²⌋ follow the spec's (2.13) and (2.14).
     - f and g: each coefficient is the sum of 8 SamplerZ(0, σ*) draws with
       σ* = 1.17·√(q/128). The spec's (3.29) sums 4096/n draws with
       σ* = 1.17·√(q/8192), which for q = 257 would be 0.207, too small to
       stay Gaussian.
     - Coefficient representation; the spec computes in FFT form. split/merge
       are even/odd coefficients, ⊙ is the product mod x^n + 1. NTRUSolve's
       Reduce computes its quotient exactly.
     - h is packed at 9 bits a coefficient (Falcon: 14, for q = 12289).
     - Randomness: SHAKE-256(seed) read as a byte stream, so a run replays.
   ═══════════════════════════════════════════════════════════════════════════ */
var FALCON = (function () {
  "use strict";

  /* ── parameters ──────────────────────────────────────────────────────── */

  const N = 8, LOGN = 3, Q = 257;
  const SIGMA_FG = 1.17 * Math.sqrt(Q / (2 * N));            // (2.12)
  const KSUM = 8;
  const SIGMA_STAR = 1.17 * Math.sqrt(Q / (2 * N * KSUM));
  const SIGMA_MIN = 1.147528535373367;
  const SIGMA_MAX = 1.8205;
  const SIGMA = 1.17 * Math.sqrt(Q) * SIGMA_MIN;              // (2.13)
  const BETA = 1.1 * SIGMA * Math.sqrt(2 * N);                // (2.14)
  const BETA2 = Math.floor(BETA * BETA);
  const GS_BOUND = 1.17 * Math.sqrt(Q);
  const GS_NUM = 13689n, GS_DEN = 10000n;                     // 1.17² exactly
  const SALT_LEN = 40, SLEN_BITS = 9 * N, SBYTELEN = 1 + SALT_LEN + SLEN_BITS / 8;
  const LN2 = Math.LN2;

  /* ── SHAKE-256 (FIPS 202), BigInt lanes: slow and plain ───────────────── */

  const KRC = [0x1n, 0x8082n, 0x800000000000808an, 0x8000000080008000n, 0x808bn, 0x80000001n,
    0x8000000080008081n, 0x8000000000008009n, 0x8an, 0x88n, 0x80008009n, 0x8000000an,
    0x8000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
    0x8000000000008002n, 0x8000000000000080n, 0x800an, 0x800000008000000an,
    0x8000000080008081n, 0x8000000000008080n, 0x80000001n, 0x8000000080008008n];
  const ROTC = [1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14, 27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44];
  const PILN = [10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4, 15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1];
  const M64 = (1n << 64n) - 1n;
  function rotl(x, n) { const k = BigInt(n); return ((x << k) | (x >> (64n - k))) & M64; }
  function keccakF(st) {
    const bc = [0n, 0n, 0n, 0n, 0n];
    for (let round = 0; round < 24; round++) {
      for (let i = 0; i < 5; i++) bc[i] = st[i] ^ st[i + 5] ^ st[i + 10] ^ st[i + 15] ^ st[i + 20];
      for (let i = 0; i < 5; i++) {
        const t = bc[(i + 4) % 5] ^ rotl(bc[(i + 1) % 5], 1);
        for (let j = 0; j < 25; j += 5) st[j + i] ^= t;
      }
      let t = st[1];
      for (let i = 0; i < 24; i++) {
        const j = PILN[i], tmp = st[j];
        st[j] = rotl(t, ROTC[i]);
        t = tmp;
      }
      for (let j = 0; j < 25; j += 5) {
        for (let i = 0; i < 5; i++) bc[i] = st[j + i];
        for (let i = 0; i < 5; i++) st[j + i] ^= (~bc[(i + 1) % 5] & M64) & bc[(i + 2) % 5];
      }
      st[0] ^= KRC[round];
    }
  }
  function shake256(data) {
    const RATE = 136, st = [];
    for (let i = 0; i < 25; i++) st.push(0n);
    const xorByte = (i, b) => { st[i >> 3] ^= BigInt(b) << BigInt((i & 7) * 8); };
    let i = 0;
    for (; i + RATE <= data.length; i += RATE) {
      for (let j = 0; j < RATE; j++) xorByte(j, data[i + j]);
      keccakF(st);
    }
    const rem = data.length - i;
    for (let j = 0; j < rem; j++) xorByte(j, data[i + j]);
    xorByte(rem, 0x1f);
    xorByte(RATE - 1, 0x80);
    keccakF(st);
    const buf = new Uint8Array(RATE);
    let pos = RATE, first = true;
    return {
      read(k) {
        const out = new Uint8Array(k);
        for (let j = 0; j < k; j++) {
          if (pos === RATE) {
            if (!first) keccakF(st);
            first = false;
            for (let b = 0; b < RATE; b++) buf[b] = Number((st[b >> 3] >> BigInt((b & 7) * 8)) & 0xffn);
            pos = 0;
          }
          out[j] = buf[pos++];
        }
        return out;
      },
    };
  }
  /* SHAKE-256(seed) as a byte stream; pos counts the bytes consumed. */
  function Stream(seed) { this.sq = shake256(seed); this.pos = 0; }
  Stream.prototype.read = function (k) { this.pos += k; return this.sq.read(k); };

  /* ── polynomials in Z[x]/(x^n + 1): Number or BigInt coefficients ───────── */

  const zeroOf = (a) => (typeof a[0] === "bigint" ? 0n : 0);
  function padd(a, b) { const r = new Array(a.length); for (let i = 0; i < a.length; i++) r[i] = a[i] + b[i]; return r; }
  function psub(a, b) { const r = new Array(a.length); for (let i = 0; i < a.length; i++) r[i] = a[i] - b[i]; return r; }
  function pneg(a) { return a.map((v) => -v); }
  function pmul(a, b) {                                   // negacyclic: x^n = −1
    const n = a.length, z = zeroOf(a), r = new Array(n).fill(z);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const k = i + j;
        if (k < n) r[k] += a[i] * b[j];
        else r[k - n] -= a[i] * b[j];
      }
    }
    return r;
  }
  function adj(a) { const n = a.length, r = [a[0]]; for (let i = 1; i < n; i++) r.push(-a[n - i]); return r; }
  function split(a) { const e = [], o = []; for (let i = 0; i < a.length; i += 2) { e.push(a[i]); o.push(a[i + 1]); } return [e, o]; }
  function merge(a0, a1) { const r = []; for (let i = 0; i < a0.length; i++) { r.push(a0[i]); r.push(a1[i]); } return r; }
  function mulx(a) { const m = a.length; return [-a[m - 1]].concat(a.slice(0, m - 1)); }
  function atMinusX(a) { return a.map((v, i) => (i % 2 === 0 ? v : -v)); }
  function atX2(a) { const r = new Array(2 * a.length).fill(zeroOf(a)); for (let i = 0; i < a.length; i++) r[2 * i] = a[i]; return r; }
  function sqnorm(a) { let s = zeroOf(a); for (const x of a) s += x * x; return s; }
  function fieldNorm(a) { const s = split(a); return psub(pmul(s[0], s[0]), mulx(pmul(s[1], s[1]))); }   // (3.25)
  function rot(a, i) { let r = a.slice(); for (let k = 0; k < i; k++) r = mulx(r); return r; }       // x^i · a
  const big = (a) => a.map((v) => BigInt(v));
  const num = (a) => a.map((v) => Number(v));

  /* exact 1/d = P/D over Q, by the tower d·d(−x) = N(d)(x²) */
  function invInt(d) {
    const n = d.length;
    if (n === 1) return d[0] < 0n ? [[-1n], -d[0]] : [[1n], d[0]];
    const r = invInt(fieldNorm(d));
    return [pmul(atMinusX(d), atX2(r[0])), r[1]];
  }
  function fdiv(a, b) { let q = a / b; if (a % b !== 0n && a < 0n) q -= 1n; return q; }   // floor, b > 0
  function roundDiv(a, b) { return fdiv(2n * a + b, 2n * b); }
  /* the same tower over the reals */
  function finv(d) {
    const n = d.length;
    if (n === 1) return [1.0 / d[0]];
    const dm = atMinusX(d), nm = pmul(d, dm), half = [];
    for (let i = 0; i < n / 2; i++) half.push(nm[2 * i]);
    const hi = finv(half), up = new Array(n).fill(0);
    for (let i = 0; i < n / 2; i++) up[2 * i] = hi[i];
    return pmul(dm, up);
  }

  /* ── arithmetic mod q and the NTT ────────────────────────────────────── */

  function modq(x) { x %= Q; return x < 0 ? x + Q : x; }
  function center(x) { x = modq(x); return x > (Q >> 1) ? x - Q : x; }
  function powmod(b, e) { let r = 1; b = modq(b); while (e > 0) { if (e & 1) r = (r * b) % Q; b = (b * b) % Q; e >>= 1; } return r; }
  function invq(a) { return powmod(a, Q - 2); }
  let W = 2; while (powmod(W, N) !== Q - 1) W++;
  const ROOTS = []; for (let k = 0; k < N; k++) ROOTS.push(powmod(W, 2 * k + 1));
  function ntt(a) {
    return ROOTS.map((z) => { let s = 0, p = 1; for (let i = 0; i < N; i++) { s += a[i] * p; p = (p * z) % Q; } return modq(s); });
  }
  function intt(A) {
    const ninv = invq(N), out = [];
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let k = 0; k < N; k++) s += A[k] * powmod(ROOTS[k], (2 * N - i) % (2 * N));
      out.push(modq(modq(s) * ninv));
    }
    return out;
  }
  function pmulq(a, b) { return pmul(a, b).map(modq); }

  /* ── HashToPoint (Algorithm 3) ───────────────────────────────────────── */

  function hashToPoint(data) {
    const k = Math.floor(65536 / Q), st = new Stream(data), c = [], chunks = [];
    while (c.length < N) {
      const b = st.read(2), t = (b[0] << 8) | b[1], ok = t < k * Q;   // big-endian 16-bit chunks
      chunks.push({ b0: b[0], b1: b[1], t: t, ok: ok, c: ok ? t % Q : null });
      if (ok) c.push(t % Q);
    }
    return { c: c, chunks: chunks, kq: k * Q };
  }

  /* ── the sampler (Algorithms 12–15) ──────────────────────────────────── */

  const RCDT = [3024686241123004913666n, 1564742784480091954050n, 636254429462080897535n,
    199560484645026482916n, 47667343854657281903n, 8595902006365044063n,
    1163297957344668388n, 117656387352093658n, 8867391802663976n,
    496969357462633n, 20680885154299n, 638331848991n,
    14602316184n, 247426747n, 3104126n, 28824n, 198n, 1n];
  const CEXP = [0x00000004741183A3n, 0x00000036548CFC06n, 0x0000024FDCBF140An, 0x0000171D939DE045n,
    0x0000D00CF58F6F84n, 0x000680681CF796E3n, 0x002D82D8305B0FEAn, 0x011111110E066FD0n,
    0x0555555555070F00n, 0x155555555581FF00n, 0x400000000002B400n, 0x7FFFFFFFFFFF4800n,
    0x8000000000000000n];

  /* UniformBits(72) reads nine bytes big-endian: the order the spec's Table 3.2
     vectors require (they fail little-endian). */
  function baseSampler(rng, tr) {
    const bytes = rng.read(9);
    let u = 0n;
    for (let i = 0; i < 9; i++) u = (u << 8n) | BigInt(bytes[i]);
    let z0 = 0;
    for (let i = 0; i < 18; i++) if (u < RCDT[i]) z0++;
    if (tr) { tr.ubytes = Array.from(bytes); tr.u = u; tr.z0 = z0; }
    return z0;
  }
  function approxExp(x, ccs) {
    let y = CEXP[0];
    let z = BigInt(Math.floor(x * 9223372036854775808));
    for (let u = 1; u < 13; u++) y = CEXP[u] - ((z * y) >> 63n);
    z = BigInt(Math.floor(ccs * 9223372036854775808));
    y = (z * y) >> 63n;
    return y;
  }
  function berExp(x, ccs, rng, tr) {
    let s = Math.floor(x / LN2);
    const r = x - s * LN2;
    s = Math.min(s, 63);
    const ax = approxExp(r, ccs);
    const z = (2n * ax - 1n) >> BigInt(s);
    let i = 64, w = 0;
    const rounds = [];
    for (;;) {
      i -= 8;
      const byte = rng.read(1)[0], zb = Number((z >> BigInt(i)) & 0xffn);
      w = byte - zb;
      rounds.push({ i: i, byte: byte, zb: zb, w: w });
      if (!(w === 0 && i > 0)) break;
    }
    if (tr) { tr.s = s; tr.r = r; tr.ax = ax; tr.z = z; tr.rounds = rounds; tr.accept = w < 0; }
    return w < 0;
  }
  function samplerZ(mu, sp, smin, rng, tr) {
    const fl = Math.floor(mu), r = mu - fl, ccs = smin / sp, start = rng.pos, iters = [];
    for (;;) {
      const it = tr ? {} : null;
      const z0 = baseSampler(rng, it);
      const bb = rng.read(1)[0], b = bb & 1;
      const z = b + (2 * b - 1) * z0;
      const x = (z - r) * (z - r) / (2 * sp * sp) - (z0 * z0) / (2 * SIGMA_MAX * SIGMA_MAX);
      const be = tr ? {} : null;
      const ok = berExp(x, ccs, rng, be);
      if (tr) { it.bbyte = bb; it.b = b; it.z = z; it.x = x; it.ber = be; iters.push(it); }
      if (ok) {
        if (tr) Object.assign(tr, { mu: mu, sigma: sp, fl: fl, r: r, ccs: ccs, iters: iters, z: z + fl, bytes: [start, rng.pos] });
        return z + fl;
      }
    }
  }

  /* ── key generation (Algorithms 4–9) ─────────────────────────────────── */

  function samplePoly(rng) {
    const coeffs = [], draws = [];
    for (let i = 0; i < N; i++) {
      const d = [];
      for (let j = 0; j < KSUM; j++) d.push(samplerZ(0.0, SIGMA_STAR, SIGMA_MIN, rng, null));
      draws.push(d);
      coeffs.push(d.reduce((a, b) => a + b, 0));
    }
    return [coeffs, draws];
  }

  // (3.28), exactly: ‖(g, −f)‖² and ‖(q·f⋆, q·g⋆) / (f·f⋆ + g·g⋆)‖² against 1.17²·q
  function gammaCheck(f, g) {
    const n1 = sqnorm(g) + sqnorm(f);
    const fb = big(f), gb = big(g);
    const d = padd(pmul(fb, adj(fb)), pmul(gb, adj(gb)));
    const inv = invInt(d), P = inv[0], D = inv[1];
    const ft = pmul(adj(fb), P), gt = pmul(adj(gb), P);
    const n2num = BigInt(Q * Q) * (sqnorm(ft) + sqnorm(gt)), n2den = D * D;
    const ok1 = GS_DEN * BigInt(n1) <= GS_NUM * BigInt(Q);
    const ok2 = GS_DEN * n2num <= GS_NUM * BigInt(Q) * n2den;
    const Dn = Number(D);
    return {
      n1: n1, n2: Number(n2num) / Number(n2den), ok1: ok1, ok2: ok2, ok: ok1 && ok2,
      d: num(d), ftil: ft.map((v) => (Q * Number(v)) / Dn), gtil: gt.map((v) => (Q * Number(v)) / Dn),
    };
  }

  function xgcd(a, b) {                       // a·x + b·y = gcd ≥ 0, run on |a|, |b|
    let r0 = a < 0n ? -a : a, r1 = b < 0n ? -b : b, s0 = 1n, s1 = 0n, t0 = 0n, t1 = 1n;
    const rows = [];
    while (r1 !== 0n) {
      const qq = r0 / r1;
      rows.push([r0, r1, qq]);
      [r0, r1] = [r1, r0 - qq * r1];
      [s0, s1] = [s1, s0 - qq * s1];
      [t0, t1] = [t1, t0 - qq * t1];
    }
    return [r0, a >= 0n ? s0 : -s0, b >= 0n ? t0 : -t0, rows];
  }

  /* Algorithm 7, with the quotient (F f* + G g*)/(f f* + g g*) computed exactly */
  function reduce(f, g, F, G) {
    const den = padd(pmul(f, adj(f)), pmul(g, adj(g)));
    const inv = invInt(den), P = inv[0], D = inv[1], passes = [];
    for (;;) {
      const numr = padd(pmul(F, adj(f)), pmul(G, adj(g)));
      const NP = pmul(numr, P);
      const k = NP.map((v) => roundDiv(v, D));
      passes.push({ F: F, G: G, num: numr, quot: NP.map((v) => Number(v) / Number(D)), k: k });
      if (k.every((v) => v === 0n)) break;
      F = psub(F, pmul(k, f));
      G = psub(G, pmul(k, g));
    }
    return [F, G, { den: den, P: P, D: D, passes: passes }];
  }

  /* Algorithm 6. levels: one record per ring size, deepest first */
  function ntruSolve(f, g, levels) {
    const n = f.length;
    if (n === 1) {
      const xg = xgcd(f[0], g[0]), d = xg[0], u = xg[1], v = -xg[2];   // u·f − v·g = d
      const rec = { n: 1, f: f, g: g, gcd: d, u: u, v: v, rows: xg[3] };
      levels.push(rec);
      if (d !== 1n) return null;
      rec.F = [v * BigInt(Q)];
      rec.G = [u * BigInt(Q)];
      return [rec.F, rec.G];
    }
    const fp = fieldNorm(f), gp = fieldNorm(g);
    const res = ntruSolve(fp, gp, levels);
    if (!res) return null;
    const F0 = pmul(atX2(res[0]), atMinusX(g)), G0 = pmul(atX2(res[1]), atMinusX(f));
    const red = reduce(f, g, F0, G0);
    levels.push({ n: n, f: f, g: g, fp: fp, gp: gp, Fp: res[0], Gp: res[1], F0: F0, G0: G0, F: red[0], G: red[1], reduce: red[2] });
    return [red[0], red[1]];
  }

  function gram(f, g, F, G) {                 // B·B* for B = [[g, −f], [G, −F]]
    return [padd(pmul(g, adj(g)), pmul(f, adj(f))), padd(pmul(g, adj(G)), pmul(f, adj(F))),
      padd(pmul(G, adj(g)), pmul(F, adj(f))), padd(pmul(G, adj(G)), pmul(F, adj(F)))];
  }

  /* Algorithms 8 and 9, in coefficient form */
  function ffldl(G00, G01, G10, G11, path) {
    const n = G00.length;
    const D00 = G00, L10 = pmul(G10, finv(G00)), D11 = psub(G11, pmul(pmul(L10, adj(L10)), G00));
    const node = { n: n, path: path, l: L10, D00: D00, D11: D11, G: [G00, G01, G10, G11] };
    if (n === 2) {
      node.left = { n: 1, path: path + "0", v: D00[0] };
      node.right = { n: 1, path: path + "1", v: D11[0] };
      return node;
    }
    const a = split(D00), b = split(D11);
    node.left = ffldl(a[0], a[1], adj(a[1]), a[0], path + "0");
    node.right = ffldl(b[0], b[1], adj(b[1]), b[0], path + "1");
    return node;
  }
  function leaves(T, out) {
    out = out || [];
    if (T.n === 1) out.push(T); else { leaves(T.left, out); leaves(T.right, out); }
    return out;
  }
  function nodes(T, out) {
    out = out || [];
    out.push(T);
    if (T.n > 1) { nodes(T.left, out); nodes(T.right, out); }
    return out;
  }
  /* Which coefficients of (z0, z1) each leaf samples: split hands a node's t1
     to its right child and its t0′ to its left, even coefficients first. */
  function slotMap() {
    const out = {}, labels = {};
    (function walk(n, l0, l1, path) {
      labels[path] = [l0, l1];
      if (n === 1) { out[path] = [l0[0], l1[0]]; return; }
      const a = split(l1); walk(n / 2, a[0], a[1], path + "1");
      const b = split(l0); walk(n / 2, b[0], b[1], path + "0");
    })(N, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [0, i]), [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [1, i]), "");
    return { leaf: out, labels: labels };
  }
  const SLOTS = slotMap();

  function skEncode(f, g, F) {                // header 0101nnnn, then f, g, F at 8 bits (3.11.5)
    const out = [0x50 | LOGN];
    for (const p of [f, g, F]) for (const v of p) { if (v < -127 || v > 127) return null; out.push(v & 0xff); }
    return out;
  }
  function pkEncode(h) {                      // header 0000nnnn, then h at 9 bits each
    const bits = [];
    for (const v of h) for (let j = 8; j >= 0; j--) bits.push((v >> j) & 1);
    return [LOGN].concat(bitsToBytes(bits));
  }
  function bitsToBytes(bits) {
    const out = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | (i + j < bits.length ? bits[i + j] : 0);
      out.push(b);
    }
    return out;
  }
  function bytesToBits(bytes) { const bits = []; for (const b of bytes) for (let j = 7; j >= 0; j--) bits.push((b >> j) & 1); return bits; }

  function keygen(seed) {
    const rng = new Stream(seed), attempts = [];
    for (;;) {
      const start = rng.pos;
      const fs = samplePoly(rng), gs = samplePoly(rng);
      const f = fs[0], g = gs[0];
      const att = { f: f, g: g, fdraws: fs[1], gdraws: gs[1], bytes: [start, rng.pos] };
      attempts.push(att);
      const nf = ntt(f);
      att.ntt = nf;
      if (nf.indexOf(0) >= 0) { att.fail = "ntt"; continue; }
      att.gamma = gammaCheck(f, g);
      if (!att.gamma.ok) { att.fail = "gamma"; continue; }
      const levels = [];
      const res = ntruSolve(big(f), big(g), levels);
      att.levels = levels;
      if (!res) { att.fail = "gcd"; continue; }
      const F = num(res[0]), G = num(res[1]);
      const gr = gram(f, g, F, G);
      const T = ffldl(gr[0], gr[1], gr[2], gr[3], "");
      const lv = leaves(T);
      for (const lf of lv) { lf.d = lf.v; lf.sigma = SIGMA / Math.sqrt(lf.v); }
      att.sigmas = lv.map((lf) => lf.sigma);
      if (Math.max.apply(null, att.sigmas) > SIGMA_MAX) { att.fail = "sigma"; continue; }
      const sk = skEncode(f, g, F);
      if (!sk) { att.fail = "encode"; continue; }
      const ng = ntt(g), finvq = nf.map(invq), hhat = ng.map((v, k) => (v * finvq[k]) % Q), h = intt(hhat);
      const qgF = padd([Q, 0, 0, 0, 0, 0, 0, 0], pmul(g, F)), nq = ntt(qgF);
      const Grec = intt(nq.map((v, k) => (v * finvq[k]) % Q)).map(center);
      att.fail = null;
      return {
        seed: Array.from(seed), attempts: attempts, bytesUsed: rng.pos,
        f: f, g: g, F: F, G: G, h: h, nttf: nf, nttg: ng, finvq: finvq, hhat: hhat,
        qgF: qgF, nttqgF: nq, Grec: Grec, gram: gr, tree: T, sk: sk, pk: pkEncode(h),
        ntru: padd(pmul(f, G), pneg(pmul(g, F))), hf: pmulq(h, f), levels: levels,
      };
    }
  }

  /* ── signing (Algorithms 10, 11, 17) ─────────────────────────────────── */

  function ffsampling(t0, t1, T, rng, ev) {
    const n = t0.length;
    if (n === 1) {
      const sp = T.sigma, a = {}, b = {}, start = rng.pos;
      const z0 = samplerZ(t0[0], sp, SIGMA_MIN, rng, a);
      const z1 = samplerZ(t1[0], sp, SIGMA_MIN, rng, b);
      ev.push({ type: "leaf", path: T.path, mu0: t0[0], mu1: t1[0], sigma: sp, z0: z0, z1: z1, sz: [a, b], bytes: [start, rng.pos] });
      return [[z0], [z1]];
    }
    const l = T.l;
    ev.push({ type: "enter", path: T.path, n: n, t0: t0.slice(), t1: t1.slice() });
    let s = split(t1), zz = ffsampling(s[0], s[1], T.right, rng, ev);
    const z1 = merge(zz[0], zz[1]);
    const diff = psub(t1, z1), prod = pmul(diff, l), t0p = padd(t0, prod);
    ev.push({ type: "update", path: T.path, n: n, t0: t0.slice(), t1: t1.slice(), z1: z1, diff: diff, l: l, prod: prod, t0p: t0p });
    s = split(t0p);
    zz = ffsampling(s[0], s[1], T.left, rng, ev);
    const z0 = merge(zz[0], zz[1]);
    ev.push({ type: "exit", path: T.path, n: n, z0: z0, z1: z1 });
    return [z0, z1];
  }

  function compress(s, slen) {                 // Algorithm 17 (bit list, or null for ⊥)
    const bits = [];
    for (const v of s) {
      bits.push(v < 0 ? 1 : 0);
      const a = Math.abs(v);
      for (let j = 6; j >= 0; j--) bits.push((a >> j) & 1);
      for (let k = 0; k < (a >> 7); k++) bits.push(0);
      bits.push(1);
    }
    if (bits.length > slen) return null;
    while (bits.length < slen) bits.push(0);
    return bits;
  }
  function decompress(bits, slen) {            // Algorithm 18, with its uniqueness checks
    if (bits.length !== slen) return { s: null, why: "length" };
    const s = [], spans = [];
    let pos = 0;
    for (let i = 0; i < N; i++) {
      if (pos + 8 > slen) return { s: null, why: "short" };
      const sign = bits[pos];
      let low = 0;
      for (let j = 0; j < 7; j++) low = (low << 1) | bits[pos + 1 + j];
      let k = 0;
      for (;;) {
        if (pos + 8 + k >= slen) return { s: null, why: "short" };
        if (bits[pos + 8 + k] !== 0) break;
        k++;
      }
      const v = low + (k << 7);
      if (sign === 1 && v === 0) return { s: null, why: "minus zero", at: i, spans: spans };
      s.push(sign ? -v : v);
      spans.push([pos, pos + 9 + k]);
      pos += 9 + k;
    }
    for (let j = pos; j < slen; j++) if (bits[j] !== 0) return { s: null, why: "padding" };
    return { s: s, spans: spans, end: pos };
  }

  function sign(key, msg, sseed) {
    const rng = new Stream(sseed), f = key.f, g = key.g, F = key.F, G = key.G;
    for (;;) {
      const r = Array.from(rng.read(SALT_LEN));
      const hp = hashToPoint(r.concat(msg)), c = hp.c;
      const cF = pmul(c, F), cf = pmul(c, f);
      const t0 = [], t1 = [];
      for (let i = 0; i < N; i++) { t0.push(-cF[i] / Q); t1.push(cf[i] / Q); }
      const tries = [];
      let s1, s2, nrm;
      for (;;) {
        const start = rng.pos, ev = [];
        const z = ffsampling(t0, t1, key.tree, rng, ev);
        s1 = psub(c, padd(pmul(z[0], g), pmul(z[1], G)));
        s2 = padd(pmul(z[0], f), pmul(z[1], F));
        nrm = sqnorm(s1) + sqnorm(s2);
        tries.push({ z0: z[0], z1: z[1], s1: s1, s2: s2, norm: nrm, ev: ev, bytes: [start, rng.pos],
          zg: pmul(z[0], g), zG: pmul(z[1], G), zf: pmul(z[0], f), zF: pmul(z[1], F) });
        if (nrm <= BETA2) break;
      }
      const bits = compress(s2, SLEN_BITS);
      if (bits) {
        const sig = [0x30 | LOGN].concat(r, bitsToBytes(bits));
        return { r: r, msg: msg, hp: hp, c: c, cF: cF, cf: cf, t0: t0, t1: t1, tries: tries,
          s1: s1, s2: s2, norm: nrm, bits: bits, sig: sig, bytesUsed: rng.pos };
      }
    }
  }

  /* ── verification (Algorithm 16) ─────────────────────────────────────── */

  function verify(h, msg, sig) {
    const out = { msg: msg, sig: sig };
    out.header = sig[0];
    if (sig.length !== SBYTELEN || sig[0] !== (0x30 | LOGN)) { out.accept = false; out.why = "format"; return out; }
    out.r = sig.slice(1, 1 + SALT_LEN);
    out.bits = bytesToBits(sig.slice(1 + SALT_LEN));
    const dc = decompress(out.bits, SLEN_BITS);
    out.dec = dc;
    if (!dc.s) { out.accept = false; out.why = "decode"; return out; }
    out.s2 = dc.s;
    out.hp = hashToPoint(out.r.concat(msg));
    out.c = out.hp.c;
    out.s2h = pmulq(out.s2, h);
    out.s1 = out.c.map((v, i) => center(v - out.s2h[i]));
    out.norm = sqnorm(out.s1) + sqnorm(out.s2);
    out.accept = out.norm <= BETA2;
    out.why = out.accept ? "ok" : "norm";
    return out;
  }

  /* What reaches the verifier in each mode: the genuine pair, the message
     with "!" appended, the signature with one bit flipped (the low magnitude
     bit of s2's first coefficient), or a forger's pair built without the
     private key: the genuine salt and a random short s2. */
  const MODES = ["genuine", "message", "bitflip", "forge"];
  function verifierInput(S, mode, sseed) {
    if (mode === "message") return { msg: S.msg.concat([33]), sig: S.sig.slice(), note: "message + \"!\"" };
    if (mode === "bitflip") {
      const sig = S.sig.slice();
      sig[1 + SALT_LEN] ^= 0x01;
      return { msg: S.msg, sig: sig, flip: 7 };
    }
    if (mode === "forge") {
      const st = new Stream([0x66, 0x6f, 0x72, 0x67, 0x65].concat(Array.from(sseed))), s2 = [];
      while (s2.length < N) { const b = st.read(1)[0]; if (b < 243) s2.push((b % 81) - 40); }
      const bits = compress(s2, SLEN_BITS);
      return { msg: S.msg, sig: [0x30 | LOGN].concat(S.r, bitsToBytes(bits)), forged: s2 };
    }
    return { msg: S.msg, sig: S.sig.slice() };
  }

  function run(kseed, sseed, msg, mode) {
    const K = keygen(kseed), S = sign(K, msg, sseed), vin = verifierInput(S, mode, sseed);
    const V = verify(K.h, vin.msg, vin.sig);
    V.mode = mode; V.input = vin;
    return { K: K, S: S, V: V, kseed: kseed, sseed: sseed, msg: msg, mode: mode };
  }

  function utf8(s) { return Array.from(new TextEncoder().encode(s)); }

  return {
    N: N, LOGN: LOGN, Q: Q, SIGMA_FG: SIGMA_FG, KSUM: KSUM, SIGMA_STAR: SIGMA_STAR, SIGMA_MIN: SIGMA_MIN,
    SIGMA_MAX: SIGMA_MAX, SIGMA: SIGMA, BETA: BETA, BETA2: BETA2, GS_BOUND: GS_BOUND, SALT_LEN: SALT_LEN,
    SLEN_BITS: SLEN_BITS, SBYTELEN: SBYTELEN, ROOTS: ROOTS, W: W, RCDT: RCDT, CEXP: CEXP, LN2: LN2,
    Stream: Stream, shake256: shake256, padd: padd, psub: psub, pneg: pneg, pmul: pmul, adj: adj, split: split,
    merge: merge, mulx: mulx, atMinusX: atMinusX, atX2: atX2, sqnorm: sqnorm, fieldNorm: fieldNorm, rot: rot,
    invInt: invInt, finv: finv, modq: modq, center: center, powmod: powmod, invq: invq, ntt: ntt, intt: intt,
    pmulq: pmulq, hashToPoint: hashToPoint, baseSampler: baseSampler, approxExp: approxExp, berExp: berExp,
    samplerZ: samplerZ, gammaCheck: gammaCheck, xgcd: xgcd, ntruSolve: ntruSolve, gram: gram, ffldl: ffldl,
    leaves: leaves, nodes: nodes, SLOTS: SLOTS, keygen: keygen, ffsampling: ffsampling, compress: compress,
    decompress: decompress, bitsToBytes: bitsToBytes, bytesToBits: bytesToBits, sign: sign, verify: verify,
    MODES: MODES, verifierInput: verifierInput, run: run, utf8: utf8, skEncode: skEncode, pkEncode: pkEncode,
  };
})();

"""
mini-falcon: Falcon v1.2 at toy size, n = 8, q = 257, over Z_q[x]/(x^8 + 1).

Follows "Falcon: Fast-Fourier Lattice-based Compact Signatures over NTRU",
specification v1.2 (https://falcon-sign.info/falcon.pdf). Algorithm numbers
in the comments are the specification's.

This is the reference the visualizer's JavaScript is tested against, bit for
bit (keys, Falcon tree, every sampled integer, signature bytes). It is written
so that each line has a one-to-one JavaScript twin: explicit loops, the same
order of floating-point operations, and no transcendental function inside the
algorithms (only + - * / and sqrt, which IEEE 754 rounds identically in both
languages).

Departures from the specification, each forced by the toy size:
  * n = 8 and q = 257 (Falcon-512: n = 512, q = 12289). 257 = 32*8 + 1, and
    x^8 + 1 splits mod 257 with roots 2^1, 2^3, ..., 2^15 because 2^8 = -1.
  * sigma_min is the value the Falcon team's Python reference (tprest/falcon.py)
    uses at n = 8: formula (2.13) with eps = 1/sqrt(2^64 * 2). sigma and
    floor(beta^2) then follow (2.13) and (2.14) with q = 257.
  * (3.29) samples each coefficient of f, g as a sum of 4096/n draws with
    sigma* = 1.17 sqrt(q/8192). For q = 257 that sigma* is 0.207, far below the
    smoothing parameter, so the sum would not be Gaussian. The toy sums 8 draws
    with sigma* = 1.17 sqrt(q/(2n*8)) = 1.658, which is inside [sigma_min, sigma_max].
  * Key generation also restarts if a leaf of the Falcon tree gives
    sigma' = sigma/sqrt(leaf) > sigma_max. SamplerZ requires sigma' <= sigma_max;
    at n = 512 the leaves concentrate and the spec has no such check, but at
    n = 8 they spread far enough to break it.
  * The public key packs h at 9 bits per coefficient (q < 2^9) instead of 14.
  * Coefficient representation throughout. The spec computes in FFT form and
    notes that ffSampling "could also be executed in coefficient
    representation"; split/merge become even/odd coefficients and the
    FFT-domain product becomes the negacyclic product. NTRUSolve's Reduce
    computes its quotient exactly over Q, so one pass reduces fully.
  * Randomness is SHAKE-256(seed) read as a byte stream, so every run replays.
"""

import hashlib
import math

# ───────────────────────── parameters ─────────────────────────

N = 8
LOGN = 3
Q = 257
SIGMA_FG = 1.17 * math.sqrt(Q / (2 * N))        # (2.12)  ~ 4.6888
KSUM = 8                                        # draws summed per coefficient
SIGMA_STAR = 1.17 * math.sqrt(Q / (2 * N * KSUM))  # ~ 1.6579
SIGMA_MIN = 1.147528535373367                   # tprest/falcon.py, n = 8
SIGMA_MAX = 1.8205                              # fixed by BaseSampler's table
SIGMA = 1.17 * math.sqrt(Q) * SIGMA_MIN         # (2.13)  ~ 21.524
BETA = 1.1 * SIGMA * math.sqrt(2 * N)           # (2.14)  ~ 94.70
BETA2 = math.floor(BETA * BETA)                 # floor(beta^2)
GS_NUM, GS_DEN = 13689, 10000                   # 1.17^2 as an exact fraction
SALT_LEN = 40                                   # r is 320 bits
SLEN_BITS = 9 * N                               # every |s2_i| < 128 here: 9 bits each
SBYTELEN = 1 + SALT_LEN + SLEN_BITS // 8        # 50
LN2 = math.log(2)                               # 0.6931471805599453

# ───────────────────────── randomness ─────────────────────────


class Stream:
    """SHAKE-256(seed), read front to back. pos counts the bytes consumed."""

    def __init__(self, seed):
        self.seed = bytes(seed)
        self.buf = b""
        self.pos = 0

    def read(self, k):
        need = self.pos + k
        if need > len(self.buf):
            size = max(2 * len(self.buf), need, 4096)
            self.buf = hashlib.shake_256(self.seed).digest(size)
        out = self.buf[self.pos:need]
        self.pos = need
        return out


class Bytes:
    """A fixed byte string read as a stream (for the spec's SamplerZ vectors)."""

    def __init__(self, data):
        self.buf = bytes(data)
        self.pos = 0

    def read(self, k):
        if self.pos + k > len(self.buf):
            raise IndexError("ran out of test bytes")
        out = self.buf[self.pos:self.pos + k]
        self.pos += k
        return out

# ───────────────────────── polynomials in Z[x]/(x^n + 1) ─────────────────────────


def padd(a, b):
    return [a[i] + b[i] for i in range(len(a))]


def psub(a, b):
    return [a[i] - b[i] for i in range(len(a))]


def pneg(a):
    return [-a[i] for i in range(len(a))]


def pmul(a, b):
    """Negacyclic product: x^n = -1."""
    n = len(a)
    r = [0] * n
    for i in range(n):
        for j in range(n):
            k = i + j
            if k < n:
                r[k] += a[i] * b[j]
            else:
                r[k - n] -= a[i] * b[j]
    return r


def adj(a):
    """a*(x) = a(1/x): the adjoint (FFT form: complex conjugate)."""
    n = len(a)
    return [a[0]] + [-a[n - i] for i in range(1, n)]


def split(a):
    """(3.20): a(x) = a0(x^2) + x a1(x^2)."""
    return a[0::2], a[1::2]


def merge(a0, a1):
    """(3.22)."""
    r = []
    for i in range(len(a0)):
        r.append(a0[i])
        r.append(a1[i])
    return r


def mulx(a):
    """x * a in Z[x]/(x^m + 1)."""
    m = len(a)
    return [-a[m - 1]] + a[:m - 1]


def at_minus_x(a):
    """a(-x)."""
    return [a[i] if i % 2 == 0 else -a[i] for i in range(len(a))]


def at_x2(a):
    """a(x^2), into the ring of twice the degree."""
    r = [0] * (2 * len(a))
    for i in range(len(a)):
        r[2 * i] = a[i]
    return r


def sqnorm(a):
    s = 0
    for x in a:
        s += x * x
    return s


def field_norm(a):
    """(3.25): N(a) = a0^2 - x a1^2, with (a0, a1) = split(a)."""
    a0, a1 = split(a)
    return psub(pmul(a0, a0), mulx(pmul(a1, a1)))

# ───────────────────────── exact inverse over Q (integers) ─────────────────────────


def inv_int(d):
    """1/d = P/D in Q[x]/(x^n + 1), P an integer polynomial, D > 0 an integer.

    The tower of field norms: d * d(-x) = N(d)(x^2), so
    1/d = d(-x) * (1/N(d))(x^2), down to n = 1."""
    n = len(d)
    if n == 1:
        if d[0] < 0:
            return [-1], -d[0]
        return [1], d[0]
    dm = at_minus_x(d)
    P, D = inv_int(field_norm(d))
    return pmul(dm, at_x2(P)), D


def fdiv(a, b):
    """Floor division for b > 0 (Python's // already floors; spelled out for the JS twin)."""
    return a // b


def round_div(a, b):
    """round(a/b) for b > 0, halves rounded up."""
    return fdiv(2 * a + b, 2 * b)

# ───────────────────────── floats over R[x]/(x^n + 1) ─────────────────────────


def finv(d):
    """1/d over the reals, by the same tower (no FFT, no trig)."""
    n = len(d)
    if n == 1:
        return [1.0 / d[0]]
    dm = at_minus_x(d)
    nm = pmul(d, dm)
    half = [nm[2 * i] for i in range(n // 2)]
    hi = finv(half)
    up = [0.0] * n
    for i in range(n // 2):
        up[2 * i] = hi[i]
    return pmul(dm, up)


def fdivp(a, b):
    return pmul(a, finv(b))

# ───────────────────────── arithmetic mod q, NTT ─────────────────────────


def find_root(q, n):
    """Smallest w with w^n = -1 mod q: a primitive 2n-th root of unity."""
    for w in range(2, q):
        if pow(w, n, q) == q - 1:
            return w
    raise ValueError("no root")


W = find_root(Q, N)                               # 2 for q = 257, n = 8
ROOTS = [pow(W, 2 * k + 1, Q) for k in range(N)]  # 2, 8, 32, 128, 255, 249, 225, 129


def modq(x):
    return x % Q


def center(x):
    """x mod q in [-(q-1)/2, (q-1)/2]."""
    x %= Q
    return x - Q if x > Q // 2 else x


def ntt(a):
    """a(zeta) mod q at each root of x^n + 1."""
    out = []
    for z in ROOTS:
        s = 0
        p = 1
        for i in range(N):
            s += a[i] * p
            p = (p * z) % Q
        out.append(s % Q)
    return out


def intt(A):
    """a_i = (1/n) sum_k A_k zeta_k^(-i) mod q."""
    ninv = pow(N, Q - 2, Q)
    out = []
    for i in range(N):
        s = 0
        for k in range(N):
            s += A[k] * pow(ROOTS[k], (2 * N - i) % (2 * N), Q)
        out.append((s * ninv) % Q)
    return out


def inv_modq(a):
    return pow(a, Q - 2, Q)


def pmul_modq(a, b):
    return [x % Q for x in pmul(a, b)]

# ───────────────────────── SHAKE-based hashing (Algorithm 3) ─────────────────────────


def hash_to_point(data, q=Q, n=N):
    k = (1 << 16) // q
    st = Stream(data)
    c = []
    chunks = []
    while len(c) < n:
        b = st.read(2)
        t = (b[0] << 8) | b[1]           # big-endian, as the spec says
        chunks.append(t)
        if t < k * q:
            c.append(t % q)
    return c, chunks

# ───────────────────────── the sampler (Algorithms 12-15) ─────────────────────────

RCDT = [
    3024686241123004913666, 1564742784480091954050, 636254429462080897535,
    199560484645026482916, 47667343854657281903, 8595902006365044063,
    1163297957344668388, 117656387352093658, 8867391802663976,
    496969357462633, 20680885154299, 638331848991,
    14602316184, 247426747, 3104126, 28824, 198, 1,
]

CEXP = [
    0x00000004741183A3, 0x00000036548CFC06, 0x0000024FDCBF140A, 0x0000171D939DE045,
    0x0000D00CF58F6F84, 0x000680681CF796E3, 0x002D82D8305B0FEA, 0x011111110E066FD0,
    0x0555555555070F00, 0x155555555581FF00, 0x400000000002B400, 0x7FFFFFFFFFFF4800,
    0x8000000000000000,
]

TWO63 = 1 << 63


def base_sampler(rng):
    """Algorithm 12. UniformBits(72) reads 9 bytes as a big-endian integer.
    The spec's Table 3.2 vectors fix the order: big-endian reproduces all 16
    (outputs and byte counts), little-endian only 4. (tprest/falcon.py reads
    little-endian, so its sampler does not reproduce Table 3.2 as given.)"""
    u = int.from_bytes(rng.read(9), "big")
    z0 = 0
    for i in range(18):
        if u < RCDT[i]:
            z0 += 1
    return z0


def approx_exp(x, ccs):
    """Algorithm 13."""
    y = CEXP[0]
    z = int(math.floor(x * 9223372036854775808.0))
    for u in range(1, 13):
        y = CEXP[u] - ((z * y) >> 63)
    z = int(math.floor(ccs * 9223372036854775808.0))
    y = (z * y) >> 63
    return y


def ber_exp(x, ccs, rng):
    """Algorithm 14."""
    s = int(math.floor(x / LN2))
    r = x - s * LN2
    s = min(s, 63)
    z = (2 * approx_exp(r, ccs) - 1) >> s
    i = 64
    while True:
        i -= 8
        w = rng.read(1)[0] - ((z >> i) & 0xFF)
        if not (w == 0 and i > 0):
            break
    return w < 0


def sampler_z(mu, sigma_p, sigma_min, rng):
    """Algorithm 15."""
    fl = math.floor(mu)
    r = mu - fl
    ccs = sigma_min / sigma_p
    while True:
        z0 = base_sampler(rng)
        b = rng.read(1)[0] & 1
        z = b + (2 * b - 1) * z0
        x = (z - r) * (z - r) / (2 * sigma_p * sigma_p) - (z0 * z0) / (2 * SIGMA_MAX * SIGMA_MAX)
        if ber_exp(x, ccs, rng):
            return int(z + fl)

# ───────────────────────── key generation (Algorithms 4-9) ─────────────────────────


def sample_poly(rng):
    """Each coefficient: the sum of KSUM draws of SamplerZ(0, sigma*)."""
    coeffs = []
    draws = []
    for i in range(N):
        d = [sampler_z(0.0, SIGMA_STAR, SIGMA_MIN, rng) for _ in range(KSUM)]
        draws.append(d)
        coeffs.append(sum(d))
    return coeffs, draws


def gamma_check(f, g):
    """(3.28) with exact arithmetic. Returns (||(g,-f)||^2, ||(f~,g~)||^2 as a
    fraction (num, den), passes)."""
    n1 = sqnorm(g) + sqnorm(f)
    d = padd(pmul(f, adj(f)), pmul(g, adj(g)))
    P, D = inv_int(d)
    ft = pmul(adj(f), P)          # f~ = q f* P / D
    gt = pmul(adj(g), P)
    n2_num = Q * Q * (sqnorm(ft) + sqnorm(gt))
    n2_den = D * D
    bound_ok1 = GS_DEN * n1 <= GS_NUM * Q
    bound_ok2 = GS_DEN * n2_num <= GS_NUM * Q * n2_den
    return n1, (n2_num, n2_den), (bound_ok1 and bound_ok2)


def xgcd(a, b):
    """(d, x, y) with a x + b y = d = gcd(a, b) >= 0. Runs on |a|, |b|."""
    r0, r1 = abs(a), abs(b)
    s0, s1 = 1, 0
    t0, t1 = 0, 1
    rows = []
    while r1 != 0:
        qq = r0 // r1
        rows.append((r0, r1, qq))
        r0, r1 = r1, r0 - qq * r1
        s0, s1 = s1, s0 - qq * s1
        t0, t1 = t1, t0 - qq * t1
    x = s0 if a >= 0 else -s0
    y = t0 if b >= 0 else -t0
    return r0, x, y, rows


def reduce(f, g, F, G):
    """Algorithm 7, with the quotient computed exactly."""
    den = padd(pmul(f, adj(f)), pmul(g, adj(g)))
    P, D = inv_int(den)
    passes = []
    while True:
        num = padd(pmul(F, adj(f)), pmul(G, adj(g)))
        NP = pmul(num, P)
        k = [round_div(v, D) for v in NP]
        passes.append({"num": num, "k": k})
        if all(v == 0 for v in k):
            break
        F = psub(F, pmul(k, f))
        G = psub(G, pmul(k, g))
    return F, G, {"den": den, "P": P, "D": D, "passes": passes}


def ntru_solve(f, g, levels):
    """Algorithm 6. levels collects one record per ring size, deepest first."""
    n = len(f)
    if n == 1:
        d, u, y, rows = xgcd(f[0], g[0])   # f u + g y = d, so u f - v g = d with v = -y
        v = -y
        rec = {"n": 1, "f": f, "g": g, "gcd": d, "u": u, "v": v, "rows": rows}
        levels.append(rec)
        if d != 1:
            return None
        F, G = [v * Q], [u * Q]
        rec["F"], rec["G"] = F, G
        return F, G
    fp, gp = field_norm(f), field_norm(g)
    res = ntru_solve(fp, gp, levels)
    if res is None:
        return None
    Fp, Gp = res
    F0 = pmul(at_x2(Fp), at_minus_x(g))
    G0 = pmul(at_x2(Gp), at_minus_x(f))
    F, G, red = reduce(f, g, F0, G0)
    levels.append({"n": n, "f": f, "g": g, "F0": F0, "G0": G0, "F": F, "G": G, "reduce": red})
    return F, G


def gram(f, g, F, G):
    """G = B B* for B = [[g, -f], [G, -F]] (integer polynomials)."""
    g00 = padd(pmul(g, adj(g)), pmul(f, adj(f)))
    g01 = padd(pmul(g, adj(G)), pmul(f, adj(F)))
    g10 = padd(pmul(G, adj(g)), pmul(F, adj(f)))
    g11 = padd(pmul(G, adj(G)), pmul(F, adj(F)))
    return g00, g01, g10, g11


def ffldl(G00, G01, G10, G11):
    """Algorithms 8 and 9 in coefficient form. Returns a node dict:
    {"n", "l", "D00", "D11", "left", "right"}; a leaf is {"n": 1, "v": value}."""
    n = len(G00)
    D00 = G00
    L10 = fdivp(G10, G00)
    D11 = psub(G11, pmul(pmul(L10, adj(L10)), G00))
    node = {"n": n, "l": L10, "D00": D00, "D11": D11, "G": (G00, G01, G10, G11)}
    if n == 2:
        node["left"] = {"n": 1, "v": D00[0]}
        node["right"] = {"n": 1, "v": D11[0]}
        return node
    d00, d01 = split(D00)
    d10, d11 = split(D11)
    node["left"] = ffldl(d00, d01, adj(d01), d00)
    node["right"] = ffldl(d10, d11, adj(d11), d10)
    return node


def leaves(T, out=None):
    """Leaves left to right."""
    if out is None:
        out = []
    if T["n"] == 1:
        out.append(T)
    else:
        leaves(T["left"], out)
        leaves(T["right"], out)
    return out


def normalize(T):
    """Algorithm 4, lines 6-7: leaf.value <- sigma / sqrt(leaf.value)."""
    for lf in leaves(T):
        lf["sigma"] = SIGMA / math.sqrt(lf["v"])


def sk_encode(f, g, F):
    """Section 3.11.5: header 0101nnnn, then f, g, F at 8 bits each (two's complement)."""
    out = bytearray([0x50 | LOGN])
    for poly in (f, g, F):
        for v in poly:
            if not -127 <= v <= 127:
                return None
            out.append(v & 0xFF)
    return bytes(out)


def pk_encode(h):
    """Section 3.11.4: header 0000nnnn, then h at 9 bits each (14 in Falcon-512)."""
    bits = []
    for v in h:
        for j in range(8, -1, -1):
            bits.append((v >> j) & 1)
    return bytes([LOGN]) + bits_to_bytes(bits)


def bits_to_bytes(bits):
    out = bytearray()
    for i in range(0, len(bits), 8):
        b = 0
        for j in range(8):
            b = (b << 1) | (bits[i + j] if i + j < len(bits) else 0)
        out.append(b)
    return bytes(out)


def keygen(seed):
    """Algorithm 4 (with NTRUGen, Algorithm 5). Returns a dict with every
    attempt, the key, the tree and the encodings."""
    rng = Stream(seed)
    attempts = []
    while True:
        f, fd = sample_poly(rng)
        g, gd = sample_poly(rng)
        att = {"f": f, "g": g, "fdraws": fd, "gdraws": gd}
        attempts.append(att)
        nf = ntt(f)
        att["ntt"] = nf
        if 0 in nf:
            att["fail"] = "ntt"
            continue
        n1, n2, ok = gamma_check(f, g)
        att["gamma"] = (n1, n2)
        if not ok:
            att["fail"] = "gamma"
            continue
        levels = []
        res = ntru_solve(f, g, levels)
        att["levels"] = levels
        if res is None:
            att["fail"] = "gcd"
            continue
        F, G = res
        g00, g01, g10, g11 = gram(f, g, F, G)
        fl = lambda p: [float(v) for v in p]
        T = ffldl(fl(g00), fl(g01), fl(g10), fl(g11))
        normalize(T)
        sig = [lf["sigma"] for lf in leaves(T)]
        att["sigmas"] = sig
        if max(sig) > SIGMA_MAX:
            att["fail"] = "sigma"
            continue
        sk = sk_encode(f, g, F)
        if sk is None:
            att["fail"] = "encode"
            continue
        nh = ntt(g)
        hh = [(nh[k] * inv_modq(nf[k])) % Q for k in range(N)]
        h = intt(hh)
        att["fail"] = None
        return {
            "seed": bytes(seed), "attempts": attempts, "bytes_used": rng.pos,
            "f": f, "g": g, "F": F, "G": G, "h": h, "tree": T,
            "gram": (g00, g01, g10, g11), "sk": sk, "pk": pk_encode(h),
        }

# ───────────────────────── signing (Algorithms 10, 11, 17) ─────────────────────────


def ffsampling(t0, t1, T, rng, log):
    """Algorithm 11 in coefficient form. log records every leaf's two samples."""
    n = len(t0)
    if n == 1:
        sp = T["sigma"]
        z0 = sampler_z(t0[0], sp, SIGMA_MIN, rng)
        z1 = sampler_z(t1[0], sp, SIGMA_MIN, rng)
        log.append((t0[0], t1[0], sp, z0, z1))
        return [z0], [z1]
    l = T["l"]
    a, b = split(t1)
    za, zb = ffsampling(a, b, T["right"], rng, log)
    z1 = merge(za, zb)
    t0p = padd(t0, pmul(psub(t1, z1), l))
    a, b = split(t0p)
    za, zb = ffsampling(a, b, T["left"], rng, log)
    z0 = merge(za, zb)
    return z0, z1


def compress(s, slen):
    """Algorithm 17. Returns the bit list, or None for the spec's bottom."""
    bits = []
    for v in s:
        bits.append(1 if v < 0 else 0)
        a = abs(v)
        for j in range(6, -1, -1):
            bits.append((a >> j) & 1)
        bits.extend([0] * (a >> 7))
        bits.append(1)
    if len(bits) > slen:
        return None
    bits.extend([0] * (slen - len(bits)))
    return bits


def decompress(bits, slen):
    """Algorithm 18, with its three uniqueness checks. Returns s or None."""
    if len(bits) != slen:
        return None
    s = []
    pos = 0
    for i in range(N):
        if pos + 8 > slen:
            return None
        sign = bits[pos]
        low = 0
        for j in range(7):
            low = (low << 1) | bits[pos + 1 + j]
        k = 0
        while True:
            if pos + 8 + k >= slen:
                return None
            if bits[pos + 8 + k] != 0:
                break
            k += 1
        v = low + (k << 7)
        if sign == 1 and v == 0:
            return None
        s.append(-v if sign else v)
        pos += 9 + k
    for j in range(pos, slen):
        if bits[j] != 0:
            return None
    return s


def bytes_to_bits(data):
    bits = []
    for b in data:
        for j in range(7, -1, -1):
            bits.append((b >> j) & 1)
    return bits


def sign(key, msg, sseed):
    """Algorithm 10. Returns (signature bytes, details)."""
    rng = Stream(sseed)
    f, g, F, G = key["f"], key["g"], key["F"], key["G"]
    while True:
        r = rng.read(SALT_LEN)
        c, chunks = hash_to_point(r + msg)
        cF = pmul(c, F)
        cf = pmul(c, f)
        t0 = [-cF[i] / Q for i in range(N)]
        t1 = [cf[i] / Q for i in range(N)]
        tries = []
        while True:
            start = rng.pos
            log = []
            z0, z1 = ffsampling(t0, t1, key["tree"], rng, log)
            s1 = psub(c, padd(pmul(z0, g), pmul(z1, G)))
            s2 = padd(pmul(z0, f), pmul(z1, F))
            nrm = sqnorm(s1) + sqnorm(s2)
            tries.append({"z0": z0, "z1": z1, "s1": s1, "s2": s2, "norm": nrm,
                          "log": log, "bytes": (start, rng.pos)})
            if nrm <= BETA2:
                break
        bits = compress(s2, SLEN_BITS)
        if bits is not None:
            break
    sig = bytes([0x30 | LOGN]) + r + bits_to_bytes(bits)
    return sig, {"r": r, "c": c, "chunks": chunks, "t0": t0, "t1": t1, "tries": tries,
                 "s1": s1, "s2": s2, "bytes_used": rng.pos}

# ───────────────────────── verification (Algorithm 16) ─────────────────────────


def verify(h, msg, sig):
    """Returns (accepted, details)."""
    if len(sig) != SBYTELEN or sig[0] != (0x30 | LOGN):
        return False, {"why": "format"}
    r = sig[1:1 + SALT_LEN]
    s2 = decompress(bytes_to_bits(sig[1 + SALT_LEN:]), SLEN_BITS)
    if s2 is None:
        return False, {"why": "decode"}
    c, _ = hash_to_point(r + msg)
    s2h = pmul_modq(s2, h)
    s1 = [center(c[i] - s2h[i]) for i in range(N)]
    nrm = sqnorm(s1) + sqnorm(s2)
    return nrm <= BETA2, {"c": c, "s1": s1, "s2": s2, "norm": nrm}

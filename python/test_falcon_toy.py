"""
Tests for falcon_toy.py.

  python3 test_falcon_toy.py          (NKEYS=150 NFFT=60 by default)

External ground truth: the 16 SamplerZ vectors of the spec's Table 3.2.
Everything else is checked by identities (the NTRU equation, h f = g mod q,
s1 + s2 h = c, the leaf product q^n), by statistics (the mean of ||s||^2
against 2n sigma^2), and by a second implementation of the tree and the
sampler written in FFT form from the spec's pseudocode.
"""

import math
import os
import random
import sys

import falcon_toy as ft

FAILS = []
COUNT = [0]


def check(cond, what):
    COUNT[0] += 1
    if not cond:
        FAILS.append(what)
        if len(FAILS) < 20:
            print("FAIL:", what)


# ── 1. SamplerZ against the specification's Table 3.2 (sigma_min = 1.277833697) ──

KAT = [
    (-91.90471153063714, 1.7037990414754918, "0fc5442ff043d66e91d1eacac64ea5450a22941edc6c", -92),
    (-8.322564895434937, 1.7037990414754918, "f4da0f8d8444d1a77265c2ef6f98bbbb4bee7db8d9b3", -8),
    (-19.096516109216804, 1.7035823083824078, "db47f6d7fb9b19f25c36d6b9334d477a8bc0be68145d", -20),
    (-11.335543982423326, 1.7035823083824078,
     "ae41b4f5209665c74d00dcc1a8168a7bb516b3190cb42c1ded26cd52aed770eca7dd334e0547bcc3c163ce0b", -12),
    (7.9386734193997555, 1.6984647769450156,
     "31054166c1012780c603ae9b833cec73f2f41ca5807cc89c92158834632f9b1555", 8),
    (-28.990850086867255, 1.6984647769450156, "737e9d68a50a06dbbc6477", -30),
    (-9.071257914091655, 1.6980782114808988, "a98ddd14bf0bf22061d632", -10),
    (-43.88754568839566, 1.6980782114808988, "3cbf6818a68f7ab9991514", -41),
    (-58.17435547946095, 1.7010983419195522, "6f8633f5bfa5d26848668e3d5ddd46958e97630410587c", -61),
    (-43.58664906684732, 1.7010983419195522, "272bc6c25f5c5ee53f83c43a361fbc7cc91dc783e20a", -46),
    (-34.70565203313315, 1.7009387219711465, "45443c59574c2c3b07e2e1d9071e6d133dbe32754b0a", -34),
    (-44.36009577368896, 1.7009387219711465,
     "6ac116ed60c258e2cbaeab728c4823e6da36e18d08da5d0cc104e21cc7fd1f5ca8d9dbb675266c928448059e", -44),
    (-21.783037079346236, 1.6958406126012802, "68163bc1e2cbf3e18e7426", -23),
    (-39.68827784633828, 1.6958406126012802, "d6a1b51d76222a705a0259", -40),
    (-18.488607061056847, 1.6955259305261838, "f0523bfaa8a394bf4ea5c10f842366fde286d6a30803", -22),
    (-48.39610939101591, 1.6955259305261838, "87bd87e63374cee62127fc6931104aab64f136a0485b", -50),
]


def test_samplerz_kat():
    for mu, sp, hx, want in KAT:
        rb = ft.Bytes(bytes.fromhex(hx))
        got = ft.sampler_z(mu, sp, 1.277833697, rb)
        check(got == want, "KAT samplerz mu=%r got %r want %r" % (mu, got, want))
        check(rb.pos == len(rb.buf), "KAT samplerz mu=%r used %d of %d bytes" % (mu, rb.pos, len(rb.buf)))


# ── 2. parameters ──

def test_params():
    check(ft.ROOTS == [2, 8, 32, 128, 255, 249, 225, 129], "roots of x^8+1 mod 257")
    for z in ft.ROOTS:
        check(pow(z, 8, 257) == 256, "root %d" % z)
    check(abs(ft.SIGMA - 21.5236) < 1e-3, "sigma %r" % ft.SIGMA)
    check(ft.BETA2 == math.floor((1.1 * ft.SIGMA * 4) ** 2), "beta2")
    check(ft.SBYTELEN == 50, "sbytelen")
    # sigma_min from (2.13) with eps = 1/sqrt(2^64 * 2)
    eps = 1 / math.sqrt(2 ** 64 * 2)
    smin = (1 / math.pi) * math.sqrt(math.log(4 * 8 * (1 + 1 / eps)) / 2)
    check(abs(smin - ft.SIGMA_MIN) < 1e-12, "sigma_min formula %r" % smin)
    check(ft.SIGMA_MIN <= ft.SIGMA_STAR <= ft.SIGMA_MAX, "sigma* in range")


# ── 3. ring arithmetic ──

def test_ring():
    rnd = random.Random(1)
    for _ in range(300):
        a = [rnd.randint(-50, 50) for _ in range(8)]
        b = [rnd.randint(-50, 50) for _ in range(8)]
        # NTT is a ring homomorphism
        na, nb = ft.ntt(a), ft.ntt(b)
        check(ft.ntt(ft.pmul(a, b)) == [(na[k] * nb[k]) % 257 for k in range(8)], "ntt mul")
        check(ft.intt(na) == [x % 257 for x in a], "intt")
        # exact inverse
        d = ft.padd(ft.pmul(a, ft.adj(a)), ft.pmul(b, ft.adj(b)))
        if any(d):
            P, D = ft.inv_int(d)
            check(ft.pmul(d, P) == [D] + [0] * 7, "inv_int")
            fi = ft.finv([float(x) for x in d])
            pr = ft.pmul([float(x) for x in d], fi)
            check(abs(pr[0] - 1) < 1e-9 and max(abs(x) for x in pr[1:]) < 1e-9, "finv")
        # field norm: N(a)(x^2) = a(x) a(-x)
        lhs = ft.at_x2(ft.field_norm(a))
        rhs = ft.pmul(a, ft.at_minus_x(a))
        check(lhs == rhs, "field norm")


# ── 4. end to end ──

def test_end_to_end(nkeys):
    rnd = random.Random(7)
    fails = {"ntt": 0, "gamma": 0, "gcd": 0, "sigma": 0, "encode": 0}
    tries_total = 0
    signs = 0
    norm_sum = 0.0
    maxF = 0
    for kix in range(nkeys):
        seed = bytes(rnd.getrandbits(8) for _ in range(8))
        K = ft.keygen(seed)
        for a in K["attempts"][:-1]:
            fails[a["fail"]] += 1
        f, g, F, G, h = K["f"], K["g"], K["F"], K["G"], K["h"]
        check(ft.psub(ft.pmul(f, G), ft.pmul(g, F)) == [257] + [0] * 7, "NTRU equation")
        check(ft.pmul_modq(h, f) == [x % 257 for x in g], "h f = g mod q")
        # G = (q + g F)/f mod q (3.35)
        nf = ft.ntt(f)
        num = ft.ntt(ft.padd([257] + [0] * 7, ft.pmul(g, F)))
        Gq = ft.intt([(num[k] * ft.inv_modq(nf[k])) % 257 for k in range(8)])
        check([ft.center(x) for x in Gq] == G, "G recomputed")
        maxF = max(maxF, max(abs(x) for x in F), max(abs(x) for x in G))
        # tree: product of leaves = q^(2n)
        lv = [lf["v"] for lf in ft.leaves(K["tree"])]
        lp = sum(math.log(v) for v in lv)
        check(abs(lp - 8 * math.log(257)) < 1e-6, "leaf product = q^n (each leaf serves two samples)")
        for lf in ft.leaves(K["tree"]):
            check(ft.SIGMA_MIN - 1e-12 <= lf["sigma"] <= ft.SIGMA_MAX, "sigma' range")
        for m in range(3):
            msg = ("message %d for key %d" % (m, kix)).encode()
            sseed = bytes(rnd.getrandbits(8) for _ in range(8))
            sig, det = ft.sign(K, msg, sseed)
            signs += 1
            tries_total += len(det["tries"])
            for tr in det["tries"]:
                norm_sum += tr["norm"]
            check(len(sig) == ft.SBYTELEN, "sig length")
            ok, vd = ft.verify(h, msg, sig)
            check(ok, "verify genuine")
            check(vd["s1"] == det["s1"], "verifier s1 = signer s1")
            check(ft.verify(h, msg + b"!", sig)[0] is False, "altered message rejected")
            bad = bytearray(sig)
            bad[41] ^= 0x01   # low bit of s2[0]'s magnitude field region
            check(ft.verify(h, msg, bytes(bad))[0] is False, "altered signature rejected")
            # s1 + s2 h = c mod q
            s2h = ft.pmul_modq(det["s2"], h)
            check([(det["s1"][i] + s2h[i]) % 257 for i in range(8)] == det["c"], "s1 + s2 h = c")
            # ffSampling output really is close to t: (t - z) B = s
            z0, z1 = det["tries"][-1]["z0"], det["tries"][-1]["z1"]
            t0, t1 = det["t0"], det["t1"]
            e0 = [t0[i] - z0[i] for i in range(8)]
            e1 = [t1[i] - z1[i] for i in range(8)]
            s1f = ft.padd(ft.pmul(e0, [float(x) for x in g]), ft.pmul(e1, [float(x) for x in G]))
            s2f = ft.pneg(ft.padd(ft.pmul(e0, [float(x) for x in f]), ft.pmul(e1, [float(x) for x in F])))
            check(max(abs(s1f[i] - det["s1"][i]) for i in range(8)) < 1e-6, "(t-z)B first half")
            check(max(abs(s2f[i] - det["s2"][i]) for i in range(8)) < 1e-6, "(t-z)B second half")
    mean = norm_sum / tries_total
    print("keys %d, restarts %r, signatures %d, tries %d, mean ||s||^2 %.1f (2n sigma^2 = %.1f), max |F|,|G| %d"
          % (nkeys, fails, signs, tries_total, mean, 16 * ft.SIGMA ** 2, maxF))
    check(abs(mean / (16 * ft.SIGMA ** 2) - 1) < 0.05, "signature norm matches 2n sigma^2")


# ── 5. a second, FFT-domain implementation of Algorithms 1, 2, 8, 9, 11 ──
#
# Written from the spec's FFT-form pseudocode, independently of the
# coefficient-form code in falcon_toy.py. A polynomial of degree n is the
# list of its values at the roots of x^n + 1, ordered so that positions
# 2i and 2i+1 hold a root and its negative, and both square to root i of
# x^(n/2) + 1. Agreement of the two implementations checks every convention
# the coefficient form relies on: split/merge as even/odd coefficients, the
# adjoint, and the negacyclic product standing in for the pointwise one.

import cmath


def roots(n):
    if n == 1:
        return [complex(-1, 0)]
    out = []
    for z in roots(n // 2):
        w = cmath.sqrt(z)
        out += [w, -w]
    return out


def fft(a):
    return [sum(a[i] * z ** i for i in range(len(a))) for z in roots(len(a))]


def ifft(A):
    n = len(A)
    R = roots(n)
    return [(sum(A[k] * R[k] ** (-i) for k in range(n)) / n).real for i in range(n)]


def splitfft(A):                      # Algorithm 1
    n = len(A)
    R = roots(n)
    f0 = [(A[2 * i] + A[2 * i + 1]) / 2 for i in range(n // 2)]
    f1 = [(A[2 * i] - A[2 * i + 1]) / (2 * R[2 * i]) for i in range(n // 2)]
    return f0, f1


def mergefft(A0, A1):                 # Algorithm 2
    n = 2 * len(A0)
    R = roots(n)
    out = [0] * n
    for i in range(n // 2):
        out[2 * i] = A0[i] + R[2 * i] * A1[i]
        out[2 * i + 1] = A0[i] - R[2 * i] * A1[i]
    return out


def ffldl_fft(G):                     # Algorithms 8 and 9
    (G00, G01), (G10, G11) = G
    n = len(G00)
    D00 = G00
    L10 = [G10[i] / G00[i] for i in range(n)]
    D11 = [G11[i] - L10[i] * L10[i].conjugate() * G00[i] for i in range(n)]
    if n == 2:
        return [L10, [D00[0].real], [D11[0].real]]
    d00, d01 = splitfft(D00)
    d10, d11 = splitfft(D11)
    G0 = [[d00, d01], [[x.conjugate() for x in d01], d00]]
    G1 = [[d10, d11], [[x.conjugate() for x in d11], d10]]
    return [L10, ffldl_fft(G0), ffldl_fft(G1)]


def fleaves(T, out):
    if len(T) == 3:
        fleaves(T[1], out)
        fleaves(T[2], out)
    else:
        out.append(T)
    return out


def ffsampling_fft(t, T, rng):        # Algorithm 11
    t0, t1 = t
    if len(t0) == 1:
        sp = T[0]
        return [[ft.sampler_z(t0[0].real, sp, ft.SIGMA_MIN, rng)],
                [ft.sampler_z(t1[0].real, sp, ft.SIGMA_MIN, rng)]]
    l, T0, T1 = T
    z1 = mergefft(*[[complex(v) for v in p] for p in ffsampling_fft(splitfft(t1), T1, rng)])
    t0b = [t0[i] + (t1[i] - z1[i]) * l[i] for i in range(len(t0))]
    z0 = mergefft(*[[complex(v) for v in p] for p in ffsampling_fft(splitfft(t0b), T0, rng)])
    return [z0, z1]


def test_fft_domain(nkeys):
    rnd = random.Random(11)
    # the FFT really is evaluation at the roots, and split/merge invert each other
    for _ in range(50):
        a = [rnd.uniform(-9, 9) for _ in range(8)]
        A = fft(a)
        check(max(abs(x - y) for x, y in zip(ifft(A), a)) < 1e-9, "ifft(fft)")
        a0, a1 = ft.split(a)
        S0, S1 = splitfft(A)
        check(max(abs(x - y) for x, y in zip(S0, fft(a0))) < 1e-9, "splitfft = fft of even part")
        check(max(abs(x - y) for x, y in zip(S1, fft(a1))) < 1e-9, "splitfft = fft of odd part")
        b = [rnd.uniform(-9, 9) for _ in range(8)]
        P = fft(ft.pmul(a, b))
        B = fft(b)
        check(max(abs(P[i] - A[i] * B[i]) for i in range(8)) < 1e-9, "negacyclic product = pointwise")
        Aa = fft(ft.adj(a))
        check(max(abs(Aa[i] - A[i].conjugate()) for i in range(8)) < 1e-9, "adjoint = conjugate")
    agree = 0
    total = 0
    for kix in range(nkeys):
        seed = bytes(rnd.getrandbits(8) for _ in range(8))
        K = ft.keygen(seed)
        Gf = [[fft([float(v) for v in K["gram"][0]]), fft([float(v) for v in K["gram"][1]])],
              [fft([float(v) for v in K["gram"][2]]), fft([float(v) for v in K["gram"][3]])]]
        Tf = ffldl_fft(Gf)
        for lf in fleaves(Tf, []):
            lf[0] = ft.SIGMA / math.sqrt(lf[0])
        mine = [lf["sigma"] for lf in ft.leaves(K["tree"])]
        theirs = [lf[0] for lf in fleaves(Tf, [])]
        check(max(abs(mine[i] - theirs[i]) for i in range(8)) < 1e-9, "tree leaves, FFT vs coefficient form")
        lr = ifft(Tf[0])
        check(max(abs(lr[i] - K["tree"]["l"][i]) for i in range(8)) < 1e-9, "root L10, FFT vs coefficient form")
        for m in range(4):
            msg = ("x%d" % m).encode()
            sseed = bytes(rnd.getrandbits(8) for _ in range(8))
            _, det = ft.sign(K, msg, sseed)
            tr = det["tries"][0]
            st = ft.Stream(sseed)
            st.pos = tr["bytes"][0]
            zf = ffsampling_fft([fft(det["t0"]), fft(det["t1"])], Tf, st)
            z0 = [int(round(v)) for v in ifft(zf[0])]
            z1 = [int(round(v)) for v in ifft(zf[1])]
            total += 1
            agree += (z0 == tr["z0"] and z1 == tr["z1"] and st.pos == tr["bytes"][1])
    print("ffSampling, FFT form vs coefficient form: %d / %d runs identical (every sample, every byte)" % (agree, total))
    check(agree == total, "ffSampling FFT vs coefficient form")


# ── 6. encoding ──

def test_encoding():
    rnd = random.Random(5)
    # a hand-worked coefficient: -3 -> sign 1, low 7 bits 0000011, high 0 -> "1"
    check(ft.compress([-3] + [0] * 7, 72)[:9] == [1, 0, 0, 0, 0, 0, 1, 1, 1], "compress -3")
    check(ft.compress([200] + [0] * 7, 80)[:10] == [0, 1, 0, 0, 1, 0, 0, 0, 0, 1], "compress 200 (unary 01)")
    for _ in range(3000):
        s = [max(-127, min(127, int(rnd.gauss(0, 30)))) for _ in range(8)]
        bits = ft.compress(s, 72)
        check(bits is not None and ft.decompress(bits, 72) == s, "compress round trip")
    neg0 = [1, 0, 0, 0, 0, 0, 0, 0, 1] + [0] * 63
    check(ft.decompress(neg0, 72) is None, "-0 is not a valid encoding")
    bits = ft.compress([1] * 8, 72)
    check(ft.decompress(bits + [0], 72) is None, "wrong length rejected")
    longer = ft.compress([1] * 8, 80)
    longer[-1] = 1
    check(ft.decompress(longer, 80) is None, "non-zero padding rejected")


if __name__ == "__main__":
    test_samplerz_kat()
    test_params()
    test_ring()
    test_encoding()
    test_end_to_end(int(os.environ.get("NKEYS", "150")))
    test_fft_domain(int(os.environ.get("NFFT", "60")))
    print("%d checks, %d failed" % (COUNT[0], len(FAILS)))
    sys.exit(1 if FAILS else 0)

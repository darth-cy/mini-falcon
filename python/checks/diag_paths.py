import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import falcon_toy as ft, random, math, sys
mode = sys.argv[1]; rnd = random.Random(int(sys.argv[2]))
W = 16 * ft.SIGMA ** 2
keys = [ft.keygen(bytes(rnd.getrandbits(8) for _ in range(8))) for _ in range(20)]
glob = ft.Stream(b"global " + sys.argv[2].encode())
tot = 0.0; cnt = 0
for K in keys:
    f, g, F, G = K["f"], K["g"], K["F"], K["G"]
    for i in range(300):
        if mode == "fresh":       # uniform c, fresh stream per sample (skip 40 bytes like a salt)
            c = [rnd.randrange(257) for _ in range(8)]
            st = ft.Stream(bytes(rnd.getrandbits(8) for _ in range(8))); st.read(40)
        elif mode == "hash":      # hashed c, one global stream
            c, _ = ft.hash_to_point(bytes(rnd.getrandbits(8) for _ in range(40)) + b"m")
            st = glob
        else:                     # uniform c, global stream
            c = [rnd.randrange(257) for _ in range(8)]; st = glob
        cF = ft.pmul(c, F); cf = ft.pmul(c, f)
        t0 = [-cF[j] / 257 for j in range(8)]; t1 = [cf[j] / 257 for j in range(8)]
        z0, z1 = ft.ffsampling(t0, t1, K["tree"], st, [])
        s1 = ft.psub(c, ft.padd(ft.pmul(z0, g), ft.pmul(z1, G))); s2 = ft.padd(ft.pmul(z0, f), ft.pmul(z1, F))
        tot += ft.sqnorm(s1) + ft.sqnorm(s2); cnt += 1
print("%-6s seed %s: n %d ratio %.4f z %+.2f" % (mode, sys.argv[2], cnt, tot / cnt / W, (tot / cnt - W) / (2621 / math.sqrt(cnt))))

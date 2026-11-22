import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
"""Mean of ||s||^2 over many signing tries against 2n sigma^2 (should agree)."""
import falcon_toy as ft, random, math
rnd = random.Random(2026)
tot = 0.0; sq = 0.0; cnt = 0
for k in range(20):
    K = ft.keygen(bytes(rnd.getrandbits(8) for _ in range(8)))
    for m in range(200):
        _, det = ft.sign(K, b"m%d" % m, bytes(rnd.getrandbits(8) for _ in range(8)))
        for tr in det["tries"]:
            tot += tr["norm"]; sq += tr["norm"] ** 2; cnt += 1
mean = tot / cnt; sd = math.sqrt(sq / cnt - mean * mean)
want = 16 * ft.SIGMA ** 2
print("tries %d  mean %.1f  want %.1f  ratio %.4f  z-score %.2f" % (cnt, mean, want, mean / want, (mean - want) / (sd / math.sqrt(cnt))))

import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import falcon_toy as ft, random, sys
rnd = random.Random(int(sys.argv[1])); tot = 0.0; cnt = 0
for k in range(8):
    K = ft.keygen(bytes(rnd.getrandbits(8) for _ in range(8)))
    for m in range(250):
        _, det = ft.sign(K, b"big %d %d" % (k, m), bytes(rnd.getrandbits(8) for _ in range(8)))
        for tr in det["tries"]:
            tot += tr["norm"]; cnt += 1
print(cnt, tot)

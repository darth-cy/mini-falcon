import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import falcon_toy as ft, random, math, sys
rnd = random.Random(int(sys.argv[1]))
W = 16 * ft.SIGMA ** 2
tot = 0.0; cnt = 0; ftot = 0.0; fcnt = 0
for k in range(25):
    K = ft.keygen(bytes(rnd.getrandbits(8) for _ in range(8)))
    for m in range(160):
        _, det = ft.sign(K, b"msg %d %d" % (k, m), bytes(rnd.getrandbits(8) for _ in range(8)))
        for j, tr in enumerate(det["tries"]):
            tot += tr["norm"]; cnt += 1
            if j == 0: ftot += tr["norm"]; fcnt += 1
sd = 2621.0
print("seed %s: all tries %d ratio %.4f z %.2f | first tries %d ratio %.4f z %.2f" % (sys.argv[1], cnt, tot/cnt/W, (tot/cnt-W)/(sd/math.sqrt(cnt)), fcnt, ftot/fcnt/W, (ftot/fcnt-W)/(sd/math.sqrt(fcnt))))

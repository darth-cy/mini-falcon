import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import falcon_toy as ft, random, math
rnd = random.Random(5)
st = ft.Stream(b"variance test")
for sp in (1.15, 1.35, 1.57, 1.8):
    acc = 0.0; acc1 = 0.0; n = 40000
    for i in range(n):
        mu = rnd.uniform(-20, 20)
        z = ft.sampler_z(mu, sp, ft.SIGMA_MIN, st)
        acc += (z - mu) ** 2; acc1 += (z - mu)
    v = acc / n
    print("sigma' %.2f  E[(z-mu)^2]/sigma'^2 = %.4f   (sd of estimate ~ %.4f)  mean %.4f" % (sp, v / sp**2, math.sqrt(2.0/n), acc1/n))

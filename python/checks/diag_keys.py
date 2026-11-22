import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import falcon_toy as ft, random, math
rnd = random.Random(2026)
keys=[ft.keygen(bytes(rnd.getrandbits(8) for _ in range(8))) for _ in range(20)]
W=16*ft.SIGMA**2
st=ft.Stream(b"per-key")
allr=[]
for K in keys:
    f,g,F,G=K["f"],K["g"],K["F"],K["G"]
    acc=0.0; n=1500
    for i in range(n):
        c=[rnd.randrange(257) for _ in range(8)]
        cF=ft.pmul(c,F); cf=ft.pmul(c,f); t0=[-x/257 for x in cF]; t1=[x/257 for x in cf]
        z0,z1=ft.ffsampling(t0,t1,K["tree"],st,[])
        s1=ft.psub(c,ft.padd(ft.pmul(z0,g),ft.pmul(z1,G))); s2=ft.padd(ft.pmul(z0,f),ft.pmul(z1,F))
        acc+=ft.sqnorm(s1)+ft.sqnorm(s2)
    r=acc/n/W; allr.append(r)
print("per-key ratios:", " ".join("%.3f"%r for r in allr))
print("mean %.4f  (sd of one key ~%.4f, of mean ~%.4f)" % (sum(allr)/len(allr), math.sqrt(2/16/1500), math.sqrt(2/16/1500/20)))

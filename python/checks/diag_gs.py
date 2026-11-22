import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import falcon_toy as ft, random, math
from fractions import Fraction as Fr
K = ft.keygen(b"diag-key")
f,g,F,G = K["f"],K["g"],K["F"],K["G"]
def rot(p,i):  # x^i * p, negacyclic
    r=[0]*8
    for j in range(8):
        k=i+j
        if k<8: r[k]+=p[j]
        else: r[k-8]-=p[j]
    return r
rows={}
for i in range(8):
    rows[("z0",i)] = rot(g,i)+rot(ft.pneg(f),i)
    rows[("z1",i)] = rot(G,i)+rot(ft.pneg(F),i)
# slot labels per leaf, as in ffSampling
def slots(n,l0,l1,path,out):
    if n==1: out.append((path,l0[0],l1[0])); return
    a,b=l1[0::2],l1[1::2]; slots(n//2,a,b,path+"1",out)
    c,d=l0[0::2],l0[1::2]; slots(n//2,c,d,path+"0",out)
order=[]; slots(8,[("z0",i) for i in range(8)],[("z1",i) for i in range(8)],"",order)
samp=[]
for path,a,b in order: samp += [(path,a),(path,b)]
gs_order=[x for x in reversed(samp)]     # Klein samples last GS index first
# exact Gram-Schmidt in that order
vecs=[[Fr(v) for v in rows[lbl]] for _,lbl in gs_order]
ortho=[]; norms=[]
for v in vecs:
    w=v[:]
    for u,nu in zip(ortho,norms):
        mu=sum(a*b for a,b in zip(w,u))/nu
        w=[a-mu*b for a,b in zip(w,u)]
    ortho.append(w); norms.append(sum(a*a for a in w))
leafv={}
def walk(T,p=""):
    if T["n"]==1: leafv[p]=T["v"]; return
    walk(T["left"],p+"0"); walk(T["right"],p+"1")
walk(K["tree"])
mx=0
for (path,lbl),nv in zip(gs_order,norms):
    mx=max(mx,abs(float(nv)-leafv[path]))
print("max |GS norm^2 - leaf| over 16 directions:", mx)
print("sum over 16 GS directions of sigma^2 =", 16*ft.SIGMA**2)
# Monte Carlo for this key and one fixed target
st=ft.Stream(b"mc"); c=[ (37*i+11)%257 for i in range(8)]
cF=ft.pmul(c,F); cf=ft.pmul(c,f); t0=[-x/257 for x in cF]; t1=[x/257 for x in cf]
acc=0.0; n=6000
for _ in range(n):
    z0,z1=ft.ffsampling(t0,t1,K["tree"],st,[])
    s1=ft.psub(c,ft.padd(ft.pmul(z0,g),ft.pmul(z1,G))); s2=ft.padd(ft.pmul(z0,f),ft.pmul(z1,F))
    acc+=ft.sqnorm(s1)+ft.sqnorm(s2)
print("fixed key & target: mean ||s||^2 / 2n sigma^2 = %.4f  (sd ~ %.4f)" % (acc/n/(16*ft.SIGMA**2), math.sqrt(2/16/n)))

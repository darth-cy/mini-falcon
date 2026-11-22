"""Writes ../js/vectors.json: keys, trees, every sampled integer and the
signature bytes for a set of seeds. The JavaScript core must match it exactly
(floats included: Python's repr round-trips doubles, JSON.parse reads them back)."""
import json, random
import falcon_toy as ft

def tree_json(T):
    if T["n"] == 1:
        return {"v": T["v"], "sigma": T["sigma"]}
    return {"l": T["l"], "left": tree_json(T["left"]), "right": tree_json(T["right"])}

rnd = random.Random(424242)
out = {"params": {"SIGMA": ft.SIGMA, "SIGMA_STAR": ft.SIGMA_STAR, "SIGMA_FG": ft.SIGMA_FG,
                  "BETA2": ft.BETA2, "SBYTELEN": ft.SBYTELEN}, "keys": [], "shake": []}
for L in [0, 1, 2, 3, 40, 135, 136, 137, 271, 272, 273, 500]:
    data = bytes(rnd.getrandbits(8) for _ in range(L))
    out["shake"].append({"in": data.hex(), "out": ft.Stream(data).read(700).hex()})
for k in range(int(__import__("os").environ.get("NV", "40"))):
    seed = bytes(rnd.getrandbits(8) for _ in range(8))
    K = ft.keygen(seed)
    rec = {"seed": seed.hex(), "f": K["f"], "g": K["g"], "F": K["F"], "G": K["G"], "h": K["h"],
           "sk": K["sk"].hex(), "pk": K["pk"].hex(), "bytes_used": K["bytes_used"],
           "fails": [a["fail"] for a in K["attempts"]], "tree": tree_json(K["tree"]), "sigs": []}
    for m in range(3):
        msg = ("Message %d, key %d." % (m, k)).encode()
        sseed = bytes(rnd.getrandbits(8) for _ in range(8))
        sig, det = ft.sign(K, msg, sseed)
        ok, vd = ft.verify(K["h"], msg, sig)
        rec["sigs"].append({"msg": msg.hex(), "sseed": sseed.hex(), "sig": sig.hex(), "ok": ok,
                            "c": det["c"], "t0": det["t0"], "t1": det["t1"],
                            "tries": [{"z0": t["z0"], "z1": t["z1"], "norm": t["norm"],
                                       "log": [list(x) for x in t["log"]]} for t in det["tries"]],
                            "s1": det["s1"], "s2": det["s2"], "bytes_used": det["bytes_used"],
                            "ok_altmsg": ft.verify(K["h"], msg + b"!", sig)[0]})
    out["keys"].append(rec)
json.dump(out, open("../js/vectors.json", "w"))
print("wrote", len(out["keys"]), "keys")

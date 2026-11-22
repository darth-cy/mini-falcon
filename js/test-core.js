/* Differential test: the JavaScript engine against the Python reference.

     node js/test-core.js [page.html]

   With a path, the engine is the <script> extracted from the built page, so
   the tested code is the shipped code. Without one, app/10-core.js is used.
   Every value must match exactly: integers, bytes, and every float (Python's
   repr round-trips doubles; JSON.parse reads them back bit for bit). */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function loadEngine(page) {
  let src;
  if (page) {
    const html = fs.readFileSync(page, "utf8");
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    src = scripts[scripts.length - 1];
  } else {
    src = fs.readFileSync(path.join(__dirname, "..", "app", "10-core.js"), "utf8") + "\nmodule.exports = { FALCON: FALCON };";
  }
  const sandbox = { module: { exports: {} }, console: console, TextEncoder: TextEncoder };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: page || "10-core.js" });
  return sandbox.module.exports.FALCON;
}

const F = loadEngine(process.argv[2]);
const V = JSON.parse(fs.readFileSync(path.join(__dirname, "vectors.json"), "utf8"));
let checks = 0, fails = 0;
function eq(a, b, what) {
  checks++;
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa !== sb) { fails++; if (fails < 15) console.log("FAIL", what, "\n  js:", sa.slice(0, 300), "\n  py:", sb.slice(0, 300)); }
}
const hex = (a) => Array.from(a).map((b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (s) => { const out = []; for (let i = 0; i < s.length; i += 2) out.push(parseInt(s.slice(i, i + 2), 16)); return out; };

eq(F.SIGMA, V.params.SIGMA, "SIGMA");
eq(F.SIGMA_STAR, V.params.SIGMA_STAR, "SIGMA_STAR");
eq(F.SIGMA_FG, V.params.SIGMA_FG, "SIGMA_FG");
eq(F.BETA2, V.params.BETA2, "BETA2");
eq(F.SBYTELEN, V.params.SBYTELEN, "SBYTELEN");
for (const s of V.shake) eq(hex(new F.Stream(unhex(s.in)).read(700)), s.out, "SHAKE-256 of " + s.in.length / 2 + " bytes");

function treeJson(T) {
  if (T.n === 1) return { v: T.v, sigma: T.sigma };
  return { l: T.l, left: treeJson(T.left), right: treeJson(T.right) };
}
const t0 = Date.now();
V.keys.forEach((k, ki) => {
  const K = F.keygen(unhex(k.seed));
  eq([K.f, K.g, K.F, K.G, K.h], [k.f, k.g, k.F, k.G, k.h], "key " + ki);
  eq([hex(K.sk), hex(K.pk), K.bytesUsed], [k.sk, k.pk, k.bytes_used], "encodings " + ki);
  eq(K.attempts.map((a) => a.fail), k.fails, "attempt outcomes " + ki);
  eq(treeJson(K.tree), k.tree, "Falcon tree " + ki);
  k.sigs.forEach((s, si) => {
    const S = F.sign(K, unhex(s.msg), unhex(s.sseed));
    eq(hex(S.sig), s.sig, "signature " + ki + "." + si);
    eq([S.c, S.t0, S.t1, S.s1, S.s2, S.bytesUsed], [s.c, s.t0, s.t1, s.s1, s.s2, s.bytes_used], "signing values " + ki + "." + si);
    eq(S.tries.map((t) => ({ z0: t.z0, z1: t.z1, norm: t.norm,
      log: t.ev.filter((e) => e.type === "leaf").map((e) => [e.mu0, e.mu1, e.sigma, e.z0, e.z1]) })),
    s.tries, "every sample " + ki + "." + si);
    const v = F.verify(K.h, unhex(s.msg), S.sig);
    eq(v.accept, s.ok, "verify " + ki + "." + si);
    eq(F.verify(K.h, unhex(s.msg).concat([33]), S.sig).accept, s.ok_altmsg, "altered message " + ki + "." + si);
  });
});
console.log(checks + " checks, " + fails + " failed (" + V.keys.length + " keys, " + (Date.now() - t0) + " ms)");
process.exit(fails ? 1 : 0);

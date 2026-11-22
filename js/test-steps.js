/* Builds the walk for many seeds and every verifier mode from the shipped
   page's script, and checks the structural facts the UI relies on. */
"use strict";
const fs = require("fs"), vm = require("vm");
const page = process.argv[2];
const html = fs.readFileSync(page, "utf8");
const src = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).pop();
const sb = { module: { exports: {} }, console, TextEncoder, TextDecoder };
vm.createContext(sb);
vm.runInContext(src, sb);
const { FALCON: F, buildSteps, KEYSTONES } = sb.module.exports;
let checks = 0, fails = 0;
const ok = (c, w) => { checks++; if (!c) { fails++; if (fails < 20) console.log("FAIL", w); } };
const t0 = Date.now(), counts = {};
for (let s = 0; s < 60; s++) {
  const ks = [1, 2, 3, 4, 5, 6, s >> 8, s & 255], ss = [9, 8, 7, 6, 5, 4, 3, s];
  for (const mode of F.MODES) {
    const R = F.run(ks, ss, F.utf8("Message " + s), mode);
    const S = buildSteps(R);
    counts[S.length] = (counts[S.length] || 0) + 1;
    ok(new Set(S.map((x) => x.id)).size === S.length, "unique ids");
    ok(S.filter((x) => x.group === "samp").length === 15, "15 sampling steps");
    ok(S.every((x) => x.title && x.narr && x.view && x.view.type), "every step has content");
    const V = S[S.length - 1];
    ok(V.id === "verdict" && V.verdict === R.V.accept, "verdict step matches the verifier");
    if (mode === "genuine") ok(R.V.accept, "genuine accepted, seed " + s);
    else if (R.V.accept) { counts["tampered accepted: " + mode] = (counts["tampered accepted: " + mode] || 0) + 1; ok(/toy/.test(V.narr), "accepted tampering is explained"); }
    ok(KEYSTONES.every((k) => S.some((x) => x.key.indexOf(k.id) >= 0) || (k.id === "verify" && !R.V.s2)), "every cornerstone established somewhere");
    const last = S.find((x) => x.id === "leaf000");
    ok(last && last.zKnown.every(Boolean), "z fully sampled by the last leaf");
    ok(S.every((x) => !/undefined|NaN/.test(x.narr + x.title + x.sub)), "no undefined/NaN in prose: " + S.map((x) => x.narr).find((n) => /undefined|NaN/.test(n)));
  }
}
console.log(checks + " checks, " + fails + " failed; step counts " + JSON.stringify(counts) + "; " + (Date.now() - t0) + " ms");
process.exit(fails ? 1 : 0);

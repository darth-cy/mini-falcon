/* Click-driven probe of the shipped page.
     node qa/probe.js [url]
   At each viewport: walk every step in every verifier mode, click every
   picker and tree node, and sweep the DOM for page overflow, clipped or
   ellipsis-truncated text, content hanging out of an overflow:hidden box, and
   lowercase symbols rendered inside text-transform:uppercase labels. Console
   errors (the UI reports any derivation mismatch that way) fail the run. */
"use strict";
const { launch } = require("./cdp");
const URL = process.argv[2] || "http://localhost:8080/utilities/falcon-signature-visualizer.html";
const VIEWPORTS = [[1920, 1080], [1440, 900], [1366, 768], [1280, 800], [1100, 820], [1024, 640]];

function inPage(modeList) {
  const U = window.__FALCON_UI, out = { issues: {}, titles: new Set(), steps: 0, picks: 0, work: [] };
  const add = (k) => { out.issues[k] = (out.issues[k] || 0) + 1; };
  const desc = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : "") + " «" + (el.textContent || "").trim().slice(0, 40) + "»";
  function sweep(tag) {
    const de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1) add(tag + " page overflows: " + de.scrollWidth + " > " + de.clientWidth);
    const all = document.querySelectorAll(".app *, .drawer.open *");
    for (const el of all) {
      if (el.closest("svg") && el.tagName !== "svg") continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1) add(tag + " ellipsis: " + desc(el));
      if ((cs.overflowX === "hidden" || cs.overflowX === "clip") && cs.whiteSpace.indexOf("nowrap") >= 0 && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) add(tag + " clipped text: " + desc(el));
      // hanging out of an overflow:hidden ancestor with no scroller in between
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (ps.overflowX === "auto" || ps.overflowX === "scroll") break;
        if (ps.overflowX === "hidden" || ps.overflowX === "clip") {
          const pr = p.getBoundingClientRect();
          if (r.right > pr.right + 1.5 && r.left < pr.right) add(tag + " overhang: " + desc(el) + " in " + desc(p));
          break;
        }
      }
      // lowercase symbols inside uppercase labels
      if (cs.textTransform === "uppercase" && !el.closest(".sym")) {
        for (const n of el.childNodes) {
          if (n.nodeType === 3) {
            const t = n.textContent;
            if (/[α-ω]|[a-z](?=[₀-₉⁰-⁹(′″‴*])/.test(t) || /(^|[\s(,·=:\[])[b-z](?=$|[\s),.:·=\]′])/.test(t)) add(tag + " uppercase symbol: «" + t.trim().slice(0, 40) + "» in " + desc(el));
          } else if (n.nodeType === 1 && /^(SUB|SUP)$/.test(n.tagName)) {
            const pv = n.previousSibling;
            if (pv && pv.nodeType === 3 && /[a-z]$/.test(pv.textContent)) add(tag + " uppercase symbol before sub/sup in " + desc(el));
          }
        }
      }
    }
  }
  for (const mode of modeList) {
    U.setMode(mode);
    const S = U.steps();
    for (let i = 0; i < S.length; i++) {
      if (mode !== "genuine" && S[i].group !== "ver") continue;
      U.go(i);
      out.steps++;
      out.titles.add(mode + ":" + document.getElementById("narrH").textContent);
      const wl = document.getElementById("wbody").innerHTML.length;
      if (wl < 200) add("tiny working panel at " + S[i].id);
      out.work.push(wl);
      sweep(S[i].id);
      // every picker button, then every tree node in a tree-building step
      const n = document.querySelectorAll("#wbody [data-pick]").length;
      for (let k = 0; k < n && k < 24; k++) {
        const b = document.querySelectorAll("#wbody [data-pick]")[k];
        if (!b) break;
        b.click(); out.picks++;
      }
      if (S[i].view.type === "ldl") document.querySelectorAll("#wbody [data-node]").forEach((nd, k) => { if (k < 7) { const q = document.querySelectorAll("#wbody [data-node]")[k]; q.dispatchEvent(new MouseEvent("click", { bubbles: true })); out.picks++; } });
      if (n) sweep(S[i].id + " after picks");
    }
  }
  U.setMode("genuine");
  for (const t of ["spec", "tree", "key"]) {
    for (const id of ["ring", "leaves", "leaf111", "verdict"]) {
      const S = U.steps(), i = S.findIndex((s) => s.id === id);
      U.go(i);
      U.openTray(t);
      sweep("tray " + t + " at " + id);
      U.openTray(t);
    }
  }
  U.drawer();
  sweep("drawer");
  document.getElementById("drawer").classList.remove("open");
  return { issues: out.issues, titles: out.titles.size, steps: out.steps, picks: out.picks, workMin: Math.min.apply(null, out.work), workMax: Math.max.apply(null, out.work) };
}

(async () => {
  const c = await launch({ tmp: process.env.TMPDIR });
  let bad = 0;
  try {
    for (const [w, h] of VIEWPORTS) {
      await c.viewport(w, h);
      c.errors.length = 0;
      await c.nav(URL);
      const res = await c.evaluate("(" + inPage.toString() + ")(" + JSON.stringify(["genuine", "message", "bitflip", "forge"]) + ")");
      const keys = Object.keys(res.issues);
      console.log(w + "×" + h + ": " + res.steps + " steps, " + res.titles + " distinct titles, " + res.picks + " picks, working panel " + res.workMin + "–" + res.workMax + " chars, " + keys.length + " issue kinds, " + c.errors.length + " console errors");
      keys.slice(0, 25).forEach((k) => console.log("   ", res.issues[k] + "×", k));
      c.errors.slice(0, 10).forEach((e) => console.log("    ERR", e));
      bad += keys.length + c.errors.length;
    }
    await c.viewport(1440, 900);
    await c.nav(URL);
    const st = await c.evaluate("(function(){ const ok = window.__FALCON_UI.selfTest(); return [ok, document.getElementById('selftest') ? document.getElementById('selftest').textContent.slice(0, 400) : 'no sheet']; })()").catch(async () => {
      await c.evaluate("window.__FALCON_UI.drawer()");
      return c.evaluate("(function(){ const ok = window.__FALCON_UI.selfTest(); return [ok, document.getElementById('selftest').textContent.slice(0, 400)]; })()");
    });
    console.log("self-test:", st[0], st[1]);
    if (!st[0]) bad++;
    await c.viewport(900, 700);
    await c.nav(URL);
    const gate = await c.evaluate("[getComputedStyle(document.getElementById('gate')).display, getComputedStyle(document.querySelector('.app')).display, document.getElementById('gateSize').textContent]");
    console.log("900×700 gate:", gate.join(" | "));
    if (gate[0] !== "flex" || gate[1] !== "none") bad++;
  } finally {
    c.close();
  }
  console.log(bad ? "PROBE: " + bad + " problems" : "PROBE: clean");
  process.exit(bad ? 1 : 0);
})();

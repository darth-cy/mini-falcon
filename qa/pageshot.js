/* node qa/pageshot.js url out.png width height — waits for images, then captures. */
"use strict";
const { launch } = require("./cdp");
(async () => {
  const [url, out, w, h] = process.argv.slice(2);
  const c = await launch({ tmp: process.env.TMPDIR, settle: 1500 });
  try {
    await c.viewport(+w, +h);
    await c.nav(url);
    await c.evaluate("new Promise(r => { const t = Date.now(); (function k(){ const ok = Array.from(document.images).every(i => i.complete); if (ok || Date.now() - t > 6000) setTimeout(r, 900); else setTimeout(k, 100); })(); })");
    const info = await c.evaluate("(function(){const e=document.querySelector('.entry-content'); const de=document.documentElement; return {sw: de.scrollWidth, cw: de.clientWidth, h: de.scrollHeight, imgs: Array.from(document.images).filter(i=>!i.naturalWidth).map(i=>i.src)}})()");
    console.log(JSON.stringify(info), "errors:", c.errors.length, c.errors.slice(0, 3));
    await c.shot(out);
  } finally { c.close(); }
})();

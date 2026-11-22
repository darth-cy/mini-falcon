/* Screenshots of chosen states: node qa/shots.js outdir w h id[:mode[:tray]] ... */
"use strict";
const { launch } = require("./cdp");
const URL = "http://localhost:8080/utilities/falcon-signature-visualizer.html";
(async () => {
  const [out, w, h, ...specs] = process.argv.slice(2);
  require("fs").mkdirSync(out, { recursive: true });
  const c = await launch({ tmp: process.env.TMPDIR });
  try {
    await c.viewport(+w, +h);
    await c.nav(URL);
    for (const sp of specs) {
      const [id, mode, tray] = sp.split(":");
      await c.evaluate("(function(){const U=window.__FALCON_UI; U.setMode('" + (mode || "genuine") + "'); const i=U.steps().findIndex(s=>s.id==='" + id + "'); U.go(i); " + (tray ? "U.openTray('" + tray + "');" : "") + " return i;})()");
      await c.sleep(250);
      await c.shot(out + "/" + sp.replace(/:/g, "_") + ".png");
      if (tray) await c.evaluate("window.__FALCON_UI.openTray('" + tray + "')");
    }
    console.log("errors:", c.errors.length, c.errors.slice(0, 5));
  } finally { c.close(); }
})();

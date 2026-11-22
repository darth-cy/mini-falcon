/* A minimal Chrome DevTools Protocol driver (Node 24: global fetch and WebSocket).
   Headless Chrome is launched with a private profile and the HTTP cache off,
   driven over one page target, and killed explicitly when done. */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch(opts) {
  opts = opts || {};
  const port = opts.port || 9300 + Math.floor(Math.random() * 500);
  const prof = fs.mkdtempSync(path.join(opts.tmp || os.tmpdir(), "cdp-prof-"));
  const proc = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--hide-scrollbars", "--remote-debugging-port=" + port, "--user-data-dir=" + prof, "about:blank"], { stdio: "ignore" });
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(100);
    try { const list = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json(); target = list.find((t) => t.type === "page"); } catch (e) { /* not up yet */ }
  }
  if (!target) { proc.kill("SIGKILL"); throw new Error("chrome did not start"); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; if (ws.readyState === 1) res(); });
  let id = 0;
  const pending = new Map(), listeners = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); }
    else if (msg.method) listeners.forEach((fn) => fn(msg));
  };
  const send = (method, params) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  const errors = [];
  listeners.push((msg) => {
    if (msg.method === "Runtime.exceptionThrown") errors.push("exception: " + (msg.params.exceptionDetails.exception ? msg.params.exceptionDetails.exception.description : msg.params.exceptionDetails.text));
    if (msg.method === "Runtime.consoleAPICalled" && (msg.params.type === "error" || msg.params.type === "assert")) errors.push("console.error: " + msg.params.args.map((a) => a.value || a.description).join(" "));
  });
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  async function viewport(w, h) { await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: opts.dpr || 1, mobile: false }); }
  async function nav(url) {
    const loaded = new Promise((res) => { const fn = (m) => { if (m.method === "Page.loadEventFired") { listeners.splice(listeners.indexOf(fn), 1); res(); } }; listeners.push(fn); });
    await send("Page.navigate", { url });
    await loaded;
    await sleep(opts.settle || 250);
  }
  async function evaluate(expr) {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("evaluate: " + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
    return r.result.value;
  }
  async function shot(file, clip) {
    const r = await send("Page.captureScreenshot", clip ? { format: "png", clip: Object.assign({ scale: 1 }, clip), captureBeyondViewport: true } : { format: "png" });
    fs.writeFileSync(file, Buffer.from(r.data, "base64"));
  }
  function close() { try { ws.close(); } catch (e) { /* ignore */ } proc.kill("SIGKILL"); try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* ignore */ } }
  return { send, viewport, nav, evaluate, shot, close, errors, sleep };
}
module.exports = { launch, sleep };

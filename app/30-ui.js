/* ═══════════════════════════════════════════════════════════════════════════
   The page. Everything below reads a finished run R and its steps; nothing
   here computes protocol values except to show their derivation, and where
   it re-derives one (a product, a sum, an NTT value) it console.errors if the
   result disagrees with the engine, which the click-driven probe fails on.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";
  const Fn = FALCON, Q = Fn.Q, N = Fn.N;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_K = [0x46, 0x41, 0x4c, 0x43, 0, 0, 0, 55], DEFAULT_S = [0x53, 0x49, 0x47, 0x4e, 0, 0, 0, 0];
  const DEFAULT_MSG = "Falcon at n = 8";
  const SPEEDS = [300, 450, 650, 900, 1300, 1900, 2800, 4200];
  let kseed = DEFAULT_K.slice(), sseed = DEFAULT_S.slice(), msgText = DEFAULT_MSG, mode = "genuine";
  let R = null, S = [], cur = 0, gran = "step", timer = null, speedIx = 3, trayTab = null, prevCur = -1, viewAll = false;
  const pick = { root: 0, coef: 0, samp: 0, node: null, out: 0, iv: 0 };

  /* ── small renderers ── */
  const sym = (s) => '<span class="sym">' + s + "</span>";
  const sup = (i) => String(i).split("").map((c) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c]).join("");
  const SUBS = { f: "f", g: "g", F: "F", G: "G" };
  function check(ok, what) { if (!ok) console.error("derivation mismatch: " + what); return ok; }
  function mf(x) {
    const a = Math.abs(x);
    if (a === 0) return "0";
    if (a >= 1000) return md(x, 1);
    if (a >= 10) return md(x, 2);
    if (a >= 0.01) return md(x, 3);
    return (x < 0 ? MINUS : "") + a.toPrecision(3).replace("e-", "·10^−");
  }
  function sci(b) {
    const s = String(b), e = s.length - 1;
    return e < 4 ? s : s[0] + "." + s.slice(1, 4) + "·10" + sup(e);
  }
  function chips(a, cls, fmt, opts) {
    opts = opts || {};
    return '<span class="vals">' + a.map((v, i) => {
      let c = "vchip " + (cls || "");
      if (opts.pick) c += " pick" + (opts.on === i ? " on" : "");
      return '<span class="' + c + '"' + (opts.pick ? ' data-pick="' + opts.pick + '" data-v="' + i + '"' : "") + ">" + (fmt || mi)(v) + "</span>";
    }).join("") + "</span>";
  }
  function sec(title, right, body, tcls) {
    return '<div class="wsec"><div class="wh"><span class="wt ' + (tcls || "") + '">' + title + "</span>" + (right ? '<span class="wr">' + right + "</span>" : "") + "</div>" + body + "</div>";
  }
  const wn = (t) => '<p class="wnote">' + t + "</p>";
  const eq = (t) => '<div class="eqn">' + t + "</div>";
  function tbl(head, rows, opts) {
    opts = opts || {};
    let h = '<div class="tscroll"><table class="tbl"><tr>' + head.map((x, i) => "<th" + ((opts.left || []).indexOf(i) >= 0 ? ' class="l"' : "") + ">" + x + "</th>").join("") + "</tr>";
    rows.forEach((r) => {
      const cells = r.cells || r, cls = r.cls || "", attrs = r.attrs || "";
      h += '<tr class="' + cls + '"' + attrs + ">" + cells.map((c) => (typeof c === "object" && c !== null ? '<td class="' + (c.c || "") + '">' + c.v + "</td>" : "<td>" + c + "</td>")).join("") + "</tr>";
    });
    return h + "</table></div>";
  }
  function nbar(v, max, bound, cls, label, right) {
    const w = Math.min(100, (100 * v) / max), m = Math.min(100, (100 * bound) / max);
    return '<div class="nbar-wrap"><div class="nbar-l"><span>' + label + '</span><span>' + right + '</span></div><div class="nbar"><div class="fill ' + cls + '" style="width:' + w.toFixed(2) + '%"></div><div class="mark" style="left:' + m.toFixed(2) + '%"></div></div></div>';
  }
  function bytesHtml(arr, cls, flipAt) { return '<div class="bytes">' + arr.map((b, i) => '<span class="byte ' + (i === flipAt ? "flip" : cls) + '">' + hx(b) + "</span>").join("") + "</div>"; }
  const rowsOf = (p) => { const r = []; for (let i = 0; i < N; i++) r.push(Fn.rot(p, i)); return r; };
  /* the n terms of coefficient k of a·b mod x^n + 1 */
  function terms(a, b, k) {
    const n = a.length, out = [];
    for (let i = 0; i < n; i++) { let j = k - i, s = 1; if (j < 0) { j += n; s = -1; } out.push({ i: i, j: j, s: s, v: s * a[i] * b[j] }); }
    return out;
  }
  function termsLine(a, b, k, na, nb, fmt) {
    fmt = fmt || mi;
    const T = terms(a, b, k), pf = (v) => (v < 0 ? "(" + fmt(v) + ")" : fmt(v));
    return T.map((t, ix) => (ix === 0 ? (t.s < 0 ? MINUS : "") : t.s < 0 ? " − " : " + ") + pf(a[t.i]) + "·" + pf(b[t.j])).join("");
  }

  /* ── state ── */
  function compute() {
    R = Fn.run(kseed, sseed, Fn.utf8(msgText), mode);
    S = buildSteps(R);
  }
  function rebuild(keep) {
    const id = S[cur] ? S[cur].id : null;
    compute();
    let i = keep && id ? S.findIndex((s) => s.id === id) : 0;
    if (i < 0) i = Math.min(cur, S.length - 1);
    cur = i;
    prevCur = -1;
    render();
  }
  function resetPicks() { pick.root = 0; pick.coef = 0; pick.samp = 0; pick.node = null; pick.out = 0; pick.iv = 0; }
  function go(i) { const j = Math.max(0, Math.min(S.length - 1, i)); if (j !== cur) resetPicks(); cur = j; render(); }
  function groupStart(i) { const g = S[i].group; let j = i; while (j > 0 && S[j - 1].group === g) j--; return j; }
  function next() {
    if (cur >= S.length - 1) return false;
    if (gran === "phase") { const g = S[cur].group; let j = cur; while (j < S.length - 1 && S[j].group === g) j++; go(j); }
    else go(cur + 1);
    return true;
  }
  function prev() {
    if (cur <= 0) return;
    if (gran === "phase") { const s = groupStart(cur); go(s === cur ? groupStart(cur - 1) : s); }
    else go(cur - 1);
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } renderTop(); }
  function run() {
    if (timer) { stop(); return; }
    if (cur >= S.length - 1) go(0);
    timer = setInterval(() => { if (!next()) stop(); }, SPEEDS[speedIx]);
    renderTop();
  }
  function randSeed() { const b = new Uint8Array(8); crypto.getRandomValues(b); return Array.from(b); }

  /* ── rendering ── */
  function render() {
    const st = S[cur];
    renderTop();
    renderList(st);
    renderRand(st);
    renderPolys(st);
    renderNarr(st);
    renderWork(st);
    renderSide(st);
    if (trayTab) renderTray();
    prevCur = cur;
  }
  function renderTop() {
    const st = S[cur], last = cur === S.length - 1;
    $("posTxt").textContent = cur + 1 + " / " + S.length;
    $("btnBack").disabled = cur === 0;
    $("btnStep").disabled = last;
    $("btnRun").innerHTML = (timer ? "Pause" : "Run") + ' <span class="k">&#9166;</span>';
    const chip = $("state");
    let cls = "ready", txt = "ready";
    if (timer) { cls = "running"; txt = "running"; }
    else if (st && st.id === "verdict") { cls = st.verdict ? "accepted" : "rejected"; txt = st.verdict ? "accepted" : "rejected"; }
    else if (cur > 0) { cls = ""; txt = { ring: "setup", gen: "key generation", solve: "key generation", keys: "key generation", tree: "key generation", hash: "signing", samp: "signing", sig: "signing", ver: "verifying" }[st.group]; }
    chip.className = "statechip " + cls;
    $("stateTxt").textContent = txt;
    $("modeSel").value = mode;
    $("modeSel").classList.toggle("cheat", mode !== "genuine");
    document.querySelectorAll("#granSeg button").forEach((b) => b.classList.toggle("on", b.dataset.gran === gran));
  }

  const GROUPS = {
    ring: ["The ring and the parameters", "Z₂₅₇[x]/(x⁸ + 1), and what follows from n and q"],
    gen: [sym("NTRUGen") + ": " + sym("f") + " and " + sym("g"), "two short polynomials, kept only if they pass two checks"],
    solve: [sym("NTRUSolve") + ": F and G", "f·G − g·F = q, by field norms down to the integers and back"],
    keys: ["The key pair", "the private basis B and the public key h"],
    tree: ["The Falcon tree", "ffLDL*: the Gram–Schmidt data the sampler reads"],
    hash: ["Hash to a point", "salt the message, hash it into R_q, write it in the basis B"],
    samp: [sym("ffSampling"), "round the target to the lattice at random, leaf by leaf"],
    sig: ["The signature", "s = (t − z)·B, its norm, its bytes"],
    ver: ["Verification", "with the public key alone"],
  };
  const BIG = { ring: "Key generation", hash: "Signing", ver: "Verification" };
  function renderList(st) {
    let h = "", g = null;
    S.forEach((s, i) => {
      if (s.group !== g) {
        g = s.group;
        if (BIG[g]) h += '<div class="psec big">' + BIG[g] + "</div>";
        h += '<div class="psec">' + GROUPS[g][0] + '<span class="d">' + GROUPS[g][1] + "</span></div>";
      }
      const cls = i === cur ? "cur" : i < cur ? "done" : "pending";
      h += '<div class="prow ' + cls + (s.kind === "bad" ? " bad" : "") + '" data-i="' + i + '"><span class="n">' + (i + 1) + '</span><span class="who ' + s.who + '">' + s.who + '</span><span class="ttl">' + s.title + (s.key.length ? '<span class="ksm" title="establishes a cornerstone">◆</span>' : "") + "<i>" + s.sub + "</i></span></div>";
    });
    const pl = $("plist");
    pl.innerHTML = h;
    $("plistSub").textContent = st.index + 1 + " of " + S.length;
    const row = pl.querySelector(".prow.cur"), box = $("plistBody");
    if (row && box) {
      const top = row.offsetTop, bot = top + row.offsetHeight;
      if (top < box.scrollTop + 30 || bot > box.scrollTop + box.clientHeight - 30) box.scrollTop = Math.max(0, top - box.clientHeight / 3);
    }
  }

  function renderRand(st) {
    const K = R.K, Sg = R.S, tr = Sg.tries[Sg.tries.length - 1], id = st.id;
    const rows = [];
    const add = (t, sub, v, fresh, off) => rows.push('<div class="txr' + (fresh ? " fresh" : "") + (off ? " off" : "") + '"><span class="t">' + t + (sub ? "<i>" + sub + "</i>" : "") + '</span><span class="v">' + v + "</span></div>");
    add("key seed", hexs(K.seed) + " → SHAKE-256: the key stream", "8 bytes", false, false);
    K.attempts.forEach((a, i) => add("keygen attempt " + (i + 1), "key stream, bytes " + mi(a.bytes[0]) + "–" + mi(a.bytes[1] - 1), a.fail ? "failed: " + a.fail : "kept", id === "sample" && !a.fail, false));
    const signing = st.index >= S.findIndex((s) => s.id === "salt");
    add("signing seed", hexs(R.sseed) + " → SHAKE-256: the signing stream", "8 bytes", false, !signing);
    add("salt r", "signing stream, bytes 0–39", "40 bytes", id === "salt", !signing);
    add("hash", "SHAKE-256(r ‖ m), read " + 2 * Sg.hp.chunks.length + " bytes", Sg.hp.chunks.length + " chunks", id === "hash", !signing);
    Sg.tries.forEach((t, i) => {
      let sub = "signing stream, bytes " + mi(t.bytes[0]) + "–" + mi(t.bytes[1] - 1);
      const isLast = i === Sg.tries.length - 1;
      if (isLast && st.ev && st.ev.type === "leaf") sub += "; this leaf: " + mi(st.ev.bytes[0]) + "–" + mi(st.ev.bytes[1] - 1);
      add("sampler, try " + (i + 1), sub, mi(t.bytes[1] - t.bytes[0]) + " bytes", isLast && st.group === "samp" && st.ev && st.ev.type === "leaf", !signing);
    });
    const ver = st.group === "ver";
    add("verifier's hash", "SHAKE-256(r ‖ m) again", R.V.hp ? R.V.hp.chunks.length + " chunks" : "—", id === "rehash", !ver);
    $("tx").innerHTML = rows.join("");
  }

  /* ── the polynomials panel ── */
  const PROWS = [
    { g: "sk", h: "Private key", d: "short integer polynomials, secret" },
    { id: "f", nm: "f", rl: "sampled", cls: "sk" }, { id: "g", nm: "g", rl: "sampled", cls: "sk" },
    { id: "F", nm: "F", rl: "NTRUSolve", cls: "sk" }, { id: "G", nm: "G", rl: "NTRUSolve", cls: "sk" },
    { g: "pk", h: "Public key", d: "mod 257" },
    { id: "h", nm: "h", rl: "g·f⁻¹ mod q", cls: "pk" },
    { g: "sig", h: "Signing", d: "c and z are integers, t is fractional" },
    { id: "c", nm: "c", rl: "HashToPoint", cls: "msg" }, { id: "t0", nm: "t₀", rl: "−c·F/q", cls: "msg", dec: true },
    { id: "t1", nm: "t₁", rl: "c·f/q", cls: "msg", dec: true }, { id: "z0", nm: "z₀", rl: "ffSampling", cls: "rnd", z: 0 },
    { id: "z1", nm: "z₁", rl: "ffSampling", cls: "rnd", z: 1 }, { id: "s1", nm: "s₁", rl: "c − z₀g − z₁G", cls: "sig" },
    { id: "s2", nm: "s₂", rl: "z₀f + z₁F", cls: "sig" },
    { g: "ver", h: "Verifying", d: "from h, m and the signature only" },
    { id: "vc", nm: "c", rl: "recomputed", cls: "msg" }, { id: "vs2", nm: "s₂", rl: "decoded", cls: "sig" },
    { id: "vs1", nm: "s₁", rl: "c − s₂·h mod q", cls: "sig" },
  ];
  function rowValue(id) {
    const K = R.K, Sg = R.S, V = R.V, tr = Sg.tries[Sg.tries.length - 1];
    return { f: K.f, g: K.g, F: K.F, G: K.G, h: K.h, c: Sg.c, t0: Sg.t0, t1: Sg.t1, z0: tr.z0, z1: tr.z1, s1: Sg.s1, s2: Sg.s2, vc: V.c, vs2: V.s2, vs1: V.s1 }[id];
  }
  function rowNote(id, v) {
    if (!v) return "";
    if (["f", "g", "F", "G", "s1", "s2", "vs2", "z0", "z1"].indexOf(id) >= 0) return "‖·‖² <b>" + mi(Fn.sqnorm(v)) + "</b>";
    if (id === "vs1") { const n = Fn.sqnorm(v); return "‖·‖² <b>" + mi(n) + "</b>"; }
    if (id === "c" || id === "vc") return "in 0 … 256";
    if (id === "h") return "in 0 … 256";
    if (id === "t0" || id === "t1") return "exact ÷ 257";
    return "";
  }
  function renderPolys(st) {
    const known = st.known, out = new Set(st.out || []), inn = new Set(st.inn || []);
    const fresh = prevCur !== cur;
    const V = R.V, Sg = R.S;
    let h = '<div class="pgrid"><div class="poly-row ruler"><span class="poly-lab"></span>';
    for (let i = 0; i < N; i++) h += '<span class="poly-cell">x' + sup(i) + "</span>";
    h += '<span class="poly-note">norm</span></div>';
    const states = new Set();
    const phase = st.group === "ver" ? "ver" : ["hash", "samp", "sig"].indexOf(st.group) >= 0 ? "sign" : "gen";
    const shown = viewAll ? null : { gen: ["sk", "pk"], sign: ["sk", "sig"], ver: ["pk", "sig", "ver"] }[phase];
    let folded = false;
    PROWS.forEach((r) => {
      if (r.g) {
        folded = shown && shown.indexOf(r.g) < 0;
        h += '<div class="pg-h ' + r.g + (folded ? " fold" : "") + '"' + (folded ? ' data-unfold="1"' : "") + ">" + r.h + '<span class="d">' + r.d + "</span></div>";
        return;
      }
      if (folded) return;
      const v = rowValue(r.id), isKnown = known.has(r.id) || (r.z !== undefined && st.zKnown.slice(8 * r.z, 8 * r.z + 8).some(Boolean));
      h += '<div class="poly-row"><span class="poly-lab ' + r.cls + '"><span class="nm">' + r.nm + '</span><span class="rl">' + r.rl + "</span></span>";
      for (let i = 0; i < N; i++) {
        let cellKnown = isKnown && v;
        if (r.z !== undefined) cellKnown = st.zKnown[8 * r.z + i];
        let cls = "poly-cell " + r.cls, txt = "·";
        if (!cellKnown) { cls += " empty"; states.add("empty"); }
        else {
          txt = r.dec ? md(v[i], 2) : mi(v[i]);
          if (st.slots && r.z !== undefined && st.slots.indexOf(8 * r.z + i) >= 0) { cls += " hot"; states.add("hot"); }
          else if (out.has(r.id) && r.z === undefined) { cls += " out" + (fresh ? " fresh" : ""); states.add("out"); }
          else if (inn.has(r.id)) { cls += " in"; states.add("in"); }
          if (r.id === "vc" && Sg.c[i] !== v[i]) { cls += " bad"; states.add("bad"); }
          if (r.id === "vs2" && V.input.flip !== undefined && i === 0) { cls += " bad"; states.add("bad"); }
          if (r.id === "vs2" && V.input.forged) { cls += " bad"; states.add("bad"); }
        }
        h += '<span class="' + cls + '">' + txt + "</span>";
      }
      const show = isKnown && v && (r.z === undefined || st.zKnown.slice(8 * r.z, 8 * r.z + 8).every(Boolean));
      h += '<span class="poly-note">' + (show ? rowNote(r.id, v) : "") + "</span></div>";
    });
    $("polys").innerHTML = h + "</div>";
    const KEY = {
      out: ['<span class="poly-cell out">5</span>', "computed this step"],
      in: ['<span class="poly-cell in">5</span>', "read this step"],
      hot: ['<span class="poly-cell hot">5</span>', "sampled this step"],
      bad: ['<span class="poly-cell bad">5</span>', "altered on the way to the verifier"],
      empty: ['<span class="poly-cell empty">·</span>', "not computed yet"],
    };
    let k = "";
    ["out", "in", "hot", "bad", "empty"].forEach((s) => { if (states.has(s)) k += '<span class="ck-s">' + KEY[s][0] + KEY[s][1] + "</span>"; });
    k += '<span class="ck-s"><span class="sw sk"></span>private</span><span class="ck-s"><span class="sw pk"></span>public</span><span class="ck-s"><span class="sw msg"></span>message side</span><span class="ck-s"><span class="sw rnd"></span>random</span><span class="ck-s"><span class="sw sig"></span>signature</span>';
    k += '<button class="ck-more" data-tray="key">Legend</button>';
    $("ckey").innerHTML = k;
  }
  function syncView() { document.querySelectorAll("#viewSeg button").forEach((b) => b.classList.toggle("on", (b.dataset.v === "all") === viewAll)); }
  function renderNarr(st) {
    $("narrIx").textContent = "step " + (st.index + 1) + " / " + S.length;
    const kn = $("narrKind");
    kn.className = "narr-kind k-" + st.kind;
    kn.textContent = { set: "setup", rand: "random", check: "check", solve: "solve", key: "key object", tree: "tree", hash: "hash", sign: "sign", ver: "verify", bad: "reject" }[st.kind];
    $("narrH").textContent = st.title;
    $("narrTxt").innerHTML = st.narr;
  }

  /* ── the Falcon tree ── */
  function treeSvg(st, opts) {
    opts = opts || {};
    const W = opts.narrow ? 300 : 560, small = !!opts.narrow, top = 20, dy = small ? 50 : 54;
    const pos = (path) => { const d = path.length, i = d ? parseInt(path, 2) : 0; return { x: 30 + ((i + 0.5) * (W - 30)) / (1 << d), y: top + d * dy }; };
    const ts = treeState(st), T = R.K.tree, nodes = Fn.nodes(T), tr = R.S.tries[R.S.tries.length - 1];
    const sIx = S.findIndex((s) => s.id === "s"), sampling = st.group === "samp", afterSamp = st.index >= sIx;
    const curPath = st.ev ? st.ev.path : null;
    const leafZ = {};
    tr.ev.forEach((e) => { if (e.type === "leaf") leafZ[e.path] = e; });
    const H = top + 3 * dy + (small ? 48 : 62);
    let g = '<svg class="tm-svg" viewBox="0 0 ' + W + " " + H + '" style="max-width:' + W + 'px" role="img" aria-label="The Falcon tree">';
    ["8", "4", "2", "1"].forEach((t, d) => { g += '<text class="lvl" x="0" y="' + (top + 3 + d * dy) + '">' + (small ? "n=" + t : "degree " + t) + "</text>"; });
    nodes.forEach((nd) => {
      if (nd.n === 1) return;
      const p = pos(nd.path);
      [nd.path + "0", nd.path + "1"].forEach((c) => {
        const q = pos(c), vis = (sampling || afterSamp) && st.visited.has(c);
        g += '<line class="e' + (vis ? " done" : "") + '" x1="' + p.x + '" y1="' + p.y + '" x2="' + q.x + '" y2="' + q.y + '"/>';
      });
    });
    nodes.forEach((nd) => {
      const p = pos(nd.path), d = nd.path.length, built = ts.built(d);
      let cls = "n";
      if (!built) cls += " off";
      else if ((sampling || afterSamp) && st.visited.has(nd.path)) cls += " done";
      if (curPath === nd.path) cls += " now";
      if (opts.pick === nd.path) cls += " pick";
      const r = nd.n === 1 ? (small ? 6 : 8) : small ? 9 : 11;
      g += '<g class="nodeg" data-node="' + nd.path + '"><circle class="' + cls + '" cx="' + p.x + '" cy="' + p.y + '" r="' + r + '"/>';
      if (nd.n > 1) g += '<text class="tn" x="' + p.x + '" y="' + (p.y + 3.5) + '">ℓ</text>';
      g += "</g>";
      if (nd.n === 1) {
        const sl = Fn.SLOTS.leaf[nd.path], y0 = p.y + (small ? 17 : 21);
        if (built) g += '<text class="tv" x="' + p.x + '" y="' + y0 + '">' + (ts.normed ? (small ? "" : "σ′ ") + md(nd.sigma, 3) : md(nd.v, 1)) + "</text>";
        g += '<text class="ts" x="' + p.x + '" y="' + (y0 + 11) + '">' + slotName(sl[0]) + "</text>";
        g += '<text class="ts" x="' + p.x + '" y="' + (y0 + 21) + '">' + slotName(sl[1]) + "</text>";
        const lz = leafZ[nd.path];
        if (lz && (sampling || afterSamp) && st.visited.has(nd.path)) g += '<text class="tz" x="' + p.x + '" y="' + (y0 + 33) + '">' + mi(lz.z0) + ", " + mi(lz.z1) + "</text>";
      } else {
        g += '<text class="ts" x="' + (p.x + r + 4) + '" y="' + (p.y - 6) + '" style="text-anchor:start">' + nodeShort(nd.path) + "</text>";
      }
    });
    return g + "</svg>";
  }
  function treeState(st) {
    const ix = (id) => S.findIndex((s) => s.id === id);
    const lvlDone = { 0: ix("ldl8"), 1: ix("ldl4"), 2: ix("ldl2"), 3: ix("ldl2") };
    return { built: (d) => st.index >= lvlDone[d], normed: st.index >= ix("leaves") };
  }

  /* ── 16 × 16 matrices ── */
  function bmat(rows, rowLab, hue, mod) {
    let mx = 1;
    rows.forEach((r) => r.forEach((v) => { mx = Math.max(mx, Math.abs(v)); }));
    let h = '<div class="tscroll"><div class="bmat"><span class="bh"></span>';
    for (let j = 0; j < 16; j++) h += '<span class="bh">x' + sup(j % 8) + "</span>";
    rows.forEach((r, i) => {
      h += '<span class="br">' + rowLab(i) + "</span>";
      r.forEach((v, j) => {
        const a = Math.abs(v) / mx, bg = v === 0 ? "rgba(121,96,150,0.04)" : "rgba(" + hue + "," + (0.08 + 0.5 * a).toFixed(3) + ")";
        h += '<span class="bc' + (v === 0 ? " z" : "") + (j === 8 ? " edge" : "") + '" style="background:' + bg + '">' + mi(v) + "</span>";
      });
    });
    return h + "</div></div>";
  }

  /* ── working views ── */
  function ksBoxes(st) {
    return st.key.map((id) => {
      const k = KEYSTONES.find((x) => x.id === id);
      return '<div class="ks-box"><div class="ks-cap"><span class="gem">◆</span>cornerstone · ' + k.name + '</div><div class="ks-f">' + k.f + '</div><div class="ks-w">' + k.why + "</div></div>";
    }).join("");
  }
  const VIEWS = {};

  VIEWS.ring = function () {
    const ex1 = [3, 0, 0, 0, 0, 0, 0, 1], ex2 = [2, 1, 0, 0, 0, 0, 0, 0], pr = Fn.pmul(ex1, ex2);
    check(pr.join() === [5, 3, 0, 0, 0, 0, 0, 2].join(), "ring example");
    let body = eq("(3 + x⁷)·(2 + x) = 6 + 3x + 2x⁷ + <b>x⁸</b> = 6 + 3x + 2x⁷ <b>− 1</b> = <b>5 + 3x + 2x⁷</b>") +
      wn("The term x⁷·x = x⁸ leaves the eight slots and comes back as −1 at x⁰. As coefficient lists: (3, 0, 0, 0, 0, 0, 0, 1)·(2, 1, 0, 0, 0, 0, 0, 0) = " + tup(pr) + ".");
    let h = sec("Multiplying with " + sym("x⁸ = −1"), "negacyclic product", body, "sk");
    const rows = Fn.ROOTS.map((z, k) => {
      const e = 2 * k + 1, raw = Math.pow(2, e), z8 = Fn.powmod(z, 8);
      return [{ v: "ζ" + subn(k), c: "l" }, "2" + sup(e), mi(raw), raw >= Q ? mi(raw) + " − " + Math.floor(raw / Q) + "·257 = " + mi(z) : mi(z), z > 128 ? MINUS + (Q - z) : "", { v: mi(z8) + " = −1", c: "ok" }];
    });
    h += sec("The eight roots of " + sym("x⁸ + 1") + " mod 257", "ζ = 2²ᵏ⁺¹", tbl(["", "power", "value", "mod 257", "as ±", "ζ⁸ mod 257"], rows, { left: [0] }) +
      wn("2⁸ = 256 = 257 − 1, so 2⁸ ≡ −1 and every odd power ζ = 2²ᵏ⁺¹ has ζ⁸ = (2⁸)²ᵏ⁺¹ ≡ −1: the eight odd powers are the eight roots. A polynomial mod 257 is then the same thing as its eight values at the roots, its <b>NTT</b>, and products become pointwise."), "pk");
    return h;
  };

  function paramRows() {
    const s = Fn.SIGMA, b = Fn.BETA;
    return [
      ["n", "chosen", "8", "512"],
      ["q", "prime, q ≡ 1 mod 2n", "257 = 16·16 + 1", "12289"],
      ["σ<sub>fg</sub>", "1.17·√(q/2n) = 1.17·√(257/16)", md(Fn.SIGMA_FG), "4.053"],
      ["‖B‖<sub>GS</sub> bound", "1.17·√q = 1.17·√257", md(Fn.GS_BOUND) + " (squared " + md(Fn.GS_BOUND * Fn.GS_BOUND, 2) + ")", "129.701"],
      ["σ* for f, g", "1.17·√(q/(2n·8)), 8 draws", md(Fn.SIGMA_STAR), "1.433, 4096/n = 8 draws"],
      ["ε", "1/√(Q<sub>s</sub>·λ), Q<sub>s</sub> = 2⁶⁴", "λ = 2: 2<sup>−32.5</sup>", "λ = 128: 2<sup>−35.5</sup>"],
      ["σ<sub>min</sub>", "(1/π)·√(ln(4n(1 + 1/ε))/2)", md(Fn.SIGMA_MIN, 4), "1.2778"],
      ["σ", "1.17·√q·σ<sub>min</sub> = 18.757·" + md(Fn.SIGMA_MIN, 4), md(s), "165.737"],
      ["σ<sub>max</sub>", "fixed by BaseSampler's table", "1.8205", "1.8205"],
      ["β", "1.1·σ·√(2n) = 1.1·" + md(s) + "·4", md(b), "5833.929"],
      ["⌊β²⌋", "⌊" + md(b) + "²⌋ = ⌊" + md(b * b, 2) + "⌋", "<b>" + Fn.BETA2 + "</b>", "34 034 726"],
      ["salt r", "320 bits", "40 bytes", "40 bytes"],
      ["signature", "1 + 40 + |Compress(s₂)|", Fn.SBYTELEN + " bytes", "666 bytes"],
      ["public key", "1 + n·⌈log₂ q⌉/8", "10 bytes (9 bits a value)", "897 bytes (14 bits)"],
    ];
  }
  VIEWS.params = function () {
    const rows = paramRows().map((r) => [{ v: r[0], c: "l ink" }, { v: r[1], c: "f" }, { v: r[2], c: "l gold" }, { v: r[3], c: "l dimc" }]);
    return sec("Derived from " + sym("n = 8, q = 257"), "Falcon-512 for comparison", tbl(["", "formula", "this page", "Falcon-512"], rows, { left: [0, 1, 2, 3] }) +
      wn("σ<sub>min</sub> uses the n = 8 setting of the Falcon team's Python reference (λ = 2); with it, σ makes every Gram–Schmidt direction of a signature carry the same σ, and β adds 10% headroom over the expected length σ·√(2n). Nothing here is secure: n = 8 is a lattice of dimension 16."), "gold");
  };

  VIEWS.sample = function () {
    const K = R.K, A = K.attempts[K.attempts.length - 1];
    function drawTbl(name, coeffs, draws) {
      const rows = coeffs.map((c, i) => [{ v: name + subn(i), c: "l sk" }].concat(draws[i].map((d) => ({ v: mi(d), c: d === 0 ? "dimc" : "" })), [{ v: "<b>" + mi(c) + "</b>", c: "sk" }]));
      rows.forEach((r, i) => check(draws[i].reduce((a, b) => a + b, 0) === coeffs[i], "draw sum"));
      return tbl(["", "1", "2", "3", "4", "5", "6", "7", "8", "sum"], rows, { left: [0] });
    }
    let h = '<div class="two">' + sec("Draws for " + sym("f"), "8 per coefficient", drawTbl("f", A.f, A.fdraws), "sk") + sec("Draws for " + sym("g"), "8 per coefficient", drawTbl("g", A.g, A.gdraws), "sk") + "</div>";
    const rows = K.attempts.map((a, i) => {
      let why = "kept: passed every check";
      if (a.fail === "ntt") why = "f(ζ) = 0 at ζ = " + Fn.ROOTS[a.ntt.indexOf(0)] + ": f not invertible";
      if (a.fail === "gamma") why = a.gamma.ok1 ? "‖(f̃, g̃)‖² = " + md(a.gamma.n2, 2) + " > 351.81" : "‖(g, −f)‖² = " + a.gamma.n1 + " > 351.81";
      if (a.fail === "gcd") { const b = a.levels[0]; why = "gcd(N(f), N(g)) = " + mi(b.gcd) + " ≠ 1"; }
      if (a.fail === "sigma") why = "a leaf gives σ′ > σ_max";
      return { cells: [{ v: "#" + (i + 1), c: "l" }, { v: tup(a.f), c: "l sk" }, { v: tup(a.g), c: "l sk" }, { v: why, c: a.fail ? "l no" : "l ok" }], cls: a.fail ? "bad" : "" };
    });
    h += sec("Attempts", K.attempts.length + " pair" + (K.attempts.length > 1 ? "s" : "") + " drawn", tbl(["", "f", "g", "outcome"], rows, { left: [0, 1, 2, 3] }) +
      wn("Each draw is one call of SamplerZ(0, σ*), the sampler opened step by step in the signing part. Summing 8 Gaussians of deviation " + md(Fn.SIGMA_STAR) + " gives one of deviation " + md(Fn.SIGMA_STAR) + "·√8 = " + md(Fn.SIGMA_FG) + ", which SamplerZ could not draw directly: it accepts deviations up to σ<sub>max</sub> = 1.8205 only."), "rnd");
    return h;
  };

  function nttSection(p, name, cls, pickKey) {
    const vals = Fn.ntt(p), k = pick.root, z = Fn.ROOTS[k];
    const rows = Fn.ROOTS.map((zz, i) => ({ cells: [{ v: "ζ" + subn(i), c: "l" }, mi(zz) + (zz > 128 ? " (−" + (Q - zz) + ")" : ""), { v: mi(vals[i]), c: vals[i] === 0 ? "no" : cls }], cls: "pick" + (i === k ? " on" : ""), attrs: ' data-pick="root" data-v="' + i + '"' }));
    let pw = 1, run = 0;
    const T = [];
    for (let i = 0; i < N; i++) { const t = p[i] * pw; run += t; T.push([name + subn(i), mi(p[i]), "ζ" + sup(i) + " = " + mi(pw), mi(t), mi(run)]); pw = (pw * z) % Q; }
    check(Fn.modq(run) === vals[k], "ntt value");
    return '<div class="two">' + sec("NTT(" + sym(name) + ")", "pick a root", tbl(["root", "ζ", name + "(ζ) mod 257"], rows, { left: [0] }), cls) +
      sec(sym(name + "(ζ" + subn(k) + ") with ζ = " + z), "Σ " + name + "ᵢ·ζⁱ", tbl(["", name + "ᵢ", "ζⁱ mod 257", "term", "running sum"], T.map((r) => [{ v: r[0], c: "l" }, r[1], r[2], r[3], r[4]]), { left: [0] }) +
        eq(mi(run) + " mod 257 = <b>" + mi(vals[k]) + "</b>" + (run < 0 ? " (adding 257 until non-negative)" : "")), cls) + "</div>";
  }
  VIEWS.invert = function () {
    const nf = R.K.nttf;
    return nttSection(R.K.f, "f", "sk") + sec("Verdict", "", eq("NTT(f) = " + tup(nf) + ": " + (nf.indexOf(0) < 0 ? '<span class="ok">no zero, so f is invertible mod 257 ✓</span>' : '<span class="no">a zero</span>')), "ok");
  };

  VIEWS.gamma = function () {
    const K = R.K, A = K.attempts[K.attempts.length - 1], gm = A.gamma, B2 = 1.3689 * Q;
    const sq = (p) => p.map((v) => (v < 0 ? "(" + mi(v) + ")" : mi(v)) + "²").join(" + ");
    let h = sec("‖(" + sym("g, −f") + ")‖²", "the first row of B", eq("g: " + sq(K.g) + " = " + mi(Fn.sqnorm(K.g))) + eq("f: " + sq(K.f) + " = " + mi(Fn.sqnorm(K.f))) +
      eq("total <b>" + gm.n1 + "</b> " + (gm.ok1 ? '<span class="ok">≤ ' + md(B2, 2) + " ✓</span>" : '<span class="no">> ' + md(B2, 2) + "</span>")) + nbar(gm.n1, 460, B2, gm.ok1 ? "ok" : "no", "‖(g, −f)‖² = " + gm.n1, "bound " + md(B2, 2)), "sk");
    const fs = Fn.adj(K.f), gs = Fn.adj(K.g);
    h += sec("‖(" + sym("q·f*, q·g*") + ") / (" + sym("f·f* + g·g*") + ")‖²", "the Gram–Schmidt side", eq("f* = (f₀, −f₇, −f₆, …, −f₁) = " + tup(fs)) + eq("g* = " + tup(gs)) +
      eq("d = f·f* + g·g* = " + tup(gm.d)) + eq("f̃ = 257·f*/d = " + tup(gm.ftil, (x) => md(x, 2))) + eq("g̃ = 257·g*/d = " + tup(gm.gtil, (x) => md(x, 2))) +
      eq("‖(f̃, g̃)‖² = <b>" + md(gm.n2, 2) + "</b> " + (gm.ok2 ? '<span class="ok">≤ ' + md(B2, 2) + " ✓</span>" : '<span class="no">> ' + md(B2, 2) + "</span>")) +
      nbar(gm.n2, 460, B2, gm.ok2 ? "ok" : "no", "‖(f̃, g̃)‖² = " + md(gm.n2, 2), "bound " + md(B2, 2)) +
      wn("d is self-adjoint (d* = d) and the division is in Q[x]/(x⁸ + 1); the page computes it exactly. (f̃, g̃) is the part of the second row of B orthogonal to the first, so the two norms bound every Gram–Schmidt length of B."), "sk");
    return h;
  };

  function tupB(a) { return "(" + a.map((v) => mi(v)).join(", ") + ")"; }
  function towerHtml(n) {
    const L = R.K.levels, by = {};
    L.forEach((l) => { by[l.n] = l; });
    let h = '<div class="tower"><span class="th"></span><span class="th">the <span class="sym">f</span> side</span><span class="th">the <span class="sym">g</span> side</span>';
    [8, 4, 2, 1].forEach((m) => {
      const l = by[m], now = m === n, fut = m < n;
      const nm = { 8: ["f", "g"], 4: ["f′", "g′"], 2: ["f″", "g″"], 1: ["f‴", "g‴"] }[m];
      h += '<span class="tl">degree ' + m + "</span>";
      h += '<span class="tc' + (now ? " now" : "") + (fut ? " fut" : "") + '"><span class="nm">' + nm[0] + "</span> = " + tupB(l.f) + "</span>";
      h += '<span class="tc' + (now ? " now" : "") + (fut ? " fut" : "") + '"><span class="nm">' + nm[1] + "</span> = " + tupB(l.g) + "</span>";
    });
    return h + "</div>";
  }
  VIEWS.down = function (st) {
    const n = st.view.n, L = R.K.levels, by = {};
    L.forEach((l) => { by[l.n] = l; });
    const up = by[2 * n], dn = by[n];
    const nm = { 4: ["f", "g", "f′", "g′"], 2: ["f′", "g′", "f″", "g″"], 1: ["f″", "g″", "f‴", "g‴"] }[n];
    function one(p, name, res, rname) {
      const s = Fn.split(p), a = Fn.pmul(s[0], s[0]), b = Fn.mulx(Fn.pmul(s[1], s[1])), r = Fn.psub(a, b);
      check(r.join() === res.join(), "field norm");
      return eq(name + "₀ (even) = " + tupB(s[0]) + ", " + name + "₁ (odd) = " + tupB(s[1])) +
        eq(name + "₀² = " + tupB(a) + (n > 1 ? ", x·" + name + "₁² = " + tupB(b) : ", " + name + "₁² = " + tupB(Fn.pmul(s[1], s[1])) + ", and x·" + name + "₁² = " + tupB(b) + " since x = −1 in degree 1")) +
        eq("<b>" + rname + " = " + name + "₀² − x·" + name + "₁² = " + tupB(r) + "</b>");
    }
    return sec("NTRUSolve's tower", "degree " + 2 * n + " → " + n, towerHtml(n), "sk") +
      sec("N(" + sym(nm[0]) + ")", "(3.25)", one(up.f, nm[0], dn.f, nm[2]), "sk") + sec("N(" + sym(nm[1]) + ")", "(3.25)", one(up.g, nm[1], dn.g, nm[3]), "sk");
  };

  VIEWS.xgcd = function () {
    const b = R.K.levels[0], rows = b.rows.map((r, i) => [i + 1, mi(r[0]), mi(r[1]), mi(r[2]), mi(r[0] - r[2] * r[1])]);
    const qn = BigInt(Q), chk = b.u * b.f[0] - b.v * b.g[0];
    check(chk === 1n, "xgcd");
    return sec("Euclid on " + sym("f‴ = " + mi(b.f[0]) + ", g‴ = " + mi(b.g[0])), b.rows.length + " divisions", tbl(["", "a", "b", "⌊a/b⌋", "a mod b"], rows) +
      wn("Each row replaces (a, b) by (b, a mod b); the last non-zero remainder is the gcd, here <b>" + mi(b.gcd) + "</b>. Carrying the quotients backwards gives the Bézout coefficients."), "sk") +
      sec("Bézout, then " + sym("F") + " and " + sym("G"), "degree 1", eq("u = " + mi(b.u) + ", v = " + mi(b.v)) + eq("u·f‴ − v·g‴ = " + mi(b.u) + "·" + mi(b.f[0]) + " − (" + mi(b.v) + ")·" + mi(b.g[0]) + " = <b>" + mi(chk) + "</b> ✓") +
        eq("F = v·q = " + mi(b.v) + "·257 = <b>" + mi(b.F[0]) + "</b>, G = u·q = <b>" + mi(b.G[0]) + "</b>") +
        eq("check: f‴·G − g‴·F = " + mi(b.f[0] * b.G[0] - b.g[0] * b.F[0]) + " = q ✓"), "sk");
  };

  VIEWS.up = function (st) {
    const n = st.view.n, L = R.K.levels, by = {};
    L.forEach((l) => { by[l.n] = l; });
    const l = by[n], nm = { 2: ["f″", "g″", "F‴", "G‴"], 4: ["f′", "g′", "F″", "G″"], 8: ["f", "g", "F′", "G′"] }[n];
    const Fn2 = { 2: ["F″", "G″"], 4: ["F′", "G′"], 8: ["F", "G"] }[n];
    const red = l.reduce, p0 = red.passes[0];
    const qv = [BigInt(Q)].concat(new Array(n - 1).fill(0n));
    const ntru0 = Fn.psub(Fn.pmul(l.f, l.G0), Fn.pmul(l.g, l.F0)), ntru1 = Fn.psub(Fn.pmul(l.f, l.G), Fn.pmul(l.g, l.F));
    check(ntru0.join() === qv.join() && ntru1.join() === qv.join(), "NTRU equation at degree " + n);
    let h = sec("Lift", "(F′, G′) from degree " + n / 2, eq(nm[2] + " = " + tupB(l.Fp) + ", " + nm[3] + " = " + tupB(l.Gp)) +
      eq(nm[2] + "(x²) = " + tupB(Fn.atX2(l.Fp)) + ", " + nm[1] + "(−x) = " + tupB(Fn.atMinusX(l.g))) +
      eq("F₀ = " + nm[2] + "(x²)·" + nm[1] + "(−x) = " + tupB(l.F0)) + eq("G₀ = " + nm[3] + "(x²)·" + nm[0] + "(−x) = " + tupB(l.G0)) +
      eq(nm[0] + "·G₀ − " + nm[1] + "·F₀ = " + tupB(ntru0) + " = q ✓, but F₀, G₀ are large"), "sk");
    h += sec("Reduce", "k = ⌊(F·f* + G·g*)/(f·f* + g·g*)⌉", eq("f·f* + g·g* = " + tupB(red.den)) + eq("F₀·f* + G₀·g* = " + tupB(p0.num)) +
      eq("quotient = " + tup(p0.quot, (x) => md(x, 2))) + eq("<b>k = " + tupB(p0.k) + "</b>") +
      eq(Fn2[0] + " = F₀ − k·" + nm[0] + " = <b>" + tupB(l.F) + "</b>") + eq(Fn2[1] + " = G₀ − k·" + nm[1] + " = <b>" + tupB(l.G) + "</b>") +
      wn("A second pass computes k = " + tupB(red.passes[red.passes.length - 1].k) + ": the pair is reduced, " + red.passes.length + " passes in all. Subtracting k·(f, g) keeps f·G − g·F unchanged, since f·(k·g) − g·(k·f) = 0."), "sk");
    h += sec("Check", "degree " + n, eq(nm[0] + "·" + Fn2[1] + " − " + nm[1] + "·" + Fn2[0] + " = " + tupB(ntru1) + (n === 8 ? ' <span class="ok">= q ✓</span>' : " = q ✓")), "ok");
    return h;
  };

  VIEWS.privkey = function () {
    const K = R.K, rows = [];
    for (let i = 0; i < N; i++) rows.push(Fn.rot(K.g, i).concat(Fn.rot(Fn.pneg(K.f), i)));
    for (let i = 0; i < N; i++) rows.push(Fn.rot(K.G, i).concat(Fn.rot(Fn.pneg(K.F), i)));
    const fG = Fn.pmul(K.f, K.G), gF = Fn.pmul(K.g, K.F);
    let h = sec("B: 16 rows of Z¹⁶", "rows xⁱ·(g, −f), then xⁱ·(G, −F)", bmat(rows, (i) => (i < 8 ? "x" + sup(i) + "·b₀" : "x" + sup(i - 8) + "·b₁"), "235,164,109") +
      wn("Row b₀ = (g, −f) and row b₁ = (G, −F), each turned by xⁱ (a rotation that flips the sign of what wraps). Every entry is small: the largest is " + mi(Math.max.apply(null, rows.map((r) => Math.max.apply(null, r.map(Math.abs))))) + "."), "sk");
    h += sec("The NTRU equation", "f·G − g·F = q", eq("f·G = " + tup(fG)) + eq("g·F = " + tup(gF)) + eq("f·G − g·F = <b>" + tup(K.ntru) + '</b> <span class="ok">= q ✓</span>'), "gold");
    const sk = K.sk;
    h += sec("Stored", "25 bytes", bytesHtml(sk.slice(0, 1), "hd") + '<div style="height:4px"></div>' + bytesHtml(sk.slice(1), "s") +
      wn("Header 0x53 (0101 nnnn with n = 2³), then f, g and F, one signed byte per coefficient (8 bits for degrees 2 to 32). G is not stored:") +
      eq("q + g·F = " + tup(K.qgF)) + eq("NTT(q + g·F) = " + tup(K.nttqgF) + ", ÷ NTT(f), inverse NTT, centered:") +
      eq("G = (q + g·F)/f mod q = " + tup(K.Grec) + (K.Grec.join() === K.G.join() ? ' <span class="ok">= G ✓</span>' : '<span class="no">≠ G</span>')), "sk");
    check(K.Grec.join() === K.G.join(), "G recomputed");
    return h;
  };

  VIEWS.pubkey = function () {
    const K = R.K, k = pick.root, inv8 = Fn.invq(8);
    const rows = Fn.ROOTS.map((z, i) => ({ cells: [{ v: "ζ" + subn(i) + " = " + z, c: "l" }, { v: mi(K.nttg[i]), c: "sk" }, { v: mi(K.nttf[i]), c: "sk" }, { v: mi(K.finvq[i]), c: "sk" }, { v: mi(K.hhat[i]), c: "pk" }], cls: "pick" + (i === k ? " on" : ""), attrs: ' data-pick="root" data-v="' + i + '"' }));
    const fz = K.nttf[k], fi = K.finvq[k], prod = fz * fi;
    let h = sec("Root by root", "pick a root", tbl(["root", "ĝ = g(ζ)", "f̂ = f(ζ)", "f̂⁻¹", "ĥ = ĝ·f̂⁻¹"], rows, { left: [0] }) +
      eq("at ζ" + subn(k) + ": f̂·f̂⁻¹ = " + fz + "·" + fi + " = " + prod + " = " + Math.floor(prod / Q) + "·257 + <b>" + (prod % Q) + "</b> ✓, ĥ = " + K.nttg[k] + "·" + fi + " = " + K.nttg[k] * fi + " ≡ <b>" + K.hhat[k] + "</b>"), "pk");
    check(prod % Q === 1 && (K.nttg[k] * fi) % Q === K.hhat[k], "pointwise inverse");
    const i = pick.coef;
    let s = 0;
    const T = Fn.ROOTS.map((z, kk) => { const zi = Fn.powmod(z, (16 - i) % 16), t = K.hhat[kk] * zi; s += t; return [{ v: "ζ" + subn(kk), c: "l" }, mi(K.hhat[kk]), mi(zi), mi(t)]; });
    check(Fn.modq(Fn.modq(s) * inv8) === K.h[i], "inverse NTT");
    h += sec("Inverse NTT", "pick a coefficient", '<div class="picker"><span class="pl">h<sub>i</sub>:</span>' + K.h.map((v, j) => '<button data-pick="coef" data-v="' + j + '" class="' + (j === i ? "on" : "") + '">' + j + "</button>").join("") + "</div>" +
      tbl(["", "ĥ", "ζ⁻ⁱ mod 257", "term"], T, { left: [0] }) + eq("h" + subn(i) + " = 8⁻¹·Σ = " + inv8 + "·" + mi(s) + " mod 257 = <b>" + K.h[i] + "</b> (8⁻¹ = 225, since 8·225 = 1800 = 7·257 + 1)"), "pk");
    const z1 = Fn.pmulq(Fn.pneg(K.f), K.h).map((v, j) => Fn.modq(v + K.g[j])), z2 = Fn.pmulq(Fn.pneg(K.F), K.h).map((v, j) => Fn.modq(v + K.G[j]));
    check(z1.every((v) => v === 0) && z2.every((v) => v === 0), "rows of B in the lattice");
    h += sec("The same lattice", "Λ = {(s₁, s₂) : s₁ + s₂·h ≡ 0}", eq("h·f mod q = " + tup(K.hf) + " = g mod q ✓") +
      eq("row (g, −f): g + (−f)·h ≡ " + tup(z1) + " ✓") + eq("row (G, −F): G + (−F)·h ≡ " + tup(z2) + " ✓") +
      wn("In the spec's words, the public matrix is A = [1, h*] and B·A* = 0 mod q. From h alone one basis of Λ is the rows of [[q, 0], [−h, 1]]:"), "pk");
    const prow = [];
    for (let r = 0; r < N; r++) { const a = new Array(16).fill(0); a[r] = Q; prow.push(a); }
    for (let r = 0; r < N; r++) prow.push(Fn.rot(K.h.map((v) => Fn.modq(-v)), r).map(Fn.modq).concat(Fn.rot([1, 0, 0, 0, 0, 0, 0, 0], r)));
    h += sec("A basis from " + sym("h") + " alone", "long vectors", bmat(prow, (r) => (r < 8 ? "x" + sup(r) + "·(q, 0)" : "x" + sup(r - 8) + "·(−h, 1)"), "102,203,199") +
      wn("Its vectors have length about 257 or more; B's are about " + md(Math.sqrt(Fn.sqnorm(K.f) + Fn.sqnorm(K.g)), 1) + ". Both generate Λ, and finding short vectors from the long basis is the hard problem."), "pk");
    return h;
  };

  VIEWS.gram = function () {
    const K = R.K, gr = K.gram;
    check(gr[0][0] === Fn.sqnorm(K.f) + Fn.sqnorm(K.g), "G00[0]");
    return sec(sym("B* = [[g*, G*], [−f*, −F*]]"), "the adjoint transpose", eq("g* = " + tup(Fn.adj(K.g)) + ", f* = " + tup(Fn.adj(K.f))) + eq("G* = " + tup(Fn.adj(K.G)) + ", F* = " + tup(Fn.adj(K.F))), "sk") +
      sec("G = B·B*", "Algorithm 4, line 4", eq("G₀₀ = g·g* + f·f* = <b>" + tup(gr[0]) + "</b>") + eq("G₀₁ = g·G* + f·F* = " + tup(gr[1])) + eq("G₁₀ = G·g* + F·f* = <b>" + tup(gr[2]) + "</b>") + eq("G₁₁ = G·G* + F·F* = <b>" + tup(gr[3]) + "</b>") +
        wn("G₀₀'s constant term " + gr[0][0] + " is ‖(g, −f)‖², and G₀₁ = G₁₀*: the matrix is self-adjoint. These are integers; from here the tree is floating point, as in Falcon."), "sk");
  };

  VIEWS.ldl = function (st) {
    const n = st.view.n, depth = { 8: 0, 4: 1, 2: 2 }[n];
    const all = Fn.nodes(R.K.tree).filter((x) => x.path.length === depth);
    const p = pick.node !== null && all.some((x) => x.path === pick.node) ? pick.node : all[0].path;
    const nd = all.find((x) => x.path === p), G = nd.G, l = nd.l;
    const picker = all.length > 1 ? '<div class="picker"><span class="pl">node:</span>' + all.map((x) => '<button data-pick="node" data-v="' + x.path + '" class="' + (x.path === p ? "on" : "") + '">' + nodeShort(x.path) + "</button>").join("") + "</div>" : "";
    const fmt = (x) => mf(x);
    let body = picker + eq("G₀₀ = " + tup(G[0], fmt)) + eq("G₁₀ = " + tup(G[2], fmt)) + eq("G₁₁ = " + tup(G[3], fmt)) +
      eq("1/G₀₀ = " + tup(Fn.finv(G[0]), fmt)) + eq("<b>ℓ = G₁₀/G₀₀ = " + tup(l, fmt) + "</b>") +
      eq("D₀₀ = G₀₀, D₁₁ = G₁₁ − ℓ·ℓ*·G₀₀ = " + tup(nd.D11, fmt));
    if (n > 2) {
      const a = Fn.split(nd.D00), b = Fn.split(nd.D11);
      body += eq("split D₀₀: even " + tup(a[0], fmt) + ", odd " + tup(a[1], fmt) + " → left child's G = [[even, odd], [odd*, even]]") +
        eq("split D₁₁: even " + tup(b[0], fmt) + ", odd " + tup(b[1], fmt) + " → right child's G");
    } else {
      body += eq("D₀₀ = (" + mf(nd.D00[0]) + ", 0) and D₁₁ = (" + mf(nd.D11[0]) + ", 0) are constants: leaves <b>" + mf(nd.left.v) + "</b> and <b>" + mf(nd.right.v) + "</b>");
    }
    const lv = Fn.leaves(R.K.tree), prod = lv.reduce((a, x) => a + Math.log10(x.v), 0);
    return sec("The Falcon tree", "degree " + n + " being built", treeSvg(st, { pick: p }), "sk") +
      sec("LDL* at " + sym(nodeLabel(p)), "Algorithm 8", body + (n === 2 ? wn("All eight leaves: their logarithms add to " + md(prod, 4) + " = 8·log₁₀ 257 = " + md(8 * Math.log10(257), 4) + ", so their product is q⁸ = det(B)².") : ""), "sk");
  };

  VIEWS.leaves = function (st) {
    const lv = Fn.leaves(R.K.tree), smin = Fn.SIGMA_MIN, smax = Fn.SIGMA_MAX;
    const rows = lv.map((x, i) => {
      const sl = Fn.SLOTS.leaf[x.path], ok = x.sigma >= smin - 1e-12 && x.sigma <= smax;
      return [{ v: "leaf " + (i + 1), c: "l" }, { v: slotName(sl[0]) + ", " + slotName(sl[1]), c: "l rnd" }, { v: md(x.v, 3), c: "sk" }, md(Math.sqrt(x.v), 4), { v: "<b>" + md(x.sigma, 4) + "</b>", c: "sk" }, { v: ok ? "✓" : "✗", c: ok ? "ok" : "no" }];
    });
    let bars = "";
    lv.forEach((x, i) => {
      const w = (100 * (x.sigma - 1)) / (smax - 1 + 0.08), a = (100 * (smin - 1)) / (smax - 1 + 0.08);
      bars += '<div class="nbar-wrap"><div class="nbar-l"><span>leaf ' + (i + 1) + " · σ′ = " + md(x.sigma, 4) + '</span><span>' + md(smin, 3) + " … " + md(smax, 4) + '</span></div><div class="nbar"><div class="fill sk" style="left:' + a.toFixed(2) + "%;width:" + Math.max(0.5, w - a).toFixed(2) + '%"></div><div class="mark" style="left:' + a.toFixed(2) + '%"></div><div class="mark" style="left:100%"></div></div></div>';
    });
    return sec("The tree, normalized", "σ = " + md(Fn.SIGMA), treeSvg(st), "sk") +
      sec(sym("σ′ = σ/√leaf"), "Algorithm 4, lines 6–7", tbl(["", "samples", "leaf = ‖b̃‖²", "√leaf", "σ′", "in range"], rows, { left: [0, 1] }) +
        wn("A leaf of " + md(lv[0].v, 1) + " means its two directions have Gram–Schmidt length √" + md(lv[0].v, 1) + " = " + md(Math.sqrt(lv[0].v), 2) + ", so a step of 1 there moves s by " + md(Math.sqrt(lv[0].v), 2) + "; drawing it with σ′ = σ/" + md(Math.sqrt(lv[0].v), 2) + " gives s the deviation σ along it."), "sk") +
      sec("Against the sampler's range", "[σ_min, σ_max] = [" + md(smin, 4) + ", " + md(smax, 4) + "]", bars, "gold");
  };

  function fftForm(p) {
    const out = [];
    for (let k = 0; k < 4; k++) {
      const th = (Math.PI * (2 * k + 1)) / 8;
      let re = 0, im = 0;
      for (let i = 0; i < N; i++) { re += p[i] * Math.cos(th * i); im += p[i] * Math.sin(th * i); }
      out.push(md(re, 2) + (im < 0 ? " − " : " + ") + md(Math.abs(im), 2) + "i");
    }
    return out;
  }
  VIEWS.keys = function (st) {
    const K = R.K, lv = Fn.leaves(K.tree);
    const s1 = Math.min.apply(null, lv.map((x) => x.sigma)), s2 = Math.max.apply(null, lv.map((x) => x.sigma));
    const rows = ["f", "g", "F", "G"].map((nm) => [{ v: nm, c: "l sk" }].concat(fftForm(K[nm]).map((v) => ({ v: v, c: "l" }))));
    return '<div class="two">' + sec("Private key", "kept by the signer",
      eq("B = [[g, −f], [G, −F]]") + eq("f = " + tup(K.f)) + eq("g = " + tup(K.g)) + eq("F = " + tup(K.F)) + eq("G = " + tup(K.G)) +
        eq("T: 7 nodes holding ℓ, 8 leaves σ′ ∈ [" + md(s1, 3) + ", " + md(s2, 3) + "]") + eq("encoded: <b>" + K.sk.length + " bytes</b>"), "sk") +
      sec("Public key", "published", eq("h = " + tup(K.h)) + eq("h = g·f⁻¹ mod 257") + eq("encoded: <b>" + K.pk.length + " bytes</b>") + bytesHtml(K.pk, "s"), "pk") + "</div>" +
      sec("B̂: the spec's FFT form", "values at e^(iπ(2k+1)/8), k = 0…3", tbl(["", "ζ₀", "ζ₁", "ζ₂", "ζ₃"], rows, { left: [0, 1, 2, 3, 4] }) +
        wn("The spec keeps B as B̂, the values of g, −f, G, −F at the complex roots of x⁸ + 1, because products and the tree are cheaper there. The other four roots are the complex conjugates of these, so they carry no new information. This page keeps coefficients, the same objects in another basis."), "sk");
  };

  VIEWS.salt = function () {
    const Sg = R.S;
    return sec("The message " + sym("m"), Sg.msg.length + " bytes, UTF-8", eq("“" + msgText.replace(/</g, "&lt;") + "”") + bytesHtml(Sg.msg, "m"), "msg") +
      sec("The salt " + sym("r"), "40 bytes, signing stream bytes 0–39", bytesHtml(Sg.r, "r") + wn("SHAKE-256 of the signing seed " + hexs(R.sseed) + " provides r and then every random byte the sampler uses. The spec only requires r to be uniform; the stream makes the page replayable."), "rnd");
  };

  function hashView(hp, input, label, compareC) {
    const rows = hp.chunks.map((ch, i) => {
      const q = Math.floor(ch.t / Q);
      return { cells: [i + 1, hx(ch.b0) + " " + hx(ch.b1), "256·" + ch.b0 + " + " + ch.b1 + " = " + grp(String(ch.t)), { v: ch.ok ? "✓" : "skip", c: ch.ok ? "ok" : "no" }, ch.ok ? grp(String(ch.t)) + " − " + q + "·257" : "", { v: ch.ok ? "<b>" + ch.c + "</b>" : "", c: "msg" }], cls: ch.ok ? "" : "bad" };
    });
    let h = sec(sym("SHAKE-256(r ‖ m)"), input.length + " bytes in", bytesHtml(input.slice(0, 40), "r") + '<div style="height:3px"></div>' + bytesHtml(input.slice(40), "m"), "msg");
    h += sec("16-bit chunks → " + sym("c"), "t < 65 535 = 255·257", tbl(["", "bytes", "t (big-endian)", "t < 65 535", "t mod 257", "cᵢ"], rows) + eq(label + " = <b>" + tup(hp.c) + "</b>" + (compareC ? (hp.c.join() === compareC.join() ? ' <span class="ok">= the signer\'s c ✓</span>' : ' <span class="no">≠ the signer\'s c ' + tup(compareC) + "</span>") : "")), "msg");
    return h;
  }
  VIEWS.hash = function () {
    const Sg = R.S, c2 = Sg.c.map(Fn.center), n = Fn.sqnorm(c2);
    return hashView(Sg.hp, Sg.r.concat(Sg.msg), "c", null) +
      sec("Why not (" + sym("c, 0") + ")?", "a long solution", eq("(c, 0) satisfies c + 0·h = c, and centered, c = " + tup(c2)) + eq("‖(c, 0)‖² = " + c2.map((v) => (v < 0 ? "(" + mi(v) + ")" : mi(v)) + "²").join(" + ") + " = <b>" + mi(n) + "</b>") +
        nbar(n, Math.max(n, Fn.BETA2) * 1.05, Fn.BETA2, "no", "‖(c, 0)‖² = " + mi(n), "⌊β²⌋ = " + Fn.BETA2) + wn("Drawn to scale. Any pair (c − s₂·h, s₂) solves the equation; the work is finding one that is short, and that needs the short basis."), "gold");
  };

  VIEWS.target = function () {
    const Sg = R.S, K = R.K, k = pick.coef;
    const tB0 = Fn.padd(Fn.pmul(Sg.t0, K.g), Fn.pmul(Sg.t1, K.G)), tB1 = Fn.padd(Fn.pmul(Sg.t0, Fn.pneg(K.f)), Fn.pmul(Sg.t1, Fn.pneg(K.F)));
    check(tB0.every((v, i) => Math.abs(v - Sg.c[i]) < 1e-6) && tB1.every((v) => Math.abs(v) < 1e-6), "t·B = (c, 0)");
    const picker = '<div class="picker"><span class="pl">coefficient:</span>' + Sg.c.map((v, j) => '<button data-pick="coef" data-v="' + j + '" class="' + (j === k ? "on" : "") + '">' + j + "</button>").join("") + "</div>";
    return sec(sym("c·F") + " and " + sym("c·f"), "integer products in Z[x]/(x⁸ + 1)", picker + eq("c·F = " + tup(Sg.cF)) + eq("c·f = " + tup(Sg.cf)) +
      eq("(c·F)" + subn(k) + " = " + termsLine(Sg.c, K.F, k) + " = <b>" + mi(Sg.cF[k]) + "</b>") + eq("(c·f)" + subn(k) + " = " + termsLine(Sg.c, K.f, k) + " = <b>" + mi(Sg.cf[k]) + "</b>") +
      wn("A minus sign marks a term cᵢ·F_j with i + j ≥ 8, which wraps past x⁷."), "msg") +
      sec(sym("t = (−c·F/q, c·f/q)"), "B⁻¹ = (1/q)·[[−F, f], [−G, g]]", eq("t₀ = −c·F/257 = " + tup(Sg.t0, (x) => md(x, 3))) + eq("t₁ = c·f/257 = " + tup(Sg.t1, (x) => md(x, 3))) +
        eq("check: t₀·g + t₁·G = " + tup(tB0, (x) => md(x, 3)) + " = c ✓") + eq("and t₀·(−f) + t₁·(−F) = " + tup(tB1, (x) => md(x, 3)) + " ✓"), "msg");
  };

  function slotGrid(st, mark, nodeSlots) {
    const Sg = R.S, tr = Sg.tries[Sg.tries.length - 1], t = Sg.t0.concat(Sg.t1), z = tr.z0.concat(tr.z1);
    let h = '<div class="slotgrid"><span class="sh"></span>';
    for (let i = 0; i < N; i++) h += '<span class="sh">x' + sup(i) + "</span>";
    for (let p = 0; p < 2; p++) {
      h += '<span class="sl">z' + subn(p) + "</span>";
      for (let i = 0; i < N; i++) {
        const ix = 8 * p + i, done = st.zKnown[ix], mu = st.centers[ix], moved = Math.abs(mu - t[ix]) > 1e-9;
        let cls = "slot" + (done ? "" : " wait") + (mark && mark.indexOf(ix) >= 0 ? " now" : "") + (moved ? " moved" : "") + (nodeSlots && nodeSlots.indexOf(ix) >= 0 ? " node" : "");
        h += '<div class="' + cls + '"><span class="zv">' + (done ? mi(z[ix]) : "?") + '</span><span class="mu">μ ' + md(mu, 2) + '</span><span class="tt">t ' + md(t[ix], 2) + "</span></div>";
      }
    }
    return h + "</div>" + wn("Each cell: the draw z (violet), the current target μ it was or will be drawn around, and the original t. μ differs from t once a correction above the cell has moved it.");
  }
  function samplerHtml(sz, label) {
    let h = eq("μ = " + md(sz.mu, 6) + ", ⌊μ⌋ = " + mi(sz.fl) + ", r = μ − ⌊μ⌋ = " + md(sz.r, 6) + ", σ′ = " + md(sz.sigma, 6) + ", ccs = σ_min/σ′ = " + md(sz.ccs, 6));
    sz.iters.forEach((it, j) => {
      const be = it.ber, prob = sz.ccs * Math.exp(-it.x), accept = be.accept;
      const z0 = it.z0, hi = z0 === 0 ? "2⁷²" : "RCDT[" + (z0 - 1) + "] = " + sci(Fn.RCDT[z0 - 1]), lo = z0 >= 18 ? "0" : "RCDT[" + z0 + "] = " + sci(Fn.RCDT[z0]);
      const top = be.rounds.map((r) => "byte " + r.byte + " vs " + r.zb + (r.w === 0 ? " (tie)" : "")).join(", then ");
      h += '<div class="szi ' + (accept ? "acc" : "rej") + '"><div class="szh"><b>iteration ' + (j + 1) + "</b><span>" + (accept ? '<span class="ok" style="color:var(--lavender)">accept</span>' : '<span style="color:var(--rose)">reject, draw again</span>') + "</span></div>" +
        eq("BaseSampler: u = 0x" + it.ubytes.map(hx).join("") + " ≈ " + sci(it.u) + " (9 bytes, big-endian). " + lo + " ≤ u < " + hi + ", so u is below " + z0 + " of the 18 table entries → <b>z₀ = " + z0 + "</b>") +
        eq("byte " + it.bbyte + " → b = " + it.bbyte + " & 1 = " + it.b + "; z = b + (2b − 1)·z₀ = <b>" + mi(it.z) + "</b>") +
        eq("x = (z − r)²/(2σ′²) − z₀²/(2σ_max²) = (" + mi(it.z) + " − " + md(sz.r, 6) + ")²/(2·" + md(sz.sigma, 6) + "²) − " + it.z0 + "²/(2·1.8205²) = " + md((it.z - sz.r) * (it.z - sz.r) / (2 * sz.sigma * sz.sigma), 5) + " − " + md((it.z0 * it.z0) / (2 * Fn.SIGMA_MAX * Fn.SIGMA_MAX), 5) + " = " + md(it.x, 5)) +
        eq("BerExp: accept with probability ccs·e^(−x) ≈ " + md(prob, 4) + "; s = ⌊x/ln 2⌋ = " + be.s + ", ApproxExp → 2⁶⁴·ccs·e^(−x) ≈ " + grp(be.z.toString()) + "; " + top + " → " + (accept ? "byte smaller: accept" : "byte larger: reject")) + "</div>";
    });
    h += eq("<b>" + label + " = z + ⌊μ⌋ = " + mi(sz.z - sz.fl) + " + (" + mi(sz.fl) + ") = " + mi(sz.z) + "</b>");
    return h;
  }
  VIEWS.leaf = function (st) {
    const e = st.ev, sl = Fn.SLOTS.leaf[e.path], which = pick.samp;
    const names = [slotName(sl[0]), slotName(sl[1])];
    const picker = '<div class="picker"><span class="pl">sample:</span>' + names.map((nm, i) => '<button data-pick="samp" data-v="' + i + '" class="' + (i === which ? "on" : "") + '">' + nm + "</button>").join("") + "</div>";
    return sec("The walk", "leaf " + st.leafNo + " of 8", treeSvg(st), "rnd") + sec("All 16 coordinates", "z ≈ t", slotGrid(st, st.slots), "rnd") +
      sec("SamplerZ(" + sym("μ, σ′") + ")", "Algorithm 15", picker + samplerHtml(e.sz[which], names[which]) + wn("The sampler draws from a fixed half-Gaussian of deviation σ_max = 1.8205 (BaseSampler), then keeps or rejects the draw so that what comes out is the Gaussian around μ with deviation σ′. ccs scales the acceptance so the running time does not depend on σ′."), "rnd");
  };
  VIEWS.update = function (st) {
    const e = st.ev, n = e.n, j = Math.min(pick.coef, n - 1), lab = Fn.SLOTS.labels[e.path], nodeSlots = lab[0].map((s) => 8 * s[0] + s[1]);
    const picker = '<div class="picker"><span class="pl">coefficient of t₀′:</span>' + e.t0p.map((v, i) => '<button data-pick="coef" data-v="' + i + '" class="' + (i === j ? "on" : "") + '">' + i + "</button>").join("") + "</div>";
    const T = terms(e.diff, e.l, j), sum = T.reduce((a, t) => a + t.v, 0);
    check(Math.abs(sum - e.prod[j]) < 1e-9 && Math.abs(e.t0[j] + e.prod[j] - e.t0p[j]) < 1e-9, "update");
    const fmt = (x) => md(x, 3);
    return sec("The walk", "correction " + st.updNo + " of 7", treeSvg(st), "sk") + sec("All 16 coordinates", "this node's t₀ cells underlined", slotGrid(st, null, nodeSlots), "rnd") +
      sec(sym("t₀′ = t₀ + (t₁ − z₁)·ℓ"), "Algorithm 11, line 10, degree " + n, picker + eq("t₀ = " + tup(e.t0, fmt)) + eq("t₁ = " + tup(e.t1, fmt)) + eq("z₁ = " + tup(e.z1)) +
        eq("t₁ − z₁ = " + tup(e.diff, fmt)) + eq("ℓ = " + tup(e.l, fmt)) + eq("(t₁ − z₁)·ℓ = " + tup(e.prod, fmt)) + eq("<b>t₀′ = " + tup(e.t0p, fmt) + "</b>") +
        eq("coefficient " + j + ": " + termsLine(e.diff, e.l, j, "", "", fmt) + " = " + fmt(e.prod[j]) + ", so t₀′ = " + fmt(e.t0[j]) + " + " + fmt(e.prod[j]) + " = <b>" + fmt(e.t0p[j]) + "</b>") +
        wn("t₀ and t₁ here are this node's own halves: its parent split them out of a larger target, even coefficients first."), "sk");
  };

  VIEWS.s = function () {
    const Sg = R.S, K = R.K, tr = Sg.tries[Sg.tries.length - 1];
    const chk = Fn.padd(Sg.s1, Fn.pmulq(Sg.s2, K.h)).map(Fn.modq);
    check(chk.join() === Sg.c.join(), "s1 + s2 h = c");
    return sec("Products with the private key", "exact integers", eq("z₀·g = " + tup(tr.zg)) + eq("z₁·G = " + tup(tr.zG)) + eq("z₀·f = " + tup(tr.zf)) + eq("z₁·F = " + tup(tr.zF)), "sk") +
      sec(sym("s = (c, 0) − z·B"), "", eq("<b>s₁ = c − z₀·g − z₁·G = " + tup(Sg.s1) + "</b>") + eq("<b>s₂ = z₀·f + z₁·F = " + tup(Sg.s2) + "</b>") +
        eq("check: s₁ + s₂·h mod q = " + tup(chk) + ' <span class="ok">= c ✓</span>') + wn("Compare c = " + tup(Sg.c) + ": s₁ is c minus a lattice point that lies close to (c, 0)."), "sig");
  };

  VIEWS.norm = function () {
    const Sg = R.S, mx = Math.max.apply(null, Sg.tries.map((t) => t.norm).concat([Fn.BETA2])) * 1.08;
    let bars = "";
    Sg.tries.forEach((t, i) => { bars += nbar(t.norm, mx, Fn.BETA2, t.norm <= Fn.BETA2 ? "ok" : "no", "try " + (i + 1) + ": ‖s‖² = " + mi(t.norm), t.norm <= Fn.BETA2 ? "kept" : "resampled"); });
    const sq = (p) => p.map((v) => (v < 0 ? "(" + mi(v) + ")" : mi(v)) + "²").join(" + ");
    return sec("‖(" + sym("s₁, s₂") + ")‖²", "", eq("s₁: " + sq(Sg.s1) + " = " + mi(Fn.sqnorm(Sg.s1))) + eq("s₂: " + sq(Sg.s2) + " = " + mi(Fn.sqnorm(Sg.s2))) +
      eq("total <b>" + mi(Sg.norm) + "</b> ≤ ⌊β²⌋ = " + Fn.BETA2 + " ✓"), "sig") +
      sec("Every try", "to scale; the gold line is ⌊β²⌋", bars + wn("Each try reruns ffSampling on the same t with fresh sampler bytes. The expected ‖s‖² is 16σ² = " + mi(Math.round(16 * Fn.SIGMA * Fn.SIGMA)) + "."), "gold");
  };

  function bitsHtml(bits, spans, flip) {
    let h = '<div class="bitrow">';
    let c = 0;
    for (let i = 0; i < bits.length; i++) {
      let cls = "bit pad";
      if (spans && c < spans.length && i >= spans[c][0] && i < spans[c][1]) {
        const off = i - spans[c][0];
        cls = "bit " + (off === 0 ? "sg" : off < 8 ? "lo" : "un");
      }
      if (i === flip) cls = "bit flip";
      h += '<span class="' + cls + '">' + bits[i] + "</span>";
      if (spans && c < spans.length && i === spans[c][1] - 1) { h += '<span class="bit gap"></span>'; c++; }
    }
    return h + "</div>";
  }
  VIEWS.compress = function () {
    const Sg = R.S, rows = Sg.s2.map((v, i) => {
      const a = Math.abs(v), lo = (a & 127).toString(2).padStart(7, "0"), un = "0".repeat(a >> 7) + "1";
      return [{ v: "s₂[" + i + "]", c: "l" }, { v: mi(v), c: "sig" }, v < 0 ? "1" : "0", lo, un, { v: (v < 0 ? "1" : "0") + lo + un, c: "l" }];
    });
    const spans = [];
    let p = 0;
    Sg.s2.forEach((v) => { const k = 9 + (Math.abs(v) >> 7); spans.push([p, p + k]); p += k; });
    const sig = Sg.sig;
    return sec(sym("Compress(s₂)"), "Algorithm 17", tbl(["", "value", "sign", "low 7 bits of |v|", "unary", "code"], rows, { left: [0, 5] }) + bitsHtml(Sg.bits, spans) +
      wn('Bits by field: <span style="color:var(--violet)">sign</span>, <span style="color:var(--ion)">low 7 bits</span>, <span style="color:var(--ember)">unary high part</span>. 72 bits fill exactly 9 bytes, so there is no padding.'), "sig") +
      sec("The signature", Fn.SBYTELEN + " bytes", '<div class="layout"><div class="hd" style="width:6%">0x33</div><div class="r" style="width:74%">r · 40 bytes</div><div class="s" style="width:20%">s · 9 bytes</div></div>' +
        bytesHtml(sig.slice(0, 1), "hd") + '<div style="height:3px"></div>' + bytesHtml(sig.slice(1, 41), "r") + '<div style="height:3px"></div>' + bytesHtml(sig.slice(41), "s") +
        wn("Header 0x33 = 0011 0011: format bits 01 (compressed), then n = 2³. Falcon-512's signature is 666 bytes in the same layout."), "gold");
  };

  VIEWS.parse = function () {
    const V = R.V, sig = V.input.sig, dc = V.dec;
    const flip = V.input.flip !== undefined ? 41 : -1;
    let h = sec("Received", sig.length + " bytes" + (mode === "message" ? ", message altered" : ""), eq("message: “" + new TextDecoder().decode(new Uint8Array(V.input.msg)).replace(/</g, "&lt;") + "”") +
      bytesHtml(sig.slice(0, 1), "hd") + '<div style="height:3px"></div>' + bytesHtml(sig.slice(1, 41), "r") + '<div style="height:3px"></div>' + bytesHtml(sig.slice(41), "s", flip >= 0 ? 0 : -1) +
      eq("header " + "0x" + hx(sig[0]) + (sig[0] === 0x33 ? ' <span class="ok">= 0x33 ✓</span>' : ' <span class="no">≠ 0x33</span>') + ", length " + sig.length + (sig.length === Fn.SBYTELEN ? ' <span class="ok">= 50 ✓</span>' : "")), "sig");
    h += sec(sym("Decompress(s)"), "Algorithm 18", bitsHtml(V.bits, dc.spans || [], V.input.flip) +
      (dc.s ? eq("<b>s₂ = " + tup(dc.s) + "</b> ✓ (the only valid encoding of these values)") : eq('<span class="no">⊥: ' + (dc.why === "minus zero" ? "coefficient " + dc.at + " is encoded as −0, which is not allowed" : dc.why) + "</span>")) +
      (V.input.forged ? wn("<em>The forger chose s₂ = " + tup(V.input.forged) + " without the private key.</em>") : "") +
      (V.input.flip !== undefined ? wn("<em>The flipped bit (rose) is the lowest magnitude bit of the first coefficient.</em>") : ""), V.s2 ? "sig" : "no");
    return h;
  };
  VIEWS.rehash = function () {
    const V = R.V;
    return hashView(V.hp, V.r.concat(V.input.msg), "c", R.S.c);
  };
  VIEWS.vs1 = function () {
    const V = R.V, K = R.K, s2 = V.s2, h = K.h, k = pick.out;
    let g = '<div class="tscroll"><table class="tbl"><tr><th class="l">adds to x^(i+j mod 8)</th>' + h.map((v, j) => "<th>h" + subn(j) + " = " + v + "</th>").join("") + "</tr>";
    for (let i = 0; i < N; i++) {
      g += '<tr><td class="l sig">s₂[' + i + "] = " + mi(s2[i]) + "</td>";
      for (let j = 0; j < N; j++) {
        const kk = (i + j) % N, wrap = i + j >= N, on = kk === k, v = (wrap ? -1 : 1) * s2[i] * h[j];
        g += '<td class="' + (on ? "ink" : "dimc") + '" style="' + (on ? "background:rgba(255,124,246,0.14);" : "") + (wrap ? "font-style:italic;box-shadow:inset 0 0 0 1px rgba(255,100,138,0.28);" : "") + '">' + mi(v) + "</td>";
      }
      g += "</tr>";
    }
    g += "</table></div>";
    const T = terms(s2, h, k), raw = T.reduce((a, t) => a + t.v, 0);
    check(Fn.modq(raw) === V.s2h[k], "s2 h coefficient");
    const picker = '<div class="picker"><span class="pl">coefficient:</span>' + h.map((v, j) => '<button data-pick="out" data-v="' + j + '" class="' + (j === k ? "on" : "") + '">' + j + "</button>").join("") + "</div>";
    return sec(sym("s₂·h") + " in " + sym("Z₂₅₇[x]/(x⁸ + 1)"), "the 64 products", picker + g + wn("Highlighted: the eight products that land on x" + sup(k) + ". Each cell is what s₂ᵢ·hⱼ adds to x^((i + j) mod 8). Italic cells with a rose outline have i + j ≥ 8: the product wrapped past x⁷, so it is added with its sign flipped.") +
      eq("(s₂·h)" + subn(k) + " = " + termsLine(s2, h, k) + " = " + mi(raw) + " ≡ <b>" + V.s2h[k] + "</b> mod 257"), "pk") +
      sec(sym("s₁ = c − s₂·h mod q"), "centered into −128 … 128", eq("s₂·h mod q = " + tup(V.s2h)) + eq("c = " + tup(V.c)) + eq("c − s₂·h mod 257 = " + tup(V.c.map((v, i) => Fn.modq(v - V.s2h[i])))) +
        eq("<b>s₁ = " + tup(V.s1) + "</b>" + (mode === "genuine" ? (V.s1.join() === R.S.s1.join() ? ' <span class="ok">= the signer\'s s₁ ✓</span>' : "") : "")), "sig");
  };
  VIEWS.verdict = function () {
    const V = R.V;
    if (!V.s2) return sec("Verdict", "", '<span class="verdict no">✗ reject: invalid encoding</span>', "no");
    const mx = Math.max(V.norm, Fn.BETA2, R.S.norm) * 1.08, sq = (p) => p.map((v) => (v < 0 ? "(" + mi(v) + ")" : mi(v)) + "²").join(" + ");
    let h = sec("‖(" + sym("s₁, s₂") + ")‖²", "the verifier's own numbers", eq("s₁: " + sq(V.s1) + " = " + mi(Fn.sqnorm(V.s1))) + eq("s₂: " + sq(V.s2) + " = " + mi(Fn.sqnorm(V.s2))) +
      eq("total <b>" + mi(V.norm) + "</b> " + (V.accept ? "≤ " : "> ") + Fn.BETA2) + nbar(V.norm, mx, Fn.BETA2, V.accept ? "ok" : "no", "this signature: " + mi(V.norm), "⌊β²⌋ = " + Fn.BETA2) +
      (mode !== "genuine" ? nbar(R.S.norm, mx, Fn.BETA2, "ok", "the genuine signature: " + mi(R.S.norm), "for comparison") : ""), V.accept ? "ok" : "no");
    h += sec("Verdict", "", '<span class="verdict ' + (V.accept ? "ok" : "no") + '">' + (V.accept ? "✓ accept" : "✗ reject") + "</span>", V.accept ? "ok" : "no");
    return h;
  };

  function renderWork(st) {
    $("wSub").textContent = st.sub.replace(/<[^>]+>/g, "");
    let h = ksBoxes(st);
    try { h += VIEWS[st.view.type](st); }
    catch (err) { console.error(err); h += sec("Error", "", "<pre>" + String(err && err.stack) + "</pre>", "no"); }
    $("wbody").innerHTML = h;
  }

  /* ── side panels ── */
  function kRow(nm, a, cls) {
    return '<div class="kr ' + cls + '"><span class="kn">' + nm + "</span>" + (a ? a.map((v) => '<span class="kc">' + mi(v) + "</span>").join("") : new Array(8).fill('<span class="kc empty">·</span>').join("")) + "</div>";
  }
  function renderSide(st) {
    const K = R.K, Sg = R.S, V = R.V, kn = st.known, at = (id) => st.index >= S.findIndex((s) => s.id === id);
    let h = '<div class="bmini"><span>g</span><span>−f</span><span>G</span><span>−F</span></div>';
    h += kRow("f", kn.has("f") ? K.f : null, "sk") + kRow("g", kn.has("g") ? K.g : null, "sk") + kRow("F", kn.has("F") ? K.F : null, "sk") + kRow("G", kn.has("G") ? K.G : null, "sk");
    h += '<div class="kl"><span>f·G − g·F = q</span>' + (at("up8") ? '<span class="ok">✓ ' + tup(K.ntru) + "</span>" : '<span class="fut">pending</span>') + "</div>";
    const lv = Fn.leaves(K.tree);
    h += '<div class="kl"><span>Falcon tree T</span>' + (at("leaves") ? '<span class="ok">7 nodes, 8 leaves</span>' : at("ldl8") ? "<b>building</b>" : '<span class="fut">pending</span>') + "</div>";
    if (at("leaves")) h += '<div class="kl"><span>σ′ range</span><b>' + md(Math.min.apply(null, lv.map((x) => x.sigma)), 3) + " … " + md(Math.max.apply(null, lv.map((x) => x.sigma)), 3) + "</b></div>";
    h += '<div class="kl"><span>stored</span>' + (at("privkey") ? "<b>25 bytes</b>" : '<span class="fut">—</span>') + "</div>";
    if (at("privkey")) h += '<div class="hex"><span class="hd">' + hx(K.sk[0]) + "</span>" + hexs(K.sk.slice(1)) + "</div>";
    $("skp").innerHTML = h;
    $("skSub").textContent = at("keys") ? "B and T" : kn.has("f") ? "attempt " + K.attempts.length : "—";
    let p = kRow("h", kn.has("h") ? K.h : null, "pk") + '<div class="kl"><span>h = g·f⁻¹ mod q</span>' + (kn.has("h") ? '<span class="ok">✓ h·f ≡ g</span>' : '<span class="fut">pending</span>') + "</div>";
    p += '<div class="kl"><span>encoded</span>' + (kn.has("h") ? "<b>10 bytes</b>" : '<span class="fut">—</span>') + "</div>";
    if (kn.has("h")) p += '<div class="hex"><span class="hd">' + hx(K.pk[0]) + "</span>" + hexs(K.pk.slice(1)) + "</div>";
    $("pkp").innerHTML = p;
    $("pkSub").textContent = kn.has("h") ? "h" : "—";
    const done = at("compress");
    let g = '<div class="layout" style="opacity:' + (done ? 1 : 0.35) + '"><div class="hd" style="width:8%">33</div><div class="r" style="width:72%">r · 40</div><div class="s" style="width:20%">s · 9</div></div>';
    g += kRow("s₂", kn.has("s2") ? Sg.s2 : null, "sig") + '<div class="kl"><span>‖(s₁, s₂)‖²</span>' + (at("norm") ? '<span class="ok">' + mi(Sg.norm) + " ≤ " + Fn.BETA2 + "</span>" : '<span class="fut">pending</span>') + "</div>";
    g += '<div class="kl"><span>tries</span>' + (at("norm") ? "<b>" + Sg.tries.length + "</b>" : '<span class="fut">—</span>') + "</div>";
    if (done) g += '<div class="hex"><span class="hd">33</span><span class="r">' + hexs(Sg.sig.slice(1, 41)) + '</span><span class="s">' + hexs(Sg.sig.slice(41)) + "</span></div>";
    $("sgp").innerHTML = g;
    $("sgSub").textContent = done ? Fn.SBYTELEN + " bytes" : "—";
    const ver = st.group === "ver", vi = st.id;
    const order = ["parse", "rehash", "s1", "verdict"], pos = ver ? order.indexOf(vi) : -1;
    const items = [
      { l: "header 0x33, 50 bytes", ok: V.why !== "format", at: 0 },
      { l: "s₂ decodes uniquely", ok: !!V.s2, at: 0 },
      { l: "c = HashToPoint(r ‖ m)", ok: true, at: 1 },
      { l: "s₁ = c − s₂·h mod q", ok: true, at: 2 },
      { l: "‖(s₁, s₂)‖² ≤ " + Fn.BETA2, ok: !!V.accept, at: 3 },
    ];
    let c = "";
    let stop = false;
    items.forEach((it) => {
      const shown = ver && pos >= it.at && !stop;
      const cls = !shown ? "fut" : it.ok ? "ok" : "no";
      c += '<div class="ckr ' + cls + '"><span class="m">' + (!shown ? "·" : it.ok ? "✓" : "✗") + '</span><span class="l">' + it.l + (it.at === 4 && shown ? " → " + mi(V.norm) : "") + "</span></div>";
      if (shown && !it.ok) stop = true;
    });
    if (vi === "verdict") c += '<div class="ckhead"><span class="verdict ' + (V.accept ? "ok" : "no") + '">' + (V.accept ? "✓ accepted" : "✗ rejected") + "</span></div>";
    $("ck").innerHTML = c;
    $("ckSub").textContent = { genuine: "genuine input", message: "altered message", bitflip: "flipped bit", forge: "forged" }[mode];
  }

  /* ── the tray ── */
  function firstStepWith(id) { return S.findIndex((s) => s.key.indexOf(id) >= 0); }
  const TRAYS = {
    spec: function (st) {
      let h = '<div class="tm-here">This step: <b>' + st.title + "</b>. " + (st.key.length ? "It establishes " + st.key.map((id) => KEYSTONES.find((k) => k.id === id).name.toLowerCase()).join(" and ") + "." : "It serves the cornerstones below.") + "</div>";
      h += '<div class="tr-sec"><div class="tr-h">The idea<span class="d">hash-and-sign over NTRU lattices</span></div>' +
        '<p class="tr-p">A Falcon signature on m is a salt r and a <b>short</b> pair (s₁, s₂) with <b>s₁ + s₂·h ≡ c</b>, where c is m hashed with r. Anyone can check the equation and the length with the public key h. Producing such a pair needs a short basis of the lattice h defines, and only the signer has one.</p></div>';
      h += '<div class="tr-sec"><div class="tr-h">Cornerstones<span class="d">click to jump to where each is established</span></div>';
      KEYSTONES.forEach((k) => {
        const i = firstStepWith(k.id);
        h += '<div class="ksl' + (st.key.indexOf(k.id) >= 0 ? " now" : "") + '"' + (i >= 0 ? ' data-go="' + i + '"' : "") + '><div class="kt"><span>◆</span>' + k.name + '<span class="go">' + (i >= 0 ? "step " + (i + 1) : "not reached: decoding failed") + '</span></div><div class="kf">' + k.f + '</div><div class="kw">' + k.why + "</div></div>";
      });
      h += "</div>";
      h += '<div class="tr-sec"><div class="tr-h">Why it works</div><ul class="tm-notes">' +
        "<li><b>h hides f and g.</b> For short f, g, h = g·f⁻¹ mod q looks random; recovering a short basis from it is the NTRU problem.</li>" +
        "<li><b>A short basis makes short preimages.</b> The target t = (c, 0)·B⁻¹ solves the equation exactly; rounding it to an integer z near t makes (t − z)·B short, and z·B is in the lattice, so the equation survives.</li>" +
        "<li><b>The rounding must be random.</b> Deterministic rounding leaks the shape of B; NTRUSign was broken that way. ffSampling draws z from a discrete Gaussian, so s follows a distribution that depends only on σ, not on B.</li>" +
        "<li><b>The tree makes it fast.</b> ffLDL* arranges B's Gram–Schmidt data so the sampler works on halves, quarters and so on, like an FFT: O(n log n) instead of O(n²).</li>" +
        "<li><b>The bound separates.</b> Honest pairs have ‖s‖² near 2nσ² and fall below ⌊β²⌋; a pair built from h alone is long.</li>" +
        "<li><b>The salt keeps targets fresh.</b> Two short answers to one c would differ by a short lattice vector.</li></ul></div>";
      h += '<div class="tr-sec"><div class="tr-h">The algorithms<span class="d">numbered as in the spec</span></div><ul class="tm-notes">' +
        "<li><b>Keygen (4)</b>: NTRUGen (5) samples f, g and checks them; NTRUSolve (6) with Reduce (7) finds F, G; ffLDL* (8, 9) builds the tree; h = g·f⁻¹.</li>" +
        "<li><b>Sign (10)</b>: HashToPoint (3), the target, ffSampling (11) with SamplerZ (15) and its BaseSampler (12), ApproxExp (13), BerExp (14); the norm check; Compress (17).</li>" +
        "<li><b>Verify (16)</b>: Decompress (18), HashToPoint, s₁ = c − s₂·h, the norm check.</li></ul></div>";
      h += '<div class="tr-sec"><div class="tr-h">Security rests on</div><ul class="tm-notes">' +
        "<li><b>Key recovery</b> means finding short f, g from h: the NTRU assumption.</li>" +
        "<li><b>Forgery</b> means finding a short (s₁, s₂) with s₁ + s₂·h ≡ c for a fresh c: a short-vector problem on the NTRU lattice, in the random-oracle model.</li>" +
        "<li><b>The sampler</b> must be close to an ideal Gaussian; the spec bounds the gap by a Rényi divergence, which is what σ<sub>min</sub> and the 72-bit tables are for.</li>" +
        "<li>At n = 8 none of this holds: the lattice has dimension 16 and is solved instantly.</li></ul></div>";
      return h;
    },
    tree: function (st) {
      const lv = Fn.leaves(R.K.tree);
      let h = treeSvg(st, { narrow: true });
      h += '<div class="tr-sec"><div class="tr-h">What the tree holds</div><ul class="tm-notes">' +
        "<li><b>Each node</b> holds ℓ = L₁₀ of an LDL* decomposition: the root's for B·B*, its children's for the two halves of each diagonal entry, and so on (Algorithms 8, 9).</li>" +
        "<li><b>Each leaf</b> holds a squared Gram–Schmidt length of B, two of B's 16 rows per leaf, and after normalization σ′ = σ/√leaf.</li>" +
        "<li><b>ffSampling</b> visits right before left: it settles a node's z₁ in its right subtree, corrects t₀ with ℓ, then settles z₀ in its left subtree.</li>" +
        "<li><b>Leaves map to coefficients</b> through the splits: the rightmost leaf draws z₁[3] and z₁[7], the leftmost z₀[0] and z₀[4].</li></ul></div>";
      h += '<div class="tr-sec"><div class="tr-h">Leaves</div>' + tbl(["", "samples", "leaf", "σ′"], lv.map((x, i) => [{ v: i + 1, c: "l" }, { v: slotName(Fn.SLOTS.leaf[x.path][0]) + ", " + slotName(Fn.SLOTS.leaf[x.path][1]), c: "l rnd" }, md(x.v, 2), { v: md(x.sigma, 4), c: "sk" }]), { left: [0, 1] }) + "</div>";
      return h;
    },
    key: function () {
      let h = '<div class="tr-sec"><div class="tr-h">Colours<span class="d">each hue means one thing</span></div><div class="lg-grid">' +
        '<span class="sw sk"></span><b>pearl</b><span>the private key: f, g, F, G, B, the tree</span>' +
        '<span class="sw pk"></span><b>ember</b><span>the public key h and the long basis</span>' +
        '<span class="sw msg"></span><b>sky</b><span>the message side: m, c, the target t</span>' +
        '<span class="sw rnd"></span><b>violet</b><span>randomness: seeds, the salt r, sampler draws, z</span>' +
        '<span class="sw sig"></span><b>blue</b><span>the signature: s₁, s₂, its bytes</span>' +
        '<span class="sw gold"></span><b>magenta</b><span>a cornerstone ◆, a bound, a header byte</span>' +
        '<span class="sw ok"></span><b>lilac</b><span>a check that passed</span>' +
        '<span class="sw no"></span><b>rose</b><span>a check that failed, or an altered value</span></div></div>';
      h += '<div class="tr-sec"><div class="tr-h">Cells</div><div class="lg-cells">' +
        '<span class="poly-cell sk out">5</span><span>computed in this step</span>' +
        '<span class="poly-cell sk in">5</span><span>read in this step</span>' +
        '<span class="poly-cell rnd hot">5</span><span>drawn by the sampler in this step</span>' +
        '<span class="poly-cell sig bad">5</span><span>altered between signer and verifier</span>' +
        '<span class="poly-cell empty">·</span><span>not computed yet</span></div></div>';
      h += '<div class="tr-sec"><div class="tr-h">Notation</div><div class="lg-nt">' +
        '<span class="sym">x⁸ = −1</span><span>the ring rule: products wrap with a sign</span>' +
        '<span class="sym">a*</span><span>the adjoint a(1/x) = (a₀, −a₇, −a₆, …, −a₁); its FFT values are the complex conjugates of a\'s</span>' +
        '<span class="sym">a(−x), a(x²)</span><span>flip the odd coefficients; spread a into the even slots of twice the degree</span>' +
        '<span class="sym">N(a)</span><span>the field norm a₀² − x·a₁², a in half the degree</span>' +
        '<span class="sym">‖a‖²</span><span>the sum of squared coefficients</span>' +
        '<span class="sym">⌊·⌉</span><span>rounding to the nearest integer</span>' +
        '<span class="sym">ζ</span><span>a root of x⁸ + 1: mod 257 in the NTT, complex in the FFT</span>' +
        '<span class="sym">z₁[3]</span><span>coefficient 3 of z₁</span>' +
        '<span class="sym">b̃</span><span>a Gram–Schmidt vector of B</span>' +
        '<span class="sym">◆</span><span>a cornerstone: a key object or formula</span></div></div>';
      return h;
    },
  };
  function renderTray() {
    const st = S[cur];
    $("colLeft").classList.toggle("traying", !!trayTab);
    document.querySelectorAll("#launch button").forEach((b) => b.classList.toggle("on", b.dataset.t === trayTab));
    if (!trayTab) return;
    $("trayTitle").textContent = { spec: "Spec", tree: "Falcon tree", key: "Legend" }[trayTab];
    $("traySub").textContent = { spec: "key components and ideas", tree: "ffLDL* and ffSampling", key: "colours, cells, symbols" }[trayTab];
    $("trayBody").innerHTML = TRAYS[trayTab](st);
  }
  function openTray(t) { trayTab = trayTab === t ? null : t; renderTray(); }

  /* ── the drawer: parameters, seeds, self-test ── */
  function drawer() {
    const d = $("dsheet");
    let h = '<button class="btn close" id="dClose">Close <span class="k">Esc</span></button><h3>Parameters &amp; tests</h3><p class="q">Falcon v1.2 run at n = 8, q = 257. Everything the page prints is computed in this browser from the two seeds below.</p>';
    h += "<h4>Parameters</h4><table><tr><th>name</th><th>formula</th><th>this page</th><th>Falcon-512</th></tr>" + paramRows().map((r) => "<tr><td>" + r[0] + "</td><td>" + r[1] + "</td><td>" + r[2] + "</td><td>" + r[3] + "</td></tr>").join("") + "</table>";
    h += "<h4>Departures from Falcon-512</h4><ul>" +
      "<li><b>Size.</b> n = 8 and q = 257; x⁸ + 1 has the roots ±2, ±8, ±32, ±128 mod 257, so the NTT works as in Falcon. σ<sub>min</sub> is the n = 8 value of the Falcon team's Python reference; σ and ⌊β²⌋ follow the spec's formulas.</li>" +
      "<li><b>f and g.</b> Each coefficient sums 8 draws of SamplerZ(0, 1.658). The spec's recipe (3.29), 4096/n draws with σ* = 1.17·√(q/8192), would give σ* = 0.207 at q = 257, too small to stay Gaussian. Falcon-512 also sums 8 draws.</li>" +
      "<li><b>Representation.</b> Coefficients rather than FFT values; the spec notes ffSampling can run either way. split and merge are even and odd coefficients, and products are taken mod x⁸ + 1. NTRUSolve's Reduce computes its quotient exactly.</li>" +
      "<li><b>Encoding.</b> The public key packs h at 9 bits a coefficient (q < 2⁹) instead of 14; the private key and the signature use the spec's formats unchanged.</li>" +
      "<li><b>Randomness.</b> SHAKE-256 of a seed, read as one byte stream, replaces the system RNG and the ChaCha20 sampler PRNG of the reference code, so a run replays exactly.</li>" +
      "<li><b>Byte order.</b> UniformBits(72) reads its 9 bytes big-endian, the order under which the spec's 16 SamplerZ test vectors (Table 3.2) reproduce; the self-test runs them.</li></ul>";
    h += '<h4>Seeds</h4><div class="seedrow"><label>key seed</label><input id="kIn" value="' + hexs(kseed) + '" spellcheck="false"><label>signing seed</label><input id="sIn" value="' + hexs(sseed) + '" spellcheck="false"><button class="btn" id="seedApply">Apply</button><button class="btn" id="seedDefault">Defaults</button></div><p class="q">16 hex digits each. The defaults show a key that needed ' + R.K.attempts.length + " attempts and a signature that needed " + R.S.tries.length + " tries.</p>";
    h += '<h4>Keys</h4><div class="kbds"><kbd>→ Space</kbd> step <kbd>←</kbd> back <kbd>Enter</kbd> run <kbd>R</kbd> reset <kbd>K</kbd> new key <kbd>N</kbd> new signature <kbd>V</kbd> next verifier input <kbd>S</kbd> spec <kbd>T</kbd> tree <kbd>L</kbd> legend <kbd>?</kbd> this sheet <kbd>Esc</kbd> close</div>';
    h += '<h4>Self-test</h4><p class="q">The spec\'s SamplerZ vectors, SHAKE-256 known answers, and fresh keys and signatures checked against the identities the page relies on.</p><div id="selftest"><button class="btn primary" id="runTest">Run the self-test</button></div>';
    h += '<h4>Source</h4><p class="q">Falcon: Fast-Fourier Lattice-based Compact Signatures over NTRU, specification v1.2, <a href="https://falcon-sign.info/falcon.pdf" target="_blank" rel="noopener">falcon-sign.info/falcon.pdf</a>.</p>';
    d.innerHTML = h;
    $("drawer").classList.add("open");
  }
  function closeDrawer() { $("drawer").classList.remove("open"); }
  function parseHex(s) { s = s.trim().toLowerCase(); if (!/^[0-9a-f]{16}$/.test(s)) return null; const out = []; for (let i = 0; i < 16; i += 2) out.push(parseInt(s.slice(i, i + 2), 16)); return out; }
  function selfTest() {
    const res = [], ok = (c, what) => res.push([!!c, what]);
    const toHex = (a) => Array.from(a).map(hx).join("");
    ok(toHex(new Fn.Stream([]).read(16)) === "46b9dd2b0ba88d13233b3feb743eeb24", "SHAKE-256(\"\") known answer");
    ok(toHex(new Fn.Stream([97, 98, 99]).read(16)) === "483366601360a8771c6863080cc4114d", "SHAKE-256(\"abc\") known answer");
    const KAT = [[-91.90471153063714, 1.7037990414754918, "0fc5442ff043d66e91d1eacac64ea5450a22941edc6c", -92], [-8.322564895434937, 1.7037990414754918, "f4da0f8d8444d1a77265c2ef6f98bbbb4bee7db8d9b3", -8],
      [-19.096516109216804, 1.7035823083824078, "db47f6d7fb9b19f25c36d6b9334d477a8bc0be68145d", -20], [-11.335543982423326, 1.7035823083824078, "ae41b4f5209665c74d00dcc1a8168a7bb516b3190cb42c1ded26cd52aed770eca7dd334e0547bcc3c163ce0b", -12],
      [7.9386734193997555, 1.6984647769450156, "31054166c1012780c603ae9b833cec73f2f41ca5807cc89c92158834632f9b1555", 8], [-28.990850086867255, 1.6984647769450156, "737e9d68a50a06dbbc6477", -30],
      [-9.071257914091655, 1.6980782114808988, "a98ddd14bf0bf22061d632", -10], [-43.88754568839566, 1.6980782114808988, "3cbf6818a68f7ab9991514", -41],
      [-58.17435547946095, 1.7010983419195522, "6f8633f5bfa5d26848668e3d5ddd46958e97630410587c", -61], [-43.58664906684732, 1.7010983419195522, "272bc6c25f5c5ee53f83c43a361fbc7cc91dc783e20a", -46],
      [-34.70565203313315, 1.7009387219711465, "45443c59574c2c3b07e2e1d9071e6d133dbe32754b0a", -34], [-44.36009577368896, 1.7009387219711465, "6ac116ed60c258e2cbaeab728c4823e6da36e18d08da5d0cc104e21cc7fd1f5ca8d9dbb675266c928448059e", -44],
      [-21.783037079346236, 1.6958406126012802, "68163bc1e2cbf3e18e7426", -23], [-39.68827784633828, 1.6958406126012802, "d6a1b51d76222a705a0259", -40],
      [-18.488607061056847, 1.6955259305261838, "f0523bfaa8a394bf4ea5c10f842366fde286d6a30803", -22], [-48.39610939101591, 1.6955259305261838, "87bd87e63374cee62127fc6931104aab64f136a0485b", -50]];
    let kat = 0;
    KAT.forEach((v) => {
      const bytes = [];
      for (let i = 0; i < v[2].length; i += 2) bytes.push(parseInt(v[2].slice(i, i + 2), 16));
      const src = { pos: 0, read(k) { const o = bytes.slice(this.pos, this.pos + k); this.pos += k; return o; } };
      const z = Fn.samplerZ(v[0], v[1], 1.277833697, src, null);
      if (z === v[3] && src.pos === bytes.length) kat++;
    });
    ok(kat === 16, "SamplerZ: " + kat + " of the spec's 16 test vectors (outputs and byte counts)");
    let keys = 0, sigs = 0, bad = 0;
    for (let t = 0; t < 10; t++) {
      const K = Fn.keygen(randSeed());
      const ntru = Fn.psub(Fn.pmul(K.f, K.G), Fn.pmul(K.g, K.F));
      const hf = Fn.pmulq(K.h, K.f).join() === K.g.map(Fn.modq).join();
      const lp = Fn.leaves(K.tree).reduce((a, x) => a + Math.log(x.v), 0);
      if (ntru.join() === [257, 0, 0, 0, 0, 0, 0, 0].join() && hf && Math.abs(lp - 8 * Math.log(257)) < 1e-6 && K.Grec.join() === K.G.join()) keys++;
      for (let m = 0; m < 2; m++) {
        const msg = Fn.utf8("self-test " + t + "." + m), Sg = Fn.sign(K, msg, randSeed());
        const v = Fn.verify(K.h, msg, Sg.sig);
        const c2 = Fn.padd(Sg.s1, Fn.pmulq(Sg.s2, K.h)).map(Fn.modq).join() === Sg.c.join();
        if (v.accept && c2 && v.s1.join() === Sg.s1.join()) sigs++;
        if (!Fn.verify(K.h, msg.concat([33]), Sg.sig).accept) bad++;
      }
    }
    ok(keys === 10, "10 fresh keys: f·G − g·F = q, h·f ≡ g, leaves multiply to q⁸, G recomputes (" + keys + "/10)");
    ok(sigs === 20, "20 signatures verify, s₁ + s₂·h ≡ c, verifier's s₁ = signer's (" + sigs + "/20)");
    ok(bad === 20, "20 altered messages rejected (" + bad + "/20)");
    const all = res.every((r) => r[0]);
    $("selftest").innerHTML = '<div style="margin-bottom:8px"><span class="' + (all ? "dpass" : "dfail") + '">' + (all ? "✓ all " + res.length + " checks passed" : "✗ a check failed") + "</span></div><ul>" + res.map((r) => "<li>" + (r[0] ? "✓ " : "✗ ") + r[1] + "</li>").join("") + "</ul>";
    return all;
  }

  /* ── wiring ── */
  function init() {
    $("msgIn").value = msgText;
    compute();
    render();
    $("btnStep").onclick = () => { stop(); next(); };
    $("btnBack").onclick = () => { stop(); prev(); };
    $("btnReset").onclick = () => { stop(); go(0); };
    $("btnRun").onclick = run;
    $("btnKey").onclick = () => { stop(); kseed = randSeed(); rebuild(true); };
    $("btnSig").onclick = () => { stop(); sseed = randSeed(); rebuild(true); };
    $("btnHelp").onclick = drawer;
    $("modeSel").onchange = (e) => { mode = e.target.value; rebuild(true); };
    $("msgIn").oninput = (e) => { msgText = e.target.value; rebuild(true); };
    $("speed").oninput = (e) => { speedIx = +e.target.value; $("speedLbl").textContent = (SPEEDS[speedIx] / 1000).toFixed(SPEEDS[speedIx] < 1000 ? 2 : 1) + " s"; if (timer) { stop(); run(); } };
    $("granSeg").onclick = (e) => { const b = e.target.closest("button"); if (b) { gran = b.dataset.gran; renderTop(); } };
    $("plist").onclick = (e) => { const r = e.target.closest(".prow"); if (r) { stop(); go(+r.dataset.i); } };
    $("launch").onclick = (e) => { const b = e.target.closest("button"); if (b) openTray(b.dataset.t); };
    $("trayClose").onclick = () => { trayTab = null; renderTray(); };
    $("trayBody").onclick = (e) => { const k = e.target.closest("[data-go]"); if (k) { stop(); go(+k.dataset.go); } };
    $("ckey").onclick = (e) => { const b = e.target.closest("[data-tray]"); if (b) openTray(b.dataset.tray); };
    $("polys").onclick = (e) => { if (e.target.closest("[data-unfold]")) { viewAll = true; syncView(); renderPolys(S[cur]); } };
    $("viewSeg").onclick = (e) => { const b = e.target.closest("button"); if (b) { viewAll = b.dataset.v === "all"; syncView(); renderPolys(S[cur]); } };
    $("wbody").onclick = (e) => {
      const p = e.target.closest("[data-pick]");
      if (p) { const k = p.dataset.pick; pick[k] = k === "node" ? p.dataset.v : +p.dataset.v; renderWork(S[cur]); return; }
      const n = e.target.closest("[data-node]");
      if (n && S[cur].view.type === "ldl") { pick.node = n.dataset.node; renderWork(S[cur]); }
    };
    $("drawer").onclick = (e) => {
      if (e.target.id === "drawer" || e.target.closest("#dClose")) { closeDrawer(); return; }
      if (e.target.closest("#runTest")) { $("selftest").innerHTML = '<span class="q">running…</span>'; setTimeout(selfTest, 30); return; }
      if (e.target.closest("#seedDefault")) { kseed = DEFAULT_K.slice(); sseed = DEFAULT_S.slice(); rebuild(true); drawer(); return; }
      if (e.target.closest("#seedApply")) {
        const a = parseHex($("kIn").value), b = parseHex($("sIn").value);
        $("kIn").classList.toggle("badin", !a); $("sIn").classList.toggle("badin", !b);
        if (a && b) { kseed = a; sseed = b; rebuild(true); drawer(); }
      }
    };
    document.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") { if (e.key === "Escape") e.target.blur(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      if (k === "ArrowRight" || k === " ") { e.preventDefault(); stop(); next(); }
      else if (k === "ArrowLeft") { e.preventDefault(); stop(); prev(); }
      else if (k === "Enter") { e.preventDefault(); run(); }
      else if (k === "r" || k === "R") { stop(); go(0); }
      else if (k === "k" || k === "K") { stop(); kseed = randSeed(); rebuild(true); }
      else if (k === "n" || k === "N") { stop(); sseed = randSeed(); rebuild(true); }
      else if (k === "v" || k === "V") { mode = Fn.MODES[(Fn.MODES.indexOf(mode) + 1) % Fn.MODES.length]; rebuild(true); }
      else if (k === "s" || k === "S") openTray("spec");
      else if (k === "t" || k === "T") openTray("tree");
      else if (k === "l" || k === "L") openTray("key");
      else if (k === "?") drawer();
      else if (k === "Escape") { if ($("drawer").classList.contains("open")) closeDrawer(); else if (trayTab) { trayTab = null; renderTray(); } }
    });
    const gs = () => { const g = $("gateSize"); if (g) g.textContent = "this screen: " + window.innerWidth + " × " + window.innerHeight; };
    window.addEventListener("resize", gs);
    gs();
    window.__FALCON_UI = { go: go, steps: () => S, cur: () => cur, run: () => R, setMode: (m) => { mode = m; rebuild(true); }, openTray: openTray, drawer: drawer, selfTest: selfTest, pick: pick, renderWork: () => renderWork(S[cur]) };
  }
  init();
})();

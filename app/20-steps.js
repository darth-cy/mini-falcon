/* ═══════════════════════════════════════════════════════════════════════════
   The walk: one step per thing the reader should see happen, built from a
   finished run R = FALCON.run(...). Each step names the objects it reads and
   writes (for the polynomial panel), the view the Working panel draws, and
   the cornerstones it establishes. Step ids are stable, so prose can change.
   ═══════════════════════════════════════════════════════════════════════════ */

const MINUS = "−";
function grp(s) { return s.length <= 6 ? s : s.replace(/\B(?=(\d{3})+(?!\d))/g, " "); }
function mi(x) { const neg = x < 0; return (neg ? MINUS : "") + grp(String(neg ? -x : x)); }
function md(x, d) {
  if (d === undefined) d = 3;
  const s = Math.abs(x).toFixed(d);
  if (Number(s) === 0) return s;
  const p = s.split(".");
  return (x < 0 ? MINUS : "") + grp(p[0]) + (p[1] !== undefined ? "." + p[1] : "");
}
function hx(b) { return (b < 16 ? "0" : "") + b.toString(16); }
function hexs(bytes) { return bytes.map(hx).join(""); }
function tup(a, f) { return "(" + a.map(f || mi).join(", ") + ")"; }
const SUBD = "₀₁₂₃₄₅₆₇₈₉";
function subn(i) { return String(i).split("").map((c) => SUBD[+c]).join(""); }
/* Cornerstones: the objects and formulas everything else serves. */
const KEYSTONES = [
  { id: "ring", name: "The ring", f: "R = Z[x]/(x⁸ + 1), coefficients mod q = 257", why: "Every key and signature value lives here; x⁸ = −1 makes products wrap with a sign." },
  { id: "ntru", name: "The NTRU equation", f: "f·G − g·F = q", why: "It makes B a basis of the same lattice h describes, with determinant q." },
  { id: "sk", name: "The private key", f: "B = [[g, −f], [G, −F]]", why: "Sixteen short vectors of the lattice: the trapdoor." },
  { id: "pk", name: "The public key", f: "h = g·f⁻¹ mod q", why: "It describes the same lattice with only long vectors visible." },
  { id: "lattice", name: "The lattice", f: "Λ = {(s₁, s₂) : s₁ + s₂·h ≡ 0 mod q}", why: "Signatures are short vectors of one coset of it." },
  { id: "tree", name: "The Falcon tree", f: "T = ffLDL*(B·B*), leaves σ′ = σ/√leaf", why: "Gram–Schmidt data of B, arranged for fast Fourier sampling." },
  { id: "hash", name: "The hashed point", f: "c = HashToPoint(r ‖ m)", why: "The challenge: a random-looking target in R_q." },
  { id: "target", name: "The target", f: "t = (c, 0)·B⁻¹ = (−c·F/q, c·f/q)", why: "Exact coordinates of (c, 0) in the private basis." },
  { id: "sample", name: "Randomized rounding", f: "z = ffSampling(t, T)", why: "An integer vector near t, chosen at random so it reveals nothing about B." },
  { id: "short", name: "The short preimage", f: "s = (t − z)·B, so s₁ + s₂·h ≡ c mod q", why: "Short because z is near t; correct because z·B is in the lattice." },
  { id: "bound", name: "The acceptance bound", f: "‖(s₁, s₂)‖² ≤ ⌊β²⌋ = 8968", why: "Honest signatures fall below it; pairs found without B do not." },
  { id: "sig", name: "The signature", f: "sig = 0x33 ‖ r ‖ Compress(s₂)", why: "s₁ is never sent: the verifier recomputes it." },
  { id: "verify", name: "Verification", f: "s₁ = c − s₂·h mod q, then the norm check", why: "Needs only h, r, m and s₂." },
];

/* A node's name by what it produces: the coefficients of z it settles. */
function slotName(sl) { return "z" + subn(sl[0]) + "[" + sl[1] + "]"; }
function nodeLabel(path) {
  if (path === "") return "the root";
  const lab = FALCON.SLOTS.labels[path], all = lab[0].concat(lab[1]);
  if (path.length === 3) return "the leaf for " + slotName(lab[0][0]) + ", " + slotName(lab[1][0]);
  const poly = all[0][0], idx = all.map((s) => s[1]).sort((a, b) => a - b);
  return idx.length === 8 ? "the node for all of z" + subn(poly) : "the node for z" + subn(poly) + "[" + idx.join(",") + "]";
}
function nodeShort(path) {
  if (path === "") return "root";
  const lab = FALCON.SLOTS.labels[path], all = lab[0].concat(lab[1]);
  if (path.length === 3) return slotName(lab[0][0]) + ", " + slotName(lab[1][0]);
  const idx = all.map((s) => s[1]).sort((a, b) => a - b);
  return "z" + subn(all[0][0]) + (idx.length === 8 ? "" : "[" + idx.join(",") + "]");
}

function buildSteps(R) {
  const Fn = FALCON, K = R.K, S = R.S, V = R.V, steps = [];
  const att = K.attempts, A = att[att.length - 1], fails = att.slice(0, -1);
  const tr = S.tries[S.tries.length - 1];
  const known = new Set();
  let zKnown = new Array(16).fill(false);
  let centers = S.t0.concat(S.t1);
  let visited = new Set();
  function push(o) {
    (o.out || []).forEach((r) => known.add(r));
    o.known = new Set(known);
    o.zKnown = zKnown.slice();
    o.centers = centers.slice();
    o.visited = new Set(visited);
    o.index = steps.length;
    steps.push(o);
  }
  const lv = Fn.leaves(K.tree), sig = lv.map((l) => l.sigma);
  const smin = Math.min.apply(null, sig), smax = Math.max.apply(null, sig);
  const failWhy = { ntt: "NTT(f) has a 0", gamma: "γ above 1.17·√q", gcd: "gcd ≠ 1 in degree 1", sigma: "σ′ above σ_max", encode: "F outside 8 bits" };

  /* ── the ring ── */
  push({ id: "ring", group: "ring", who: "gen", kind: "set", key: ["ring"], title: "The ring Z₂₅₇[x]/(x⁸ + 1)", sub: "8 coefficients, x⁸ = −1",
    view: { type: "ring" },
    narr: "Every key and signature value is a polynomial with <b>8 coefficients</b>, multiplied under the rule <b>x⁸ = −1</b>: a term pushed past x⁷ wraps to the front with its sign flipped. Public values are taken mod <b>q = 257</b>. Because 2⁸ = 256 = −1 mod 257, x⁸ + 1 has eight roots mod 257, 2, 8, 32, 128 and their negatives, so a product can be computed point by point at those roots (the NTT), as Falcon-512 does with n = 512 and q = 12289." });
  push({ id: "params", group: "ring", who: "gen", kind: "set", key: ["bound"], title: "The parameters", sub: "σ, ⌊β²⌋ and the rest, by the spec's formulas",
    view: { type: "params" },
    narr: "Only n = 8 and q = 257 are chosen; the rest follows the specification's formulas. f and g get <b>σ<sub>fg</sub> = 1.17·√(q/2n) = " + md(Fn.SIGMA_FG) + "</b> per coefficient. Signatures are Gaussian with <b>σ = " + md(Fn.SIGMA) + "</b>, and one is accepted only if ‖(s₁, s₂)‖² ≤ <b>⌊β²⌋ = " + Fn.BETA2 + "</b>, where β = 1.1·σ·√(2n). σ<sub>min</sub> and σ<sub>max</sub> bound the deviations the integer sampler can draw with." });

  /* ── NTRUGen ── */
  const tries = att.length;
  push({ id: "sample", group: "gen", who: "gen", kind: "rand", key: [], title: "Sample f and g", sub: "attempt " + tries + ": 8 draws per coefficient",
    view: { type: "sample" }, out: ["f", "g"],
    narr: "f and g are the secret: two short random polynomials. Each coefficient is the sum of 8 draws of <code>SamplerZ(0, " + md(Fn.SIGMA_STAR) + ")</code>, which makes it Gaussian with σ = " + md(Fn.SIGMA_STAR) + "·√8 = " + md(Fn.SIGMA_FG) + ". Key generation retries until a pair passes every check. " +
      (fails.length ? "This is attempt <b>" + tries + "</b>; the " + (fails.length === 1 ? "first" : fails.length + " before it") + " failed, as listed under Working." : "The first pair passed every check.") });
  push({ id: "invert", group: "gen", who: "gen", kind: "check", key: [], title: "Check: f is invertible mod q", sub: "NTT(f) has no zero",
    view: { type: "invert" }, inn: ["f"],
    narr: "The public key will be g·f⁻¹ mod q, so f must be invertible mod 257. At the eight roots of x⁸ + 1, f becomes eight separate numbers mod 257 (its NTT), and f is invertible exactly when none of them is 0. Here none is." });
  const gm = A.gamma;
  push({ id: "gamma", group: "gen", who: "gen", kind: "check", key: [], title: "Check: the basis is short enough", sub: "γ ≤ 1.17·√q = " + md(Fn.GS_BOUND),
    view: { type: "gamma" }, inn: ["f", "g"],
    narr: "Signatures can only be as short as the private basis allows, so NTRUGen bounds its Gram–Schmidt norm γ: both ‖(g, −f)‖² and ‖(q·f*, q·g*)/(f·f* + g·g*)‖² must be at most (1.17·√q)² = " + md(1.3689 * 257, 2) + ". Here they are <b>" + gm.n1 + "</b> and <b>" + md(gm.n2, 2) + "</b>. f* is the adjoint f(1/x), whose coefficients are f₀, −f₇, −f₆, …, −f₁." });

  /* ── NTRUSolve ── */
  const L = K.levels, byN = {};
  L.forEach((l) => { byN[l.n] = l; });
  const downNarr = {
    4: "Next, F and G with f·G − g·F = q. NTRUSolve halves the problem: the field norm <b>N(f) = f₀² − x·f₁²</b>, with f₀ and f₁ the even and odd coefficients of f, is a polynomial of degree 4, and a solution for (N(f), N(g)) lifts back to one for (f, g). The coefficients grow as the degree halves.",
    2: "The same step from degree 4 to degree 2: f″ = N(f′) and g″ = N(g′).",
    1: "Once more, to degree 1: two integers. They are N(f) and N(g) taken all the way down, the products of f and of g over all eight complex roots of x⁸ + 1, so they are positive.",
  };
  [4, 2, 1].forEach((n) => {
    push({ id: "down" + n, group: "solve", who: "gen", kind: "solve", key: [], title: "Field norm: degree " + 2 * n + " → " + n, sub: n === 4 ? "f′ = f₀² − x·f₁²" : n === 2 ? "f″ = N(f′), g″ = N(g′)" : "two integers",
      view: { type: "down", n: n }, inn: n === 4 ? ["f", "g"] : [], narr: downNarr[n] });
  });
  const b1 = byN[1];
  push({ id: "xgcd", group: "solve", who: "gen", kind: "solve", key: [], title: "Solve over the integers", sub: "extended GCD: u·f − v·g = 1",
    view: { type: "xgcd" },
    narr: "In degree 1 the equation f·G − g·F = q is over the integers, and it is solvable exactly when gcd(f, g) = 1. The extended Euclidean algorithm finds <b>u, v</b> with <b>u·f − v·g = 1</b> in " + b1.rows.length + " divisions, and then <b>F = v·q</b>, <b>G = u·q</b>." +
      (fails.some((a) => a.fail === "gcd") ? " A pair whose gcd is not 1 sends key generation back to sampling, as one earlier attempt did." : " A pair whose gcd is not 1 would send key generation back to sampling.") });
  [2, 4, 8].forEach((n) => {
    const lvl = byN[n], ks = lvl.reduce.passes[0].k;
    const kmax = ks.reduce((m, v) => (v < 0n ? (-v > m ? -v : m) : (v > m ? v : m)), 0n);
    push({ id: "up" + n, group: "solve", who: "gen", kind: "solve", key: n === 8 ? ["ntru"] : [], title: "Lift and reduce: degree " + n / 2 + " → " + n, sub: "F = F′(x²)·g(−x), then Reduce",
      view: { type: "up", n: n }, out: n === 8 ? ["F", "G"] : [], inn: n === 8 ? ["f", "g"] : [],
      narr: (n === 2 ? "Lifting rests on f(x)·f(−x) = N(f)(x²): with <b>F = F′(x²)·g(−x)</b> and <b>G = G′(x²)·f(−x)</b>, f·G − g·F = N(f)(x²)·G′(x²) − N(g)(x²)·F′(x²) = q. " : "The same lift one degree up. ") +
        "The lifted pair is large, so <b>Reduce</b> subtracts k·(f, g) with k = ⌊(F·f* + G·g*)/(f·f* + g·g*)⌉, the rounding that reduces one vector against another; here the largest |kᵢ| is " + mi(kmax) + "." +
        (n === 8 ? " This is the top: F and G are as short as f and g, and <b>f·G − g·F = q</b> holds in the full ring." : "") });
  });

  /* ── the key pair ── */
  push({ id: "privkey", group: "keys", who: "gen", kind: "key", key: ["sk", "ntru"], title: "The private key", sub: "B = [[g, −f], [G, −F]], stored as f, g, F",
    view: { type: "privkey" }, inn: ["f", "g", "F", "G"],
    narr: "The four polynomials form the private basis <b>B</b>. Its rows (g, −f) and (G, −F), each turned by x⁰ … x⁷, are 16 short vectors of Z¹⁶, and det B = f·G − g·F = q. The encoded key stores only f, g and F (25 bytes); G is recomputed as (q + g·F)/f mod q." });
  push({ id: "pubkey", group: "keys", who: "gen", kind: "key", key: ["pk", "lattice"], title: "The public key", sub: "h = g·f⁻¹ mod q",
    view: { type: "pubkey" }, out: ["h"], inn: ["f", "g"],
    narr: "<b>h = g·f⁻¹ mod q</b>, computed root by root: ĥ = ĝ·f̂⁻¹ mod 257, then the inverse NTT. Each row of B satisfies u + v·h ≡ 0 mod q, so h describes the same lattice <b>Λ = {(s₁, s₂) : s₁ + s₂·h ≡ 0 mod q}</b>, through the basis [[1, h], [0, q]], whose vectors are long. Finding a short basis from h is the NTRU problem." });

  /* ── the Falcon tree ── */
  push({ id: "gram", group: "tree", who: "gen", kind: "tree", key: [], title: "The Gram matrix B·B*", sub: "inner products of the rows of B",
    view: { type: "gram" }, inn: ["f", "g", "F", "G"],
    narr: "Signing will round a target to the lattice with B, one Gram–Schmidt direction at a time. ffLDL* precomputes what that needs, starting from the Gram matrix of B's rows: four polynomials of inner products, with B* the transpose of B with adjoint entries." });
  const ldlNarr = {
    8: "The LDL* decomposition of the 2×2 Gram matrix: D₀₀ = G₀₀, <b>ℓ = G₁₀/G₀₀</b> and D₁₁ = G₁₁ − ℓ·ℓ*·G₀₀. The root stores ℓ. Each of D₀₀ and D₁₁ has degree 8; split into even and odd coefficients, it becomes a 2×2 Gram matrix of degree-4 polynomials, one for each child.",
    4: "Each child repeats the step one size down: an LDL* of its degree-4 Gram matrix, whose split diagonal gives two degree-2 matrices.",
    2: "At degree 2 the diagonal entries D₀₀ and D₁₁ are plain numbers, and they become the eight leaves: the squared Gram–Schmidt lengths of the 16 rows of B, two rows per leaf. Their product is q⁸.",
  };
  [8, 4, 2].forEach((n) => {
    push({ id: "ldl" + n, group: "tree", who: "gen", kind: "tree", key: n === 2 ? ["tree"] : [], title: n === 8 ? "ffLDL*: the root" : "ffLDL*: degree " + n, sub: n === 8 ? "G = L·D·L*, then split D" : n === 4 ? "two nodes" : "four nodes, eight leaves",
      view: { type: "ldl", n: n }, narr: ldlNarr[n] });
  });
  push({ id: "leaves", group: "tree", who: "gen", kind: "tree", key: ["tree"], title: "Normalize the leaves", sub: "σ′ = σ/√leaf",
    view: { type: "leaves" },
    narr: "Each leaf becomes <b>σ′ = σ/√leaf</b>, the deviation its two samples will use. Dividing by the Gram–Schmidt length makes every direction of s come out with the same σ. The spec states σ′ always lies in [σ<sub>min</sub>, σ<sub>max</sub>] = [" + md(Fn.SIGMA_MIN) + ", " + md(Fn.SIGMA_MAX, 4) + "], the range SamplerZ accepts; here it runs from " + md(smin, 4) + " to " + md(smax, 4) + "." });
  push({ id: "keys", group: "tree", who: "gen", kind: "key", key: ["sk", "pk"], title: "The key pair", sub: "sk = (B̂, T), pk = h",
    view: { type: "keys" },
    narr: "Key generation is done. The signer keeps B and the tree T (the spec stores B in FFT form, B̂); the verifier needs only h. Encoded, the public key is 10 bytes (header 0x03, h at 9 bits a coefficient) and the private key 25 bytes (header 0x53, then f, g, F at 8 bits)." });

  /* ── hash to a point ── */
  const c2 = S.c.map(Fn.center), cn = Fn.sqnorm(c2);
  push({ id: "salt", group: "hash", who: "sign", kind: "rand", key: [], title: "Salt the message", sub: "r: 40 random bytes",
    view: { type: "salt" },
    narr: "Signing starts with a fresh 320-bit salt <b>r</b>, the first 40 bytes of the signing stream. With r in the hash, the same message gives a new target every time, so the signer never answers one target twice: two short answers to the same target differ by a short lattice vector, which leaks the key." });
  push({ id: "hash", group: "hash", who: "sign", kind: "hash", key: ["hash"], title: "Hash to a point", sub: "c = HashToPoint(r ‖ m)",
    view: { type: "hash" }, out: ["c"],
    narr: "SHAKE-256 absorbs r ‖ m and is read 16 bits at a time. Each chunk t below 65 535 = 255·257 gives a coefficient, t mod 257; only t = 65 535 is skipped, so every residue is equally likely. <b>c</b> is the challenge: find a short (s₁, s₂) with s₁ + s₂·h ≡ c mod q. The pair (c, 0) solves it but is far too long: ‖c‖² = " + mi(cn) + ", against ⌊β²⌋ = " + Fn.BETA2 + "." });
  push({ id: "target", group: "hash", who: "sign", kind: "sign", key: ["target"], title: "The target t = (c, 0)·B⁻¹", sub: "t₀ = −c·F/q, t₁ = c·f/q",
    view: { type: "target" }, out: ["t0", "t1"], inn: ["c", "f", "F"],
    narr: "B⁻¹ = (1/q)·[[−F, f], [−G, g]], so the point (c, 0) has coordinates <b>t = (−c·F/q, c·f/q)</b> in the basis B. They are exact, t·B = (c, 0), but fractional. Rounded to a nearby integer vector z, the difference (t − z)·B would be short and still solve the equation, because z·B is in the lattice." });

  /* ── ffSampling ── */
  let leafNo = 0, updNo = 0;
  tr.ev.forEach((e) => {
    if (e.type === "enter") { visited.add(e.path); return; }
    if (e.type === "exit") return;
    if (e.type === "leaf") {
      leafNo++;
      visited.add(e.path);
      const sl = Fn.SLOTS.leaf[e.path], i0 = sl[0][0] * 8 + sl[0][1], i1 = sl[1][0] * 8 + sl[1][1];
      zKnown[i0] = zKnown[i1] = true;
      const nIt = e.sz[0].iters.length + e.sz[1].iters.length;
      push({ id: "leaf" + e.path, group: "samp", who: "sign", kind: "rand", key: leafNo === 1 ? ["sample"] : [], ev: e, leafNo: leafNo,
        title: "Leaf " + leafNo + " of 8: " + slotName(sl[0]) + ", " + slotName(sl[1]), sub: "SamplerZ(μ, σ′ = " + md(e.sigma, 4) + ") twice",
        view: { type: "leaf", path: e.path }, out: ["z" + sl[0][0]], slots: [i0, i1],
        narr: (leafNo === 1 ? "ffSampling walks the tree right subtree first, so it starts at the rightmost leaf. A leaf rounds two coordinates at random: each becomes an integer drawn from the discrete Gaussian around its current target μ, with the leaf's σ′. " : "") +
          "Here μ = (" + md(e.mu0) + ", " + md(e.mu1) + ") and σ′ = " + md(e.sigma, 4) + "; the draws are <b>" + slotName(sl[0]) + " = " + mi(e.z0) + "</b> and <b>" + slotName(sl[1]) + " = " + mi(e.z1) + "</b>, after " + nIt + " sampler iterations in all." +
          (leafNo === 8 ? " That settles all 16 coordinates of z." : "") });
      return;
    }
    updNo++;
    const lab = Fn.SLOTS.labels[e.path];
    lab[0].forEach((sl, j) => { centers[sl[0] * 8 + sl[1]] = e.t0p[j]; });
    push({ id: "upd" + (e.path || "root"), group: "samp", who: "sign", kind: "sign", key: [], ev: e, updNo: updNo,
      title: "Correct t₀ at " + (e.path === "" ? "the root" : nodeShort(e.path)), sub: "t₀′ = t₀ + (t₁ − z₁)·ℓ, degree " + e.n,
      view: { type: "update", path: e.path },
      narr: (updNo === 1 ? "With a node's z₁ settled, its rounding error t₁ − z₁ is carried into t₀ through the node's ℓ: <b>t₀′ = t₀ + (t₁ − z₁)·ℓ</b>. This is the nearest-plane step. The coordinates still to be rounded are aimed at a point corrected for the error so far, which is what keeps s short. " : "") +
        "At " + nodeLabel(e.path) + " (degree " + e.n + "), the largest rounding error |t₁ − z₁| is " + md(Math.max.apply(null, e.diff.map(Math.abs))) + ", and it moves t₀ by up to " + md(Math.max.apply(null, e.prod.map(Math.abs))) + "." });
  });

  /* ── the signature ── */
  push({ id: "s", group: "sig", who: "sign", kind: "sign", key: ["short"], title: "s = (t − z)·B", sub: "s₁ = c − z₀·g − z₁·G, s₂ = z₀·f + z₁·F",
    view: { type: "s" }, out: ["s1", "s2"], inn: ["c", "z0", "z1", "f", "g", "F", "G"],
    narr: "Multiplied out, s = (c, 0) − z·B: <b>s₁ = c − z₀·g − z₁·G</b> and <b>s₂ = z₀·f + z₁·F</b>, exact integers. z·B is a lattice point, so s₁ + s₂·h ≡ c mod q holds whatever z is; the sampler's work is that s is short." });
  const rej = S.tries.slice(0, -1);
  push({ id: "norm", group: "sig", who: "sign", kind: "check", key: ["bound"], title: "Check the norm", sub: "‖(s₁, s₂)‖² ≤ ⌊β²⌋ = " + Fn.BETA2,
    view: { type: "norm" }, inn: ["s1", "s2"],
    narr: "‖(s₁, s₂)‖² = <b>" + mi(S.norm) + "</b> ≤ " + Fn.BETA2 + ", so this candidate is kept. " +
      (rej.length ? "It is try " + S.tries.length + ": the earlier " + (rej.length === 1 ? "try" : rej.length + " tries") + " came out at " + rej.map((t) => mi(t.norm)).join(", ") + " and " + (rej.length === 1 ? "was" : "were") + " resampled from the same t. " : "The first try passed. ") +
      "A 16-dimensional Gaussian with σ = " + md(Fn.SIGMA, 1) + " has mean squared norm 16σ² = " + mi(Math.round(16 * Fn.SIGMA * Fn.SIGMA)) + ", so at n = 8 about a quarter of tries land above the bound." });
  push({ id: "compress", group: "sig", who: "sign", kind: "key", key: ["sig"], title: "Compress s₂, assemble the signature", sub: "0x33 ‖ r ‖ 72 bits = 50 bytes",
    view: { type: "compress" }, inn: ["s2"],
    narr: "Only s₂ is sent; the verifier recomputes s₁ from c and h. Each coefficient is coded as a sign bit, its low 7 bits, and its high bits in unary. Every |s₂ᵢ| is below 128 here, so the unary part is a single 1 and each coefficient takes 9 bits, 72 in all. With the header 0x33 (compressed format, n = 2³) and the salt, the signature is " + Fn.SBYTELEN + " bytes." });

  /* ── verification ── */
  const vin = V.input, mode = R.mode;
  const modeNote = {
    genuine: "",
    message: " <em>The message has been altered: \"!\" is appended before verifying.</em>",
    bitflip: " <em>One bit of the signature has been flipped: the lowest magnitude bit of s₂'s first coefficient.</em>",
    forge: " <em>This signature was made without the private key: the genuine salt with a random short s₂.</em>",
  }[mode];
  push({ id: "parse", group: "ver", who: "ver", kind: "ver", key: [], title: "Parse and decode", sub: "header, r, Decompress(s)",
    view: { type: "parse" }, out: V.s2 ? ["vs2"] : [],
    narr: "The verifier holds h and receives the message and the signature. It checks the header and the length, splits off r, and decodes s₂, refusing any encoding that is not the only valid one (wrong length, −0, non-zero padding)." + modeNote +
      (V.why === "decode" ? " <em>Decoding fails, so the signature is rejected here.</em>" : "") });
  if (V.s2) {
    const sameC = V.c.every((v, i) => v === S.c[i]);
    push({ id: "rehash", group: "ver", who: "ver", kind: "hash", key: [], title: "Recompute c", sub: "c = HashToPoint(r ‖ m)",
      view: { type: "rehash" }, out: ["vc"],
      narr: "With r from the signature and the message as received, SHAKE-256 gives " + (sameC ? "the same c the signer used." : "<em>a different c from the signer's: one changed byte of the message changes every coefficient.</em>") });
    push({ id: "s1", group: "ver", who: "ver", kind: "ver", key: ["verify"], title: "Recover s₁", sub: "s₁ = c − s₂·h mod q",
      view: { type: "vs1" }, out: ["vs1"], inn: ["h", "vc", "vs2"],
      narr: "The verifier solves the equation for s₁ itself: <b>s₁ = c − s₂·h mod q</b>, centered into −128 … 128. The product s₂·h is taken in the ring, so each coefficient collects eight terms, those that wrap past x⁷ with a minus sign." +
        (mode === "genuine" ? " For a genuine signature this is exactly the signer's s₁." : "") });
  }
  const verd = V.accept;
  const nv = V.norm !== undefined ? mi(V.norm) : "";
  const hn = Fn.sqnorm(K.h.map(Fn.center));
  const verdNarr = verd && mode !== "genuine"
    /* Rare, and only because the toy is small: say so rather than pretend. */
    ? "‖(s₁, s₂)‖² = <b>" + nv + "</b> ≤ " + Fn.BETA2 + ": <em>the altered input is accepted.</em> " +
      (mode === "bitflip" ? "Flipping the bit adds the lattice vector ∓(h, −1) to (s₁, s₂), and for this key h is short: ‖h‖² = " + mi(hn) + " with coefficients centered, so the sum stays under the bound. "
        : "A random s₁ mod 257 landed inside the bound by chance. ") +
      "This is the toy's size showing: a 16-dimensional lattice mod 257 has room for such coincidences. At n = 512 a random lattice vector like (h, −1) has length near q·√(n/12) ≈ 80 000, far above β ≈ 5 834."
    : {
      genuine: "‖(s₁, s₂)‖² = <b>" + nv + "</b> ≤ " + Fn.BETA2 + ": the signature is <b>accepted</b>. Only someone holding a short basis could have produced a pair this short for this c.",
      message: "‖(s₁, s₂)‖² = <b>" + nv + "</b>: the s₂ that was short for the signer's c gives a random-looking s₁ for this c, and the signature is <b>rejected</b>.",
      bitflip: "‖(s₁, s₂)‖² = <b>" + nv + "</b>: changing s₂ by ±1 at x⁰ changes s₁ by ∓h mod q, a lattice step of length about ‖h‖ = " + md(Math.sqrt(hn), 1) + " here, and the signature is <b>rejected</b>.",
      forge: "‖(s₁, s₂)‖² = <b>" + nv + "</b>: a short s₂ is easy, but without the private basis its s₁ = c − s₂·h is random mod q, and the signature is <b>rejected</b>.",
    }[mode];
  push({ id: "verdict", group: "ver", who: "ver", kind: verd ? "ver" : "bad", key: ["bound"], title: verd ? "Accept" : "Reject", sub: V.s2 ? "‖(s₁, s₂)‖² ≤ ⌊β²⌋?" : "the encoding is invalid",
    view: { type: "verdict" }, verdict: verd,
    narr: V.s2 ? verdNarr : "The flipped bit turned s₂'s first coefficient into −0, which has no valid encoding, so Decompress returns ⊥ and the signature is <b>rejected</b> before any arithmetic." });
  return steps;
}

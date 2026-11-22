# How mini-falcon fits together

The repository makes one thing: a single HTML page that walks through Falcon key generation,
signing and verification at n = 8, printing every value. Everything else exists to prove that the
numbers on that page are the ones the specification produces.

```
python/falcon_toy.py ── make_vectors.py ──▶ js/vectors.json ────┐
  ┆ app/10-core.js is its line-by-line twin                     │
                                                                ▼
app/00-head.html  markup, styles  ┐                     ┌──▶ js/test-core.js   engine = Python, bit for bit
app/10-core.js    the engine      ├── build.sh ──▶ page ┼──▶ js/test-steps.js  the walk, 60 seeds × 4 modes
app/20-steps.js   the walk        │                     └──▶ qa/probe.js       clicks, layout, console errors
app/30-ui.js      the page        ┘
```

## The layers

| Layer | File | Input → output |
|---|---|---|
| Reference | `python/falcon_toy.py` | seeds, message → keys, Falcon tree, every sample, signature bytes, verdict |
| Engine | `app/10-core.js` | the same, in JavaScript. `FALCON.run(kseed, sseed, msg, mode)` returns `{K, S, V, …}`: keygen, signing, verifier |
| Walk | `app/20-steps.js` | a finished run → an array of steps. Each step has a stable `id`, a `group`, narration, the view to draw, and the cornerstones (`KEYSTONES`) it establishes |
| Page | `app/30-ui.js`, `app/00-head.html` | steps → DOM. Reads the run; computes protocol values only to show a derivation |

The verifier modes are `FALCON.MODES`: `genuine`, `message` (altered message), `bitflip` (one bit of
s₂ flipped) and `forge`. At this size a tampered signature can verify (see the README's findings); the walk
then explains why, and `js/test-steps.js` checks that it does.

## How the page is assembled

`app/build.sh` writes `00-head.html`, then one bare `<script>` holding `10-core.js`, `20-steps.js` and
a guard:

```js
if (typeof module !== "undefined" && module.exports) {
  module.exports = { FALCON, buildSteps, KEYSTONES };   // Node: export the engine and the walk
} else {
  /* 30-ui.js */                                       // browser: run the page
}
```

The Node tests extract the **last bare `<script>` block** of the built page and run it in a `vm`
sandbox. The code they test is the code that ships. `build.sh` always writes that block last, so
scripts with attributes in `00-head.html`, like the analytics beacon, don't interfere.

## Keeping JavaScript equal to Python

`js/test-core.js` compares integers, bytes and every float exactly. Python's `repr` round-trips doubles
and `JSON.parse` reads them back bit for bit. The comparison holds only because both
implementations follow these rules:

- **Same operations, same order.** Inside the algorithms, use only `+ − × ÷` and `√`, which IEEE 754
  rounds identically in both languages. No `exp`, `log` or trig at run time: their results are not
  guaranteed to round the same way. Constants such as ln 2 are fixed values.
- **Exact integers where values grow.** NTRUSolve works on Python `int` and JavaScript `BigInt`. The
  Gram–Schmidt bound uses 1.17² as the exact fraction 13689/10000.
- **One randomness source.** Everything reads SHAKE-256(seed) as a byte stream. The JavaScript has its
  own Keccak (BigInt lanes), checked against Python's `hashlib` on inputs around the 136-byte rate.
- **Explicit loops.** Each Python line has a JavaScript twin, so a diff between the two files stays
  readable.

`js/vectors.json` records, for 40 keys and 3 messages each: f, g, F, G, h, the encoded keys, the reason
for every rejected keygen attempt, the whole Falcon tree, c, t₀, t₁, every signing try (z₀, z₁, norm,
the sampler log), s₁, s₂, the signature bytes, the verdict, and a rejected altered message.

## What checks what

1. **The spec.** The 16 SamplerZ vectors of Table 3.2, in `test_falcon_toy.py` and again in the page's
   self-test.
2. **Identities and statistics.** `test_falcon_toy.py` checks f·G − g·F = q, h·f ≡ g, s₁ + s₂·h ≡ c, and
   that the leaves multiply to qⁿ. It also checks the mean of ‖s‖² against 2nσ².
3. **A second implementation.** `test_fft_domain` rebuilds the tree and sampler in FFT form from the
   pseudocode and must draw identical integers from identical bytes.
4. **JavaScript against Python.** `js/test-core.js` on the built page.
5. **The walk.** `js/test-steps.js` checks that ids are unique, that there are 15 sampling steps, that the
   verdict step matches the verifier, that genuine signatures are accepted, that an accepted tampering is
   explained, that every cornerstone is established, and that no prose contains `undefined` or `NaN`.
6. **The page.** Wherever the UI re-derives a value (a product, a sum, an NTT entry), it calls
   `console.error("derivation mismatch: …")` if the result disagrees with the engine. `qa/probe.js` walks
   every step in every mode at six viewports and clicks every picker and tree node. It fails on any console
   error, page overflow, clipped or truncated text, or a lowercase symbol inside an uppercase label. It
   then runs the self-test.

`python/checks/` holds one-off diagnostics behind the README's findings. They are not part of the
routine run. `stats_big.py <seed>`, `stats_norm2.py <seed>` and `diag_paths.py <mode> <seed>` take
arguments. The others take none.

## Workflow for a change

**Engine or algorithm.** Change the Python first, then mirror it in JavaScript:

```sh
(cd python && python3 test_falcon_toy.py)
(cd python && python3 make_vectors.py)
# edit app/10-core.js to match
sh app/build.sh /tmp/site/utilities/falcon-signature-visualizer.html
node js/test-core.js  /tmp/site/utilities/falcon-signature-visualizer.html
node js/test-steps.js /tmp/site/utilities/falcon-signature-visualizer.html
```

**Narration, layout or styles.** Build, run `js/test-steps.js`, then serve the page and run
`qa/probe.js`. For screenshots of a given state:

```sh
node qa/shots.js <outdir> <width> <height> <stepId>[:<mode>[:<tray>]] ...   # page at localhost:8080
node qa/pageshot.js <url> <out.png> <width> <height>                         # any page, full capture
```

**Shipping.** `sh app/build.sh` with no argument writes the page into the website checkout. That copy is
committed in the website's repository, not here.

## Hooks for tooling

The page exposes `window.__FALCON_UI` for the QA scripts: `go(i)`, `steps()`, `cur()`, `run()`,
`setMode(m)`, `openTray(tab)`, `drawer`, `selfTest()`, `pick`, `renderWork()`. In Node, the built page's
script exports `FALCON`, `buildSteps` and `KEYSTONES`.

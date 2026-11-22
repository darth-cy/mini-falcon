# mini-falcon

Falcon v1.2 at toy size, **n = 8, q = 257**, over Z₂₅₇[x]/(x⁸ + 1): key generation,
signing and verification, written to back the
[Falcon Signature Visualizer](https://gweb3networks.com/utilities/falcon-signature-visualizer.html)
(release note: `/reactor/falcon-signature-visualizer.html`).

Spec: *Falcon: Fast-Fourier Lattice-based Compact Signatures over NTRU*, v1.2,
<https://falcon-sign.info/falcon.pdf>. Algorithm numbers in the code are the spec's.

Nothing here is secure. The lattice has dimension 16.

## Layout

| Path | What it is |
|---|---|
| `python/falcon_toy.py` | The reference implementation: every algorithm of the spec, coefficient form, exact NTRUSolve |
| `python/test_falcon_toy.py` | Its tests (10k+ checks at the defaults), including the spec's 16 SamplerZ vectors and an FFT-form second implementation of the tree and sampler |
| `python/make_vectors.py` | Writes `js/vectors.json` (40 keys, 120 signatures, every float) for the JavaScript differential test |
| `python/checks/` | One-off statistical and structural checks (see Findings) |
| `app/10-core.js` | The JavaScript engine shipped in the page, a line-by-line twin of the Python |
| `app/20-steps.js` | The walk: 45 steps, narration, cornerstones |
| `app/30-ui.js`, `app/00-head.html` | The page: rendering, panels, tray, drawer, self-test; markup and styles |
| `app/build.sh` | Concatenates the four into one self-contained HTML file and writes it into the site |
| `js/test-core.js` | Holds the shipped page's script to the Python reference bit for bit |
| `js/test-steps.js` | Builds the walk for 60 seeds × 4 verifier modes and checks its structure |
| `qa/` | Headless-Chrome tooling: `cdp.js` (driver), `probe.js` (click-driven probe at six viewports), `shots.js`, `pageshot.js` |
| `docs/ARCHITECTURE.md` | How the pieces fit, how the JavaScript is held to the Python, and the workflow for a change |

## Requirements

- **Python 3**, standard library only (developed on 3.14).
- **Node.js** for the JavaScript tests. The QA driver uses the global `fetch` and `WebSocket`, so `qa/` needs Node 22 or newer (developed on 24).
- **Google Chrome** for `qa/`. `qa/cdp.js` launches it from `/Applications/Google Chrome.app/…` (macOS); edit `CHROME` there on other systems.

No packages to install. Nothing has build-time dependencies.

## Running

From the repository root:

```sh
(cd python && python3 test_falcon_toy.py)          # reference tests, ~1 s; NKEYS=150 NFFT=60 by default
(cd python && python3 make_vectors.py)             # refresh js/vectors.json (run from python/: the output path is relative)

sh app/build.sh                                    # → ../nexus/g-web3-networks-2.0/public/utilities/falcon-signature-visualizer.html
sh app/build.sh /tmp/site/utilities/falcon-signature-visualizer.html   # or anywhere else

node js/test-core.js  <built page>                 # engine vs Python, bit for bit (no argument: tests app/10-core.js)
node js/test-steps.js <built page>                 # the walk, 60 seeds × 4 verifier modes

python3 -m http.server 8080 -d /tmp/site &         # the probe needs the page over HTTP
node qa/probe.js [url]                             # default http://localhost:8080/utilities/falcon-signature-visualizer.html
```

With no argument, `app/build.sh` writes into a checkout of the website next to this repository
(`../nexus/g-web3-networks-2.0`). Without that checkout, pass an output path; the directory must exist.

The page is one self-contained HTML file. Its only network requests are the site's fonts and favicon
(site-absolute `/assets/…` paths; served from anywhere else they 404 and the page falls back to system
fonts) and the Cloudflare analytics beacon.

## Parameters

| | Formula | Here | Falcon-512 |
|---|---|---|---|
| n, q | chosen | 8, 257 | 512, 12289 |
| σ_fg | 1.17·√(q/2n) | 4.689 | 4.053 |
| ‖B‖_GS bound | 1.17·√q | 18.757 | 129.701 |
| σ* (f, g draws) | 1.17·√(q/(2n·8)), 8 draws | 1.658 | 1.433, 8 draws |
| σ_min | (1/π)·√(ln(4n(1+1/ε))/2), ε = 1/√(2⁶⁴·λ) | 1.1475 (λ = 2) | 1.2778 (λ = 128) |
| σ | 1.17·√q·σ_min | 21.524 | 165.737 |
| σ_max | BaseSampler's table | 1.8205 | 1.8205 |
| ⌊β²⌋ | ⌊(1.1·σ·√(2n))²⌋ | 8968 | 34 034 726 |
| signature | 1 + 40 + 9 bytes | 50 bytes | 666 bytes |
| public key | 1 + 9 bytes (9 bits a value) | 10 bytes | 897 bytes (14 bits) |
| private key | 1 + 3·8 bytes (f, g, F) | 25 bytes | 1281 bytes |

## Departures from the spec (all forced by the size)

- σ_min is the n = 8 value of the Falcon team's Python reference (tprest/falcon.py); σ and ⌊β²⌋ then follow (2.13) and (2.14).
- (3.29) would draw f, g coefficients as sums of 4096/n draws with σ* = 1.17·√(q/8192) = 0.207 at q = 257, below the smoothing parameter; the toy sums 8 draws with σ* = 1.658.
- Coefficient representation throughout (split/merge = even/odd coefficients, ⊙ = product mod x⁸ + 1); Reduce's quotient is exact.
- h is packed at 9 bits a coefficient.
- Randomness is SHAKE-256(seed) read as one stream (keygen: the key seed; signing: the signing seed, whose first 40 bytes are the salt).
- Key generation also restarts if a leaf gives σ′ > σ_max (a guard; it never fired in 600 test keys, where the smallest leaf was 187.9 against a threshold of 139.8).

## Findings worth keeping

- **UniformBits(72) is big-endian.** Read big-endian, the spec's Table 3.2 SamplerZ vectors all reproduce (16/16 outputs and exact byte counts); little-endian reproduces 4. tprest/falcon.py reads little-endian.
- **The coefficient form equals the FFT form.** An FFT-domain implementation of Algorithms 1, 2, 8, 9, 11 written from the pseudocode (`test_fft_domain`) draws identical integers in 320/320 signing runs, consuming identical bytes.
- **The tree is exact.** Leaves match an exact rational Gram–Schmidt of the 16 rows of B, in ffSampling's order, to 3·10⁻¹³ (`checks/diag_gs.py`); they multiply to qⁿ (each leaf serves two samples).
- **Signatures have the right size.** Mean ‖s‖² over 21 370 tries is 1.0014 × 2nσ² (z = +0.57, `checks/stats_big.py`). An earlier 5 246-try run read 0.985 (z = −3.1); controlled reruns (`checks/diag_*.py`) and the larger run show it was a fluctuation.
- **Toy-size forgeries happen.** In one of 60 test keys h was short (‖h‖² = 8 462 centered), so flipping the lowest bit of s₂[0], which adds the lattice vector ∓(h, −1), still verified (8 337 ≤ 8 968). The page explains this when it occurs.
- About 25% of signing tries exceed ⌊β²⌋ at n = 8 (782 tries for 600 signatures), and about 6.6 key-generation attempts are needed per key, mostly for the γ check.

## The page's defaults

Key seed `46414c4300000037` (four attempts: γ, γ, gcd, kept), signing seed `5349474e00000000`
(two tries: 10 352 rejected, 7 399 kept), message "Falcon at n = 8".

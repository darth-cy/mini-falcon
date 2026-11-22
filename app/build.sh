#!/bin/sh
# Assembles the single-file page from app/ and writes it into the site.
#   sh app/build.sh [out.html]
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-"$HERE/../../nexus/g-web3-networks-2.0/public/utilities/falcon-signature-visualizer.html"}
{
  cat "$HERE/00-head.html"
  printf '\n<script>\n'
  cat "$HERE/10-core.js"
  printf '\n'
  cat "$HERE/20-steps.js"
  printf '\nif (typeof module !== "undefined" && module.exports) {\n  module.exports = { FALCON: FALCON, buildSteps: buildSteps, KEYSTONES: KEYSTONES };\n} else {\n'
  cat "$HERE/30-ui.js"
  printf '}\n</script>\n'
} > "$OUT"
echo "wrote $OUT ($(wc -c < "$OUT") bytes)"

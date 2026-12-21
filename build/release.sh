#!/usr/bin/env bash
# One-command release pipeline of the site data (see site/build/README.md, "Release script"). Run from anywhere; it works in datasets/.
#   site/build/release.sh             run every step; stops at the first failure
#   site/build/release.sh --dry-run   print the steps (and whether the hero rasters would be rebuilt), run nothing
#   site/build/release.sh --hero      rebuild the hero rasters even when metaweb/out/counts.json is unchanged
# It does not push, tag or comment on issues.
set -euo pipefail
cd "$(dirname "$0")/../.."          # datasets/
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 LC_ALL=C.UTF-8 LANG=C.UTF-8   # UTF-8 inputs; the locale every release so far was built in

dry=0; force_hero=0
for a in "$@"; do
  case "$a" in
    --dry-run) dry=1 ;;
    --hero) force_hero=1 ;;
    -h|--help) sed -n '2,6p' "$0"; exit 0 ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done

STATE=site/build/.hero-state
step() { printf '\n== %s\n' "$*"; }
run() { printf '+ %s\n' "$*"; if [ "$dry" = 0 ]; then "$@"; fi; }
data_hash() { find site/data -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1; }

# Chrome for hero-raster.mjs: CHROME if set (hero-raster.mjs itself also looks in ~/.omp/puppeteer/chrome); on a bare server the libraries of
# the browser are in ~/chromelibs (the same setup as site/build/perf/*.mjs).
if [ -d "$HOME/chromelibs/usr/lib/x86_64-linux-gnu" ]; then
  export LD_LIBRARY_PATH="$HOME/chromelibs/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi

step "1. metaweb check"
if [ -n "${HYRAX_FROZEN_METAWEB:-}" ]; then
  echo "metaweb frozen as of $HYRAX_FROZEN_METAWEB: verified by export.R against metaweb/FROZEN-$HYRAX_FROZEN_METAWEB.sha256, not checked against the current stages"
else
  run Rscript metaweb/check.R
fi

step "1b. graft rollout table (methods/graft-rollout.csv from store/staged, copied to site/methods/)"
run Rscript methods/graft-rollout.R
run cp methods/graft-rollout.csv methods/graft-rollout-notes.csv site/methods/

step "2. quality (site/build/quality.csv)"
run Rscript site/build/quality.R

step "3. reviews (reviews.json; export.R merges it into index.json, so it runs before the export)"
run Rscript site/build/reviews.R

step "4. full export"
run Rscript site/build/export.R --full
if [ "$dry" = 0 ]; then h1=$(data_hash); echo "sha256 of site/data after the full export: $h1"; fi

step "5. identity check: an incremental export right after must change no set and no byte"
if [ "$dry" = 0 ]; then
  log=$(mktemp); trap 'rm -f "$log"' EXIT
  printf '+ Rscript site/build/export.R\n'
  Rscript site/build/export.R 2>&1 | tee "$log"
  grep -Eq 'incremental export: 0 of [0-9]+ sets to export' "$log" \
    || { echo "FAIL: the incremental export did not report 0 sets to export" >&2; exit 1; }
  h2=$(data_hash); echo "sha256 of site/data after the incremental export: $h2"
  [ "$h1" = "$h2" ] || { echo "FAIL: site/data changed between the full and the incremental export ($h1 vs $h2)" >&2; exit 1; }
  echo "identity check passed"
else
  printf '+ Rscript site/build/export.R   (asserts "incremental export: 0 of N sets to export" and an unchanged sha256 of site/data)\n'
fi

step "6. hero rasters (only when metaweb/out/counts.json changed since the last hero build)"
now=$(sha256sum metaweb/out/counts.json | cut -d' ' -f1)
last=$(cat "$STATE" 2>/dev/null || true)
if [ "$force_hero" = 1 ] || [ "$now" != "$last" ] || [ ! -f site/assets/hero/meta.json ]; then
  echo "counts.json hash ${now:0:12} (at the last hero build: ${last:0:12}${last:-none}): rebuilding the rasters"
  run node site/build/hero-raster.mjs
  if [ "$dry" = 0 ]; then printf '%s\n' "$now" > "$STATE"; fi
else
  echo "counts.json unchanged since the last hero build (${now:0:12}): rasters kept"
fi

step "7. full check"
run Rscript site/build/check.R

step "8. release stamp"
run site/build/stamp.sh
run node site/build/stamp.mjs --check

step "done"
[ "$dry" = 1 ] && echo "(dry run: nothing was executed)" || echo "release steps passed; commit and push is up to you"

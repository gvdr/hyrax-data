#!/usr/bin/env bash
# The release, Rust only (M6). Same steps as release.sh, but every data step runs in the hyrax engine
# (datasets/engine) and every output is keyed: an output whose inputs and code are unchanged is reused.
# Node stays for the hero rasters and the stamp (site JS tooling). R is called only for the recount of the views (coverage/check.R).
#   site/build/release.sh            run every step from datasets/
#   site/build/release.sh --dry-run  print the steps, run nothing
#   site/build/release.sh --hero     rebuild the hero rasters even when metaweb/out/counts.json is unchanged
set -euo pipefail
cd "$(dirname "$0")/../.."
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 LC_ALL=C.UTF-8 LANG=C.UTF-8
: "${HYRAX_RELEASE_VERSION:?set HYRAX_RELEASE_VERSION to the GitHub release that holds the assets (reuse the last one when no asset changed)}"
export HYRAX_RELEASE_VERSION

dry=0; force_hero=0
for a in "$@"; do
  case "$a" in
    --dry-run) dry=1 ;;
    --hero) force_hero=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

H=engine/target/release/hyrax
STATE=site/build/.hero-state
step() { printf '\n== %s\n' "$1"; }
run() { printf '+ %s\n' "$*"; [ "$dry" = 1 ] || "$@"; }
data_hash() { (cd site/data && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum) | sha256sum | cut -d' ' -f1; }

if [ -n "${CHROME_LIBS:-}" ] || [ -d "$HOME/chromelibs" ]; then
  export LD_LIBRARY_PATH="$HOME/chromelibs/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi

step "0. engine build"
run env CARGO_BUILD_JOBS=2 nice cargo build --release --manifest-path engine/Cargo.toml -q

step "1. product checks (metaweb, metatree)"
run "$H" metaweb-check
run "$H" metatree-check

step "1b. graft rollout table (methods/graft-rollout.csv, copied to site/methods/)"
run "$H" graft-rollout --out methods
run cp methods/graft-rollout.csv methods/graft-rollout-notes.csv site/methods/

step "2. quality (site/build/quality.csv, from the model's views)"
run "$H" quality --staged model/views --out site/build/quality.csv

step "3. reviews (site/build/reviews.json; the export merges it into index.json)"
run "$H" reviews --out site/build

step "4. export"
run "$H" export --out site/data
if [ "$dry" = 0 ]; then h1=$(data_hash); echo "sha256 of site/data: $h1"; fi

step "5. identity check: a second export must reuse every set and change no byte"
if [ "$dry" = 0 ]; then
  log=$(mktemp); trap 'rm -f "$log"' EXIT
  "$H" export --out site/data 2>&1 | tee "$log"
  grep -Eq '\(0 exported, [0-9]+ unchanged\)' "$log" \
    || { echo "FAIL: the second export rebuilt sets" >&2; exit 1; }
  h2=$(data_hash)
  [ "$h1" = "$h2" ] || { echo "FAIL: site/data changed between the two exports ($h1 vs $h2)" >&2; exit 1; }
  echo "identity check passed"
fi

step "6. hero rasters (only when metaweb/out/counts.json changed since the last hero build)"
now=$(sha256sum metaweb/out/counts.json | cut -d' ' -f1)
last=$(cat "$STATE" 2>/dev/null || true)
if [ "$force_hero" = 1 ] || [ "$now" != "$last" ] || [ ! -f site/assets/hero/meta.json ]; then
  # the export writes the figure's data next to its other working files; the page reads meta.json, the renderer hero-geom.bin
  run cp engine/out/export-work/site/hero/meta.json site/assets/hero/meta.json
  run cp engine/out/export-work/site/hero/hero-geom.bin site/build/hero-geom.bin
  run node site/build/hero-raster.mjs
  if [ "$dry" = 0 ]; then printf '%s\n' "$now" > "$STATE"; fi
else
  echo "counts.json unchanged (${now:0:12}): rasters kept"
fi

step "7. full check"
run "$H" check --data site/data --site site --out site/build
run Rscript coverage/check.R

if [ "$dry" = 0 ] && grep -q '"hero_rasters","warn"' site/build/check-report.csv; then
  echo "FAIL: the home figure does not match data/hero.json (rerun with --hero)" >&2; exit 1
fi

step "8. release stamp"
run site/build/stamp.sh
run node site/build/stamp.mjs --check

step "done"
[ "$dry" = 1 ] && echo "(dry run: nothing was executed)" || echo "release steps passed; commit and push is up to you"

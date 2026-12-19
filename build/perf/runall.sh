#!/bin/bash
# usage: runall.sh <label> <baseUrl>   (3 runs per scenario)
L=$1; B=$2; mkdir -p runs
run() { # name route width prof secs n
  for i in $(seq 1 $6); do node measure.mjs $B "$2" $3 $4 $5 runs/$L-$1-$i.json || echo FAIL $1 $i; done; }
run overview / 1440 fast3g 24 3
run sets /sets 1440 fast3g 12 3
run set /set/sym_helminth_nhm_helminthr 1440 fast3g 22 3
run metaweb /metaweb 1440 fast3g 25 2
run overview-m / 390 fast3g 16 2
run overview-dt3g / 1440 devtools3g 30 1
echo ALLDONE

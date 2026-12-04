#!/bin/sh
# Runs the observations benchmark (task 178) under a real 512 MB cap, one process per phase, and prints the tables.
# The make target runs it inside the shared test queue (T-08): its load would slow other worktrees' timed tests.
# BONI_BENCH_MONTHS=12 measures one year; BONI_BENCH_KEEP=1 keeps the generated data (it is deleted otherwise).
set -e
DIR=${BONI_BENCH_DIR:-bench/results/observations-data}
OUT=${BONI_BENCH_OUT:-bench/results/observations.jsonl}
CAP="systemd-run --user --scope --quiet -p MemoryMax=512M -p MemorySwapMax=0"
RUN="node bench/observations/run.ts"
rm -rf "$DIR" "$OUT"
mkdir -p "$DIR"
for o in one month parquet; do $CAP $RUN write $o; done
sync
for o in one month parquet; do $CAP $RUN query $o; done
for o in one month; do $CAP $RUN append $o; done
$RUN summary
[ -n "$BONI_BENCH_KEEP" ] || rm -rf "$DIR"

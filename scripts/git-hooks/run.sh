#!/bin/sh
# What every git hook of this repo runs (T-14, T-15): scripts/commit-rules.mjs decides, and only its exit 3, a decided
# «no», stops git. A hook that cannot run (no node, a missing or broken script) lets git go on with a warning, so a
# broken hook can always be fixed by a commit.
hook=$1
shift
rules="$(dirname "$0")/../commit-rules.mjs"
if ! command -v node >/dev/null 2>&1; then
  echo "boni: WARNING: the git hook $hook needs node, which is not on PATH; letting git go on UNCHECKED (T-14, T-15)" >&2
  exit 0
fi
node "$rules" "$hook" "$@"
code=$?
[ "$code" -eq 0 ] && exit 0
[ "$code" -eq 3 ] && exit 1
echo "boni: WARNING: the git hook $hook failed (exit $code) instead of deciding; letting git go on UNCHECKED. Fix $rules (T-14, T-15)" >&2
exit 0

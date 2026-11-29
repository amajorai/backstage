#!/usr/bin/env bash
# Desktop type check against a committed baseline.
# The desktop app still has known type errors that belong to files other
# builders own. Until they reach zero, CI fails only when the number of
# errors rises above apps/desktop/tsc-baseline.txt. Lower that number in the
# same commit that fixes an error, so the ratchet never goes back up.
set -uo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
baseline_file="$root/apps/desktop/tsc-baseline.txt"
baseline="$(tr -dc '0-9' < "$baseline_file")"
if [ -z "$baseline" ]; then
  echo "No number in $baseline_file" >&2
  exit 2
fi

cd "$root/apps/desktop" || exit 2
output="$(bun x tsc --noEmit 2>&1)"
tsc_rc=$?
count="$(printf '%s\n' "$output" | grep -c 'error TS' || true)"

printf '%s\n' "$output"
echo "Type errors: $count (baseline $baseline)"

if [ "$tsc_rc" -ne 0 ] && [ "$count" -eq 0 ]; then
  echo "tsc failed without reporting a type error (exit $tsc_rc)" >&2
  exit "$tsc_rc"
fi
if [ "$count" -gt "$baseline" ]; then
  echo "::error::Desktop type errors rose from $baseline to $count. Fix the new errors."
  exit 1
fi
if [ "$count" -lt "$baseline" ]; then
  echo "::notice::Desktop type errors fell to $count. Lower apps/desktop/tsc-baseline.txt to $count."
fi
exit 0

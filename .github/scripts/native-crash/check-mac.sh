#!/usr/bin/env bash
# On a Mac: does a real crash leave a note, and nothing else one? Use it as the
# `mac-walk` of try.yml.
set -euo pipefail

root=$(cd "$(dirname "$0")/../../.." && pwd)
mkdir -p "$root/apps/desktop/dist"
[ -f "$root/apps/desktop/dist/index.html" ] ||
  echo '<!doctype html><title>placeholder</title>' > "$root/apps/desktop/dist/index.html"
cd "$root/apps/desktop/src-tauri"
cargo test --lib telemetry -- --nocapture | tee "${OUT:-/tmp}/crash-tests.txt"

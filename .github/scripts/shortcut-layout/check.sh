#!/usr/bin/env bash
# On a Mac: does the app find the letters on real keyboard layouts? Use it as
# the `mac-walk` of try.yml.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cp "$here/main.rs" "$root/apps/desktop/src-tauri/src/studio/shortcut_layout_mac.rs" "$work/"
rustc --edition 2021 -o "$work/check" "$work/main.rs"
"$work/check" | tee "${OUT:-$work}/layouts.txt"

mkdir -p "$root/apps/desktop/dist"
[ -f "$root/apps/desktop/dist/index.html" ] ||
  echo '<!doctype html><title>placeholder</title>' > "$root/apps/desktop/dist/index.html"
cd "$root/apps/desktop/src-tauri"
cargo test --lib shortcut

#!/usr/bin/env bash
# Signs the committed keychain helper (see main.c) for the app bundle, the
# same way in every build: identifier com.backstage.desktop.keychain, hardened
# runtime, no timestamp. With the same bytes and the same certificate this
# gives the same cdhash every time, which is what keeps the keychain from
# asking after an update. Uses APPLE_SIGNING_IDENTITY (set by
# .github/actions/macos-signing); without it the helper is signed ad hoc and
# the app falls back to opening the keychain itself (a build for testing only).
#   sign.sh [<helper binary>] [<output path>]
# Run by apps/desktop/scripts/keychain-helper.mjs (tauri's beforeBundleCommand)
# and by .github/scripts/keychain-helper-test.sh.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
in="${1:-$here/backstage-keychain}"
out="${2:-$here/../../target/keychain-helper/Backstage Keychain}"

mkdir -p "$(dirname "$out")"
rm -f "$out"
cp "$in" "$out"
chmod 755 "$out"
codesign --force --sign "${APPLE_SIGNING_IDENTITY:--}" \
  --identifier com.backstage.desktop.keychain --options runtime --timestamp=none "$out"
for arch in $(lipo -archs "$out"); do
  echo "keychain helper $arch: $(codesign -d -vvv --arch "$arch" "$out" 2>&1 | grep -E '^CDHash=')"
done

#!/usr/bin/env bash
# Signs a build of the keychain helper (see main.c) with the Backstage
# certificate: identifier com.backstage.desktop.keychain, hardened runtime, no
# timestamp. The signed result is what gets committed as backstage-keychain
# and copied into every release unchanged, so its cdhash (what the keychain
# knows it by) never changes. Builds do not sign it again.
#   sign.sh <helper build> <output path>
# Run by .github/workflows/keychain-helper.yml, with APPLE_SIGNING_IDENTITY
# from .github/actions/macos-signing.
set -euo pipefail

in="${1:?helper build}"
out="${2:?output path}"
: "${APPLE_SIGNING_IDENTITY:?the Backstage certificate, from .github/actions/macos-signing}"

mkdir -p "$(dirname "$out")"
rm -f "$out"
cp "$in" "$out"
chmod 755 "$out"
codesign --force --sign "$APPLE_SIGNING_IDENTITY" \
  --identifier com.backstage.desktop.keychain --options runtime --timestamp=none "$out"
for arch in $(lipo -archs "$out"); do
  echo "keychain helper $arch: $(codesign -d -vvv --arch "$arch" "$out" 2>&1 | grep -E '^CDHash=')"
done

#!/usr/bin/env bash
# Checks that the built Backstage.app carries the stable designated
# requirement (see .github/actions/macos-signing): the bundle identifier and
# the certificate hash, never an ad-hoc cdhash. The keychain item with the
# storage key trusts exactly this requirement, so a release without it brings
# the login password prompt back for every Mac user after the update.
# The certificate signs itself, so codesign writes "certificate root"; a
# "certificate leaf" requirement on the same hash is just as stable.
#   macos-signature-check.sh <bundle dir> <certificate sha1>
set -euo pipefail

BUNDLE_DIR="${1:?bundle dir}"
SHA1="$(printf '%s' "${2:?certificate sha1}" | tr '[:upper:]' '[:lower:]')"
APP="$BUNDLE_DIR/macos/Backstage.app"
BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Contents/Info.plist")"
EXPECTED_ROOT="designated => identifier \"$BUNDLE_ID\" and certificate root = H\"$SHA1\""
EXPECTED_LEAF="designated => identifier \"$BUNDLE_ID\" and certificate leaf = H\"$SHA1\""

codesign --verify --deep --strict "$APP"
codesign -dvv "$APP" 2>&1 | grep -E '^(Identifier|Authority|Signature|TeamIdentifier)=' || true
ACTUAL="$(codesign -d -r- "$APP" 2>&1 | grep '^designated')"
echo "$ACTUAL"
if [ "$ACTUAL" != "$EXPECTED_ROOT" ] && [ "$ACTUAL" != "$EXPECTED_LEAF" ]; then
  echo "::error::Backstage.app has the wrong designated requirement. Expected: $EXPECTED_ROOT"
  exit 1
fi
# The vault key's keychain helper (#150) must be the pinned binary, as it is.
bash "$(dirname "$0")/macos-keychain-helper-check.sh" "$APP/Contents/Helpers/Backstage Keychain"

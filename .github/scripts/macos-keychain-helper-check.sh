#!/usr/bin/env bash
# Checks a Backstage Keychain binary (#150, apps/desktop/src-tauri/macos/
# keychain-helper) against the one every release must ship: signed with the
# Backstage certificate as com.backstage.desktop.keychain, with the pinned
# cdhash of each slice. The keychain knows the helper by that cdhash; a
# helper with any other one cannot read the vault key it saved and macOS asks
# every Mac user for the login password again.
#   macos-keychain-helper-check.sh <helper binary>
set -euo pipefail

HELPER="${1:?helper binary}"
REQUIREMENT='identifier "com.backstage.desktop.keychain" and certificate leaf = H"be8cf1fa5317836a7257d7d45e056414fc718334"'
# The committed binary (signed by keychain-helper.yml run 50623036666).
PINNED="arm64=a5ab389392df59d0abe2ec8b5326ea0f84ab4a93 x86_64=5506385bcf7609956185083f60ae7b432d3938dc"

if [ ! -f "$HELPER" ]; then
  echo "::error::No keychain helper at $HELPER"
  exit 1
fi
codesign --verify --strict -R="$REQUIREMENT" "$HELPER"
status=0
for pin in $PINNED; do
  arch="${pin%%=*}"
  want="${pin#*=}"
  got="$(codesign -d -vvv --arch "$arch" "$HELPER" 2>&1 | sed -n 's/^CDHash=//p')"
  echo "keychain helper $arch: cdhash $got"
  if [ "$got" != "$want" ]; then
    echo "::error::The keychain helper's $arch cdhash is $got, not the pinned $want: the vault key it saved would ask for the password."
    status=1
  fi
done
exit "$status"

#!/usr/bin/env bash
# Keychain helper test (#150), on a macOS runner with the Backstage
# certificate imported (keychain-helper.yml). Two builds of a stand-in for the
# app (keychain-helper-parent.c), signed like the app but with different
# code, play two releases. The keychain is told never to ask
# (BACKSTAGE_KEYCHAIN_NO_UI): anything that would have shown the login
# password prompt fails instead. Checks:
#   1. a key saved through the helper by one build reads back for the other
#      build, as after an update, with nothing asking;
#   2. the helper serves nobody but Backstage;
#   3. other programs still cannot read the helper's item without the user;
#   4. the bug itself: an item the app made on its own (2.0.20 and older)
#      cannot be read by the next build without the user.
#   keychain-helper-test.sh <signed helper binary>
set -euo pipefail

HELPER_BIN="${1:?signed helper binary}"
: "${APPLE_SIGNING_IDENTITY:?the Backstage certificate, from .github/actions/macos-signing}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="$(mktemp -d)"
FAILS=0

check() { # check <name> <command...>
  local name="$1"; shift
  if "$@"; then echo "PASS $name"; else echo "FAIL $name"; FAILS=$((FAILS + 1)); fi
}
exits() { # exits <code> <command...>: the command ends with exactly that code
  local want="$1" got=0; shift
  "$@" >"$WORK/out" 2>"$WORK/err" || got=$?
  sed 's/^/    /' "$WORK/err"
  [ "$got" = "$want" ] || { echo "    exit $got, expected $want"; return 1; }
}
reads() { # reads <hex> <command...>: the command prints the key and succeeds
  local want="$1" got
  shift
  got="$("$@" 2>"$WORK/err")" || { sed 's/^/    /' "$WORK/err"; return 1; }
  [ "$got" = "$want" ] || { echo "    read another value"; return 1; }
}
cdhash() { codesign -d -vvv "$1" 2>&1 | sed -n 's/^CDHash=//p'; }

# Copied as it is, like the app build does: never signed again.
HELPER="$WORK/Backstage Keychain"
cp "$HELPER_BIN" "$HELPER"
codesign -d -r- "$HELPER" 2>&1 | grep '^designated'
check "the helper is signed with the Backstage certificate" \
  codesign --verify --strict -R='identifier "com.backstage.desktop.keychain" and certificate leaf = H"be8cf1fa5317836a7257d7d45e056414fc718334"' "$HELPER"

for build in build1 build2 stranger; do
  clang -O2 -Wall -DVARIANT="\"$build\"" -framework Security \
    -o "$WORK/$build" "$ROOT/.github/scripts/keychain-helper-parent.c"
done
codesign --force --sign "$APPLE_SIGNING_IDENTITY" --identifier com.backstage.desktop "$WORK/build1"
codesign --force --sign "$APPLE_SIGNING_IDENTITY" --identifier com.backstage.desktop "$WORK/build2"
# Same identifier, ad hoc: what any other program can claim.
codesign --force --sign - --identifier com.backstage.desktop "$WORK/stranger"
echo "build1 $(cdhash "$WORK/build1"), build2 $(cdhash "$WORK/build2"), helper $(cdhash "$HELPER")"
check "the two app builds are different programs to the keychain (cdhash)" \
  test "$(cdhash "$WORK/build1")" != "$(cdhash "$WORK/build2")"

export BACKSTAGE_KEYCHAIN_NO_UI=1
SERVICE="backstage-ci-150-$(openssl rand -hex 6)"
NEW=vault-key-test
OLD=encryption-key-test
KEY="$(openssl rand -hex 32)"
OLD_KEY="$(openssl rand -hex 32)"
# The runner is thrown away after the job; only the helper's item is removed
# (deleting the other one could open a prompt and hang the job).
trap '"$WORK/build1" "$HELPER" delete "$SERVICE" "$NEW" >/dev/null 2>&1 || true' EXIT

# 1. Saved by one build, read by the next.
check "build 1 saves a key through the helper" \
  exits 0 bash -c 'printf "%s\n" "$1" | "$2" "$3" set "$4" "$5"' _ "$KEY" "$WORK/build1" "$HELPER" "$SERVICE" "$NEW"
check "build 2 reads it through the helper with nothing asking" \
  reads "$KEY" "$WORK/build2" "$HELPER" get "$SERVICE" "$NEW"
check "build 1 still reads it" reads "$KEY" "$WORK/build1" "$HELPER" get "$SERVICE" "$NEW"
check "build 2 replaces it and build 1 reads the new value" \
  exits 0 bash -c 'printf "%s\n" "$1" | "$2" "$3" set "$4" "$5"' _ "$OLD_KEY" "$WORK/build2" "$HELPER" "$SERVICE" "$NEW"
check "build 1 reads the replaced key" reads "$OLD_KEY" "$WORK/build1" "$HELPER" get "$SERVICE" "$NEW"

# 2. Nobody else gets anything from the helper.
check "a caller not signed with the Backstage certificate is refused" \
  exits 4 "$WORK/stranger" "$HELPER" get "$SERVICE" "$NEW"
check "the helper run on its own (its parent is the shell) is refused" \
  exits 4 "$HELPER" get "$SERVICE" "$NEW"

# 3. The item stays closed to other programs.
check "build 2 cannot read the helper's item without the user" \
  exits 10 "$WORK/build2" direct-get "$SERVICE" "$NEW"

# 4. The old way, for comparison: the app opens its own item.
check "build 1 saves an item itself, as 2.0.20 did" \
  exits 0 bash -c 'printf "%s\n" "$1" | "$2" direct-set "$3" "$4"' _ "$OLD_KEY" "$WORK/build1" "$SERVICE" "$OLD"
check "build 1 reads its own item" reads "$OLD_KEY" "$WORK/build1" direct-get "$SERVICE" "$OLD"
check "build 2 cannot read build 1's own item without the user (the #150 prompt)" \
  exits 10 "$WORK/build2" direct-get "$SERVICE" "$OLD"
check "the helper cannot read it without the user either (the one prompt of the move)" \
  exits 5 "$WORK/build1" "$HELPER" get "$SERVICE" "$OLD"

check "the helper deletes its item" exits 0 "$WORK/build1" "$HELPER" delete "$SERVICE" "$NEW"
check "a deleted item is not found (exit 3)" exits 3 "$WORK/build2" "$HELPER" get "$SERVICE" "$NEW"

echo "failures: $FAILS"
[ "$FAILS" -eq 0 ]

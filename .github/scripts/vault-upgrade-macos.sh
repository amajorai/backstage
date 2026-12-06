#!/usr/bin/env bash
# Credential vault upgrade test on macOS (called by vault-upgrade-test.yml).
#
# 1. Install the old release, save two API keys through its own onboarding
#    screens (clicked and typed as a user would, see screen-ui.swift).
# 2. Install the new build over it, open it, and check that both keys still
#    read back in its Settings, that the vault key moved from the .mk file to
#    the login keychain, and that the encrypted files were not rewritten.
# 3. Quit and reopen the new build and check again (the key now comes from the
#    keychain only).
# Screenshots, on-screen text and file listings go to $OUT.
set -euo pipefail

: "${REPO:?}" "${OLD_TAG:?}" "${OUT:?}"
BUNDLE_ID=com.backstage.desktop
APP=/Applications/Backstage.app
DATA="$HOME/Library/Application Support/$BUNDLE_ID"
VAULT="$DATA/secure_storage"
WORK="$(mktemp -d)"
mkdir -p "$OUT"
# Test values only, never real keys.
GEMINI_KEY="AIzaSyTEST-backstage-vault-upgrade-gemini-0001"
YOUTUBE_KEY="AIzaSyTEST-backstage-vault-upgrade-youtube-0002"
FAILS=0

log() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$OUT/summary.txt"; }
check() { # check <name> <command...>
  local name="$1"; shift
  if "$@" >>"$OUT/checks.log" 2>&1; then log "PASS $name"; else log "FAIL $name"; FAILS=$((FAILS + 1)); fi
}
shot() { screencapture -x "$OUT/$1.png" || log "screenshot $1 failed"; }

# UI driver: Vision OCR finds text on screen, CGEvent clicks and types. The
# accessibility tree of the web view is not readable on the runner.
UI="$WORK/screen-ui"
# Vision OCR returns no text on the runner's paravirtual GPU; screen-ui falls
# back to Tesseract then.
if ! command -v tesseract >/dev/null 2>&1; then
  HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1 brew install tesseract >"$OUT/brew-tesseract.log" 2>&1 \
    || log "tesseract install failed"
fi
swiftc -O -o "$UI" "$(dirname "$0")/screen-ui.swift"
ui() { "$UI" "$@"; }
screen_text() { local rc=0; ui text >"$OUT/$1.ocr.txt" 2>&1 || rc=$?; echo "screen-ui exit $rc" >>"$OUT/$1.ocr.txt"; }
click() { log "click $1: $(ui click "$1" 2>&1)"; sleep "${2:-2}"; }
next_until() { # next_until <text>: press Next until <text> shows on screen
  local i
  for i in $(seq 1 16); do
    ui text >"$OUT/step-${1// /_}-$i.ocr.txt" 2>&1 || true
    ui find "$1" >/dev/null 2>&1 && return 0
    ui click "Next" >/dev/null 2>&1 || true
    sleep 2
  done
  ui find "$1" >/dev/null 2>&1
}
windows() { osascript -e "tell application \"System Events\" to count windows of (first process whose bundle identifier is \"$BUNDLE_ID\")" 2>/dev/null || echo 0; }

launch() {
  open "$APP"
  for _ in $(seq 1 60); do
    if [ "$(windows)" -gt 0 ] 2>/dev/null; then break; fi
    sleep 2
  done
  sleep 10
  log "launched $(defaults read "$APP/Contents/Info" CFBundleShortVersionString 2>/dev/null)"
}

quit_app() {
  osascript -e "tell application id \"$BUNDLE_ID\" to quit" || true
  for _ in $(seq 1 20); do pgrep -f "$APP/Contents/MacOS" >/dev/null || return 0; sleep 1; done
  pkill -f "$APP/Contents/MacOS" || true
  sleep 2
}

install_dmg() { # install_dmg <dmg>
  local mnt="$WORK/mnt"
  mkdir -p "$mnt"
  hdiutil attach -nobrowse -readonly -mountpoint "$mnt" "$1" >/dev/null
  rm -rf "$APP"
  cp -R "$mnt"/*.app "$APP"
  hdiutil detach "$mnt" >/dev/null
  xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true
  log "installed $(basename "$1"): $(defaults read "$APP/Contents/Info" CFBundleShortVersionString)"
}

vault_listing() { # vault_listing <name>
  { ls -la "$VAULT" || true; echo; (cd "$VAULT" && shasum -a 256 ./*.enc) || true; } >"$OUT/$1.vault.txt" 2>&1
}

enc_sums() { (cd "$VAULT" && shasum -a 256 ./*.enc); }

# ---------- 1. Old release ----------
log "old release $OLD_TAG"
OLD_DMG="Backstage_${OLD_TAG#v}_aarch64.dmg"
gh release download "$OLD_TAG" -R "$REPO" -p "$OLD_DMG" -D "$WORK/old"
install_dmg "$WORK/old/$OLD_DMG"
rm -rf "$DATA"
launch
shot 01-old-first-launch
screen_text 01-old-first-launch
# OCR diagnostics: which engine ran and what Tesseract reads on its own.
log "tesseract: $(command -v tesseract || echo missing) $(tesseract --version 2>&1 | head -1)"
tesseract "$OUT/01-old-first-launch.png" stdout --psm 11 >"$OUT/01-old-first-launch.tesseract.txt" 2>&1 || true

# 1.5.3 titles the step "Supercharge with AI" (OCR may read AI as Al); its
# key field has autoFocus and
# a grey placeholder that OCR may not read, so the click is only a backup.
check "old onboarding reaches the Gemini key step" next_until "Supercharge with"
click "Gemini API key" 1                       # focus the key field
ui type "$GEMINI_KEY"
ui key return
sleep 3
shot 02-old-gemini-saved
screen_text 02-old-gemini-saved
check "old UI shows: Gemini API key saved" ui find "Gemini API key saved"

check "old onboarding reaches the YouTube key step" next_until "Enable Discovery"
click "YouTube API key" 1
ui type "$YOUTUBE_KEY"
ui key return
sleep 3
shot 03-old-youtube-saved
screen_text 03-old-youtube-saved
# OCR reads "API" as "APl" here; only this step is on screen, so "key saved" is enough.
check "old UI shows: YouTube API key saved" ui find "key saved"

check "old onboarding reaches its last step" next_until "Get Started"
click "Get Started" 5
shot 04-old-main
screen_text 04-old-main
quit_app
vault_listing 04-old
check "old release saved the Gemini key" test -s "$VAULT/gemini_api_key.enc"
check "old release saved the YouTube key" test -s "$VAULT/youtube_api_key.enc"
check "old release keeps its vault key in .mk" test -s "$VAULT/.mk"
enc_sums >"$WORK/before.sums" || true

# ---------- 2. New build over it ----------
if [ -z "${BUILD_RUN_ID:-}" ]; then
  BUILD_RUN_ID="$(gh run list -R "$REPO" --workflow build.yml --branch master --event push --status success -L 1 --json databaseId -q '.[0].databaseId')"
fi
log "new build from Build run $BUILD_RUN_ID"
gh run download "$BUILD_RUN_ID" -R "$REPO" -p 'backstage-*-macos-arm64' -D "$WORK/new"
NEW_DMG="$(find "$WORK/new" -name '*.dmg' | head -1)"
install_dmg "$NEW_DMG"

HASH="$(printf '%s' "$VAULT" | shasum -a 256 | cut -d' ' -f1)"
ACCOUNT="encryption-key-$HASH"
security delete-generic-password -s Backstage -a "$ACCOUNT" >/dev/null 2>&1 || true

for round in 1 2; do
  launch
  shot "1${round}-new-launch-$round"
  screen_text "1${round}-new-launch-$round"
  if ui find "Skip setup" >/dev/null 2>&1; then  # onboarding shown again
    log "round $round: the new build opened on its onboarding"
    click "Skip setup" 4
  fi
  click "No projects yet" 1                   # give the window keyboard focus
  # Settings: the gear in the bottom toolbar (1024x768 runner screen); Cmd+K
  # did not open the palette on the runner.
  log "click Settings gear: $(ui clickxy 954 683 2>&1)"; sleep 4
  if ui find "AI" >/dev/null 2>&1; then click "AI" 3; else click "Al" 3; fi
  shot "1${round}-new-settings-ai-$round"
  screen_text "1${round}-new-settings-ai-$round"
  click "Discovery" 3
  shot "1${round}-new-settings-discovery-$round"
  screen_text "1${round}-new-settings-discovery-$round"
  quit_app
  vault_listing "1${round}-new-$round"
  check "round $round: Gemini key reads back (Settings AI shows Remove, not the key field)" \
    grep -q "Remove" "$OUT/1${round}-new-settings-ai-$round.ocr.txt"
  check "round $round: YouTube key reads back (Settings Discovery shows Remove, not the key field)" \
    grep -q "Remove" "$OUT/1${round}-new-settings-discovery-$round.ocr.txt"
  check "round $round: .mk removed after the move to the keychain" test ! -e "$VAULT/.mk"
  check "round $round: vault key in the login keychain (service Backstage, $ACCOUNT)" \
    security find-generic-password -s Backstage -a "$ACCOUNT"
  # Only the files 1.5.3 wrote: 2.0.0 can add others (mcp_bridge_token.enc
  # appeared on a Windows upgrade, not on this runner).
  check "round $round: encrypted files unchanged (sha256)" bash -c 'cd "$1" && shasum -a 256 -c "$2"' _ "$VAULT" "$WORK/before.sums"
done

cp -R "$HOME/Library/Logs/$BUNDLE_ID" "$OUT/app-logs" 2>/dev/null || true
log "failures: $FAILS"
[ "$FAILS" -eq 0 ]

#!/usr/bin/env bash
# Credential vault upgrade test on macOS (called by vault-upgrade-test.yml).
#
# 1. Install the old release, save two API keys through its own onboarding
#    screens (driven through macOS accessibility, as a user would type them).
# 2. Install the new build over it, open it, and check that both keys still
#    read back in its Settings, that the vault key moved from the .mk file to
#    the login keychain, and that the encrypted files were not rewritten.
# 3. Quit and reopen the new build and check again (the key now comes from the
#    keychain only).
# Screenshots, accessibility dumps and file listings go to $OUT.
set -euo pipefail

: "${REPO:?}" "${OLD_TAG:?}" "${OUT:?}"
BUNDLE_ID=com.backstage.desktop
APP=/Applications/Backstage.app
DATA="$HOME/Library/Application Support/$BUNDLE_ID"
VAULT="$DATA/secure_storage"
WORK="$(mktemp -d)"
AX="$WORK/ax.applescript"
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

cat >"$AX" <<'APPLESCRIPT'
on findEl(w, label)
  tell application "System Events"
    repeat with e in (entire contents of w)
      set d to ""
      set n to ""
      try
        set d to description of e
      end try
      try
        set n to name of e
      end try
      if d is label or n is label then return e
    end repeat
  end tell
  return missing value
end findEl

on run argv
  set act to item 1 of argv
  set label to ""
  if (count of argv) > 1 then set label to item 2 of argv
  tell application "System Events"
    set p to first process whose bundle identifier is "com.backstage.desktop"
    set frontmost of p to true
    if act is "windows" then return (count of windows of p) as text
    set w to window 1 of p
    if act is "press" then
      set e to my findEl(w, label)
      if e is missing value then error "No element labelled " & label
      perform action "AXPress" of e
      return "pressed " & label
    else if act is "type" then
      keystroke label
      return "typed"
    else if act is "enter" then
      key code 36
      return "enter"
    else if act is "dump" then
      set out to ""
      repeat with e in (entire contents of w)
        set r to ""
        set d to ""
        set n to ""
        set v to ""
        try
          set r to role of e
        end try
        try
          set d to description of e
        end try
        try
          set n to name of e
        end try
        try
          set v to (value of e) as text
        end try
        set out to out & r & " | " & n & " | " & d & " | " & v & linefeed
      end repeat
      return out
    end if
  end tell
end run
APPLESCRIPT

ax() { osascript "$AX" "$@"; }
dump() { ax dump >"$OUT/$1.ax.txt" 2>&1 || true; }
press() { log "press $1: $(ax press "$1" 2>&1)"; sleep "${2:-2}"; }

launch() {
  open "$APP"
  for _ in $(seq 1 60); do
    if [ "$(ax windows 2>/dev/null || echo 0)" -gt 0 ] 2>/dev/null; then break; fi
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
dump 01-old-first-launch

press "Step 10" 3                  # onboarding: Gemini API key step
ax type "$GEMINI_KEY" >/dev/null || log "typing the Gemini key failed"
ax enter >/dev/null || log "Enter failed"
sleep 3
shot 02-old-gemini-saved
dump 02-old-gemini-saved

press "Step 12" 3                  # onboarding: YouTube API key step
ax type "$YOUTUBE_KEY" >/dev/null || log "typing the YouTube key failed"
ax enter >/dev/null || log "Enter failed"
sleep 3
shot 03-old-youtube-saved
dump 03-old-youtube-saved

press "Step 15" 3                  # last onboarding step
press "Get Started" 5
shot 04-old-main
quit_app
vault_listing 04-old
check "old release saved the Gemini key" test -s "$VAULT/gemini_api_key.enc"
check "old release saved the YouTube key" test -s "$VAULT/youtube_api_key.enc"
check "old release keeps its vault key in .mk" test -s "$VAULT/.mk"
grep -q "Gemini API key saved" "$OUT/02-old-gemini-saved.ax.txt" && log "old UI showed: Gemini API key saved" || log "old UI text 'Gemini API key saved' not found in the dump"
grep -q "YouTube API key saved" "$OUT/03-old-youtube-saved.ax.txt" && log "old UI showed: YouTube API key saved" || log "old UI text 'YouTube API key saved' not found in the dump"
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
  press "Settings" 3
  press "AI" 3
  shot "1${round}-new-settings-ai-$round"
  dump "1${round}-new-settings-ai-$round"
  press "Discovery" 3
  shot "1${round}-new-settings-discovery-$round"
  dump "1${round}-new-settings-discovery-$round"
  quit_app
  vault_listing "1${round}-new-$round"
  check "round $round: Gemini key reads back (Settings AI shows Remove, not the key field)" \
    grep -q "Remove" "$OUT/1${round}-new-settings-ai-$round.ax.txt"
  check "round $round: YouTube key reads back (Settings Discovery shows Remove, not the key field)" \
    grep -q "Remove" "$OUT/1${round}-new-settings-discovery-$round.ax.txt"
  check "round $round: .mk removed after the move to the keychain" test ! -e "$VAULT/.mk"
  check "round $round: vault key in the login keychain (service Backstage, $ACCOUNT)" \
    security find-generic-password -s Backstage -a "$ACCOUNT"
  enc_sums >"$WORK/after.sums" || true
  check "round $round: encrypted files unchanged (sha256)" diff "$WORK/before.sums" "$WORK/after.sums"
done

cp -R "$HOME/Library/Logs/$BUNDLE_ID" "$OUT/app-logs" 2>/dev/null || true
log "failures: $FAILS"
[ "$FAILS" -eq 0 ]

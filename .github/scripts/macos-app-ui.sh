#!/usr/bin/env bash
# Shared helpers for the tests that drive the installed app on a macOS runner
# (vault-upgrade-macos.sh, update-proof-macos.sh, installed-app-macos.sh).
# Source this file after setting OUT (folder for screenshots and logs) and WORK (scratch folder).
BUNDLE_ID=com.backstage.desktop
APP=/Applications/Backstage.app
DATA="$HOME/Library/Application Support/$BUNDLE_ID"
FAILS=0
SKIPPED=0
mkdir -p "$OUT"

log() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$OUT/summary.txt"; }
check() { # check <name> <command...>
  local name="$1"; shift
  if "$@" >>"$OUT/checks.log" 2>&1; then log "PASS $name"; else log "FAIL $name"; FAILS=$((FAILS + 1)); fi
}
# Something this machine cannot do: never a pass and never a failure of the app.
not_tested() { # not_tested <name> <why>
  SKIPPED=$((SKIPPED + 1))
  log "NOT TESTED HERE $1, because $2"
  echo "::warning title=Not tested here::$1, because $2"
  echo "- Not tested here: $1, because $2" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
}
shot() { screencapture -x "$OUT/$1.png" || log "screenshot $1 failed"; }

# UI driver: Vision OCR finds text on screen, CGEvent clicks and types. The
# accessibility tree of the web view is not readable on the runner.
UI="$WORK/screen-ui"
ui_setup() {
  # Vision OCR returns no text on the runner's paravirtual GPU; screen-ui falls
  # back to Tesseract then.
  if ! command -v tesseract >/dev/null 2>&1; then
    HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1 brew install tesseract >"$OUT/brew-tesseract.log" 2>&1 \
      || log "tesseract install failed"
  fi
  swiftc -O -o "$UI" "$(dirname "${BASH_SOURCE[0]}")/screen-ui.swift"
}
ui() { "$UI" "$@"; }
screen_text() { local rc=0; ui text >"$OUT/$1.ocr.txt" 2>&1 || rc=$?; echo "screen-ui exit $rc" >>"$OUT/$1.ocr.txt"; }
click() { log "click $1: $(ui click "$1" 2>&1)"; sleep "${2:-2}"; }
windows() { osascript -e "tell application \"System Events\" to count windows of (first process whose bundle identifier is \"$BUNDLE_ID\")" 2>/dev/null || echo 0; }
app_version() { defaults read "$APP/Contents/Info" CFBundleShortVersionString 2>/dev/null || echo none; }

launch() {
  open "$APP"
  for _ in $(seq 1 60); do
    if [ "$(windows)" -gt 0 ] 2>/dev/null; then break; fi
    sleep 2
  done
  sleep 10
  log "launched $(app_version)"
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
  log "installed $(basename "$1"): $(app_version)"
}

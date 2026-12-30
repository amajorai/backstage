#!/usr/bin/env bash
# In-app update proof on macOS (called by update-proof-macos.yml).
#
# Installs a released build, starts it and lets it find the newer release by
# itself. Waits for the app's own prompt, clicks its button as a user would
# (see screen-ui.swift) and checks that the app comes back on the new version
# with no other window on the way. A screenshot every few seconds and the
# list of all windows on screen go to $OUT/timeline.
#   FROM_TAG   release to start from, such as v2.0.9
#   PROMPT     text of the app's prompt (default "Update ready")
#   BUTTON     text of its button (default "Restart")
#   TO_VERSION version expected afterwards (default: the latest release)
#   UPDATE_ENDPOINT  optional latest.json of another release of this repo
#   DOCK_CHECK "true": also restart the updated app 14 times and count its Dock
#              icons (macos-dock-check.sh, about 4 minutes)
set -euo pipefail

: "${REPO:?}" "${FROM_TAG:?}" "${OUT:?}"
PROMPT="${PROMPT:-Update ready}"
BUTTON="${BUTTON:-Restart}"
WORK="$(mktemp -d)"
# shellcheck source=.github/scripts/macos-app-ui.sh
source "$(dirname "$0")/macos-app-ui.sh"
# shellcheck source=.github/scripts/macos-dock-check.sh
source "$(dirname "$0")/macos-dock-check.sh"
TIMELINE="$OUT/timeline"
mkdir -p "$TIMELINE"
ui_setup

visible_windows() { # "process: window title; ..." for every window on screen
  osascript <<'OSA' 2>/dev/null || true
set out to ""
tell application "System Events"
  repeat with p in (every process whose visible is true or name is "SecurityAgent")
    set n to name of p
    repeat with w in (every window of p)
      set out to out & n & ": " & (name of w) & "; "
    end repeat
  end repeat
end tell
return out
OSA
}

timeline() { # a screenshot and the window list every 3 seconds until stopped
  local i=0
  while [ ! -e "$WORK/stop-timeline" ]; do
    i=$((i + 1))
    screencapture -x "$TIMELINE/$(printf '%03d' "$i").png" 2>/dev/null || true
    echo "[$(date -u +%H:%M:%S)] $(printf '%03d' "$i") v$(app_version) | $(visible_windows)" >>"$TIMELINE/windows.log"
    sleep 3
  done
}

TO_VERSION="${TO_VERSION:-$(gh release view -R "$REPO" --json tagName -q .tagName)}"
TO_VERSION="${TO_VERSION#v}"
FROM_VERSION="${FROM_TAG#v}"
log "update proof $FROM_VERSION -> $TO_VERSION (prompt \"$PROMPT\", button \"$BUTTON\")"

DMG="Backstage_${FROM_VERSION}_aarch64.dmg"
gh release download "$FROM_TAG" -R "$REPO" -p "$DMG" -D "$WORK/old"
install_dmg "$WORK/old/$DMG"
rm -rf "$DATA"
check "installed version is $FROM_VERSION" test "$(app_version)" = "$FROM_VERSION"
ONE_ICON=0
if has_mac_restart; then ONE_ICON=1; fi
if [ -n "${UPDATE_ENDPOINT:-}" ]; then
  launchctl setenv BACKSTAGE_UPDATE_ENDPOINT "$UPDATE_ENDPOINT"
  log "update endpoint $UPDATE_ENDPOINT"
fi

# Up to 2.0.20 the app kept its vault key in a keychain item that only its own
# build may read. The first start after such an update has to copy that key, and
# macOS asks for the keychain password (#150); nothing can skip that. The test
# answers as a user would, so it gives this machine a keychain of its own with a
# password it knows. macOS checks the item's trusted apps first and its
# partition list second. Up to 2.0.13 the app had no fixed certificate, so the
# new build is on neither, and "Allow" (this one time) is asked at both; "Always
# Allow" at the first would settle both. From 2.0.14 only the second asks.
ASKS_ONCE=0
QUESTIONS=1
if [ "$(printf '%s\n' "$FROM_VERSION" 2.0.20 | sort -V | tail -1)" = 2.0.20 ]; then
  ASKS_ONCE=1
  if [ "$(printf '%s\n' "$FROM_VERSION" 2.0.13 | sort -V | tail -1)" = 2.0.13 ]; then QUESTIONS=2; fi
  KEYCHAIN="$HOME/Library/Keychains/update-proof.keychain-db"
  KEYCHAIN_PASSWORD="update-proof-only"
  security create-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN"
  security set-keychain-settings "$KEYCHAIN"
  security unlock-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN"
  security list-keychains -d user -s "$KEYCHAIN"
  security default-keychain -d user -s "$KEYCHAIN"
  log "keychain of this test: $(security default-keychain -d user)"
fi
password_window() { visible_windows | grep -q SecurityAgent; }

timeline &
launch
shot "01-started-$FROM_VERSION"
screen_text "01-started-$FROM_VERSION"

# A fresh install opens on the onboarding, and the app looks for updates only
# once that is done, so the test skips it the way a user can.
if ui find "Skip setup" >/dev/null 2>&1; then
  click "Skip setup" 6
  shot "01b-after-onboarding"
fi

# From here the app checks for updates and downloads by itself; nothing is
# clicked until its prompt shows.
found=0
for _ in $(seq 1 80); do
  if ui find "$PROMPT" >/dev/null 2>&1; then found=1; break; fi
  sleep 5
done
shot "02-prompt"
check "the app shows \"$PROMPT\" by itself" test "$found" = 1
check "the installed app is still $FROM_VERSION before the restart" test "$(app_version)" = "$FROM_VERSION"

# The prompt folds to its title after a few seconds, faster than the test reads
# the screen, and goes away by itself. The pointer over it opens it and keeps it
# open, so that comes first.
press() { # press <text>: true when the text was there to click
  local hit rc=0
  hit="$(ui click "$1" 2>/dev/null)" || rc=$?
  log "click $1: $hit"
  return "$rc"
}
OLD_PID="$(app_pid)"
restarting() { # restarting <seconds>: the app installs the update or has quit
  for _ in $(seq 1 "$1"); do
    if [ "$(app_version)" != "$FROM_VERSION" ] || [ "$(app_pid)" != "$OLD_PID" ]; then return 0; fi
    sleep 1
  done
  return 1
}
started=0
if ui hover "$PROMPT" >/dev/null 2>&1; then
  sleep 1
  shot "02b-prompt-open"
fi
if press "$BUTTON" && restarting 40; then started=1; fi
# Without the prompt the test takes the other way a user has: the command
# palette.
if [ "$started" = 0 ]; then
  log "no restart from the prompt; the command palette instead"
  shot "02c-before-palette"
  ui key cmdk; sleep 2
  ui type "restart to update"; sleep 2
  shot "02d-palette"
  # The typed words stand in the search field; Return takes the first command.
  screen_text "02d-palette"
  if grep -q "Restart to Update" "$OUT/02d-palette.ocr.txt"; then
    ui key return
    if restarting 60; then started=1; fi
  fi
fi
check "the update starts after \"$BUTTON\"" test "$started" = 1
back=0
answered=0
for _ in $(seq 1 150); do
  if [ "$ASKS_ONCE" = 1 ] && [ "$answered" -lt 3 ] && password_window; then
    answered=$((answered + 1))
    sleep 2
    shot "02e-keychain-question-$answered"
    ui type "$KEYCHAIN_PASSWORD"; sleep 1
    press Allow || true
    sleep 5
    shot "02f-keychain-answered-$answered"
  fi
  if [ "$(app_version)" = "$TO_VERSION" ] && pgrep -f "$APP/Contents/MacOS" >/dev/null \
    && [ "$(windows)" -gt 0 ] 2>/dev/null; then back=1; break; fi
  sleep 2
done
sleep 12
shot "03-after-restart-$(app_version)"
screen_text "03-after-restart"
ICONS="$(dock_count)"
log "Dock after the restart: $(dock_line)"
touch "$WORK/stop-timeline"
wait || true

check "the installed app is $TO_VERSION after the restart" test "$(app_version)" = "$TO_VERSION"
check "the app is running again with a window" test "$back" = 1
if [ "$ASKS_ONCE" = 1 ]; then
  check "no installer window was on screen" \
    bash -c '! grep -Eiq "Installer:|osascript" "$0"' "$TIMELINE/windows.log"
  check "keychain password questions: $QUESTIONS, as known for $FROM_VERSION (asked: $answered)" test "$answered" = "$QUESTIONS"
else
  check "no installer or password window was on screen" \
    bash -c '! grep -Eiq "SecurityAgent|Installer:|osascript" "$0"' "$TIMELINE/windows.log"
fi
# The keychain prompt (#150) belongs to SecurityAgent, which System Events may
# not list: its text on screen after the restart counts too.
check "no keychain password prompt after the restart" \
  bash -c '! grep -Eiq "wants to (use|access).*keychain|in your keychain|keychain password" "$0"' "$OUT/03-after-restart.ocr.txt"
# The old build does the restart, so this holds from the first one with
# mac_restart.sh on; before that two icons are the known bug (#219).
if [ "$ONE_ICON" = 1 ]; then
  check "one icon in the Dock after the restart" test "$ICONS" = 1
else
  log "Dock icons not checked: $FROM_VERSION restarts without mac_restart.sh"
fi
if [ "$ASKS_ONCE" = 1 ] && [ "$back" = 1 ]; then
  quit_app
  launch
  shot "04-second-start"
  check "the next start opens the app again" test "$(windows)" -gt 0
  check "the next start asks for no password" bash -c '! grep -q SecurityAgent <<<"$0"' "$(visible_windows)"
fi
if [ "${DOCK_CHECK:-}" = true ]; then dock_check; fi

quit_app
cp -R "$HOME/Library/Logs/$BUNDLE_ID" "$OUT/app-logs" 2>/dev/null || true
log "version before $FROM_VERSION, after $(app_version); failures: $FAILS"
[ "$FAILS" -eq 0 ]

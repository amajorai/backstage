#!/usr/bin/env bash
# An update on a Mac test machine, offered by feed.sh. PART is one of:
#   quit  a downloaded update waits and its message is gone: Cmd+Q installs it,
#         and the next start is the new version (#238)
#   tray  the download ends while the window is hidden: "Update ready" shows
#         when the window is back (#239)
set -uo pipefail
: "${DMG:?}" "${OUT:?}" "${PART:?}" "${FEED:?}" "${FEED_TAG:?}" "${FEED_FILE:?}"
WORK="$(mktemp -d)"
# shellcheck source=.github/scripts/macos-app-ui.sh
source "$(dirname "$0")/../macos-app-ui.sh"
TO="${FEED_TAG#v}"
look() { shot "$1"; screen_text "$1"; }
running() { pgrep -f "$APP/Contents/MacOS" >/dev/null; }
wait_for() { # wait_for <seconds> <command...>
  local end=$((SECONDS + $1)); shift
  while [ "$SECONDS" -lt "$end" ]; do "$@" >/dev/null 2>&1 && return 0; sleep 1; done
  return 1
}
asked() { grep -q "$1" "$FEED/asked.txt"; }
gone() { ! running; }
no_window() { [ "$(windows)" = 0 ]; }
binary() { shasum -a 256 "$1/Contents/MacOS/$(defaults read "$1/Contents/Info" CFBundleExecutable)" | cut -d' ' -f1; }
front() { osascript -e "tell application id \"$BUNDLE_ID\" to activate"; sleep 1; }

ui_setup
install_dmg "$DMG"
FROM="$(app_version)"
mkdir "$WORK/to"
tar -xzf "$FEED/files/$FEED_FILE" -C "$WORK/to"
NEW="$(binary "$WORK/to/Backstage.app")"
log "installed $FROM $(binary "$APP"); the update is $TO $NEW"
rm -rf "$DATA"
mkdir -p "$DATA/private"
echo '{"onboarding_completed": true}' >"$DATA/settings.json"
echo '{"trayNoticeShown": true}' >"$DATA/private/settings.json"

if [ "$PART" = quit ]; then
  touch "$FEED/go"
  launch
  check "the app shows \"Update ready\"" wait_for 120 ui find "Update ready"
  look 1-ready
  sleep 30 # the message stays 20 s, then the update waits
  look 2-waiting
  check "the update is downloaded and not installed yet" test "$(app_version)" = "$FROM"
  front
  began=$SECONDS
  osascript -e 'tell application "System Events" to keystroke "q" using command down'
  check "Cmd+Q ends the app" wait_for 60 gone
  log "the app ended after $((SECONDS - began)) s; on disk: $(app_version) $(binary "$APP")"
  sleep 5
  check "it stays closed" gone
  check "Cmd+Q installed the update (#238)" test "$(app_version)" = "$TO"
  check "the app file is the one of the update" test "$(binary "$APP")" = "$NEW"
  check "the signature of the installed app is whole" codesign --verify --deep --strict "$APP"
  launch
  look 3-next-start
  check "the next start opens the app" test "$(windows)" -gt 0
  log "running now: $(app_version)"
else
  launch
  look 1-started
  check "the app asked for the update" wait_for 90 asked "installer asked"
  osascript -e "tell application \"System Events\" to tell (first process whose bundle identifier is \"$BUNDLE_ID\") to click (first button of window 1 whose subrole is \"AXCloseButton\")"
  check "the red button hides the window" wait_for 15 no_window
  check "the app still runs" running
  look 2-hidden
  touch "$FEED/go"
  check "the download ended while the window was hidden" wait_for 60 asked "installer sent"
  sleep 45 # the message stays 20 s
  check "the window is still hidden" no_window
  open "$APP"
  check "\"Update ready\" shows when the window is back (#239)" wait_for 18 ui find "Update ready"
  look 3-back
  check "the window is back" test "$(windows)" -gt 0
  if ui hover "Update ready" >/dev/null 2>&1; then
    sleep 1
    look 4-open
    log "click Restart: $(ui click Restart 2>&1)"
    updated() { [ "$(app_version)" = "$TO" ] && running && [ "$(windows)" -gt 0 ]; }
    check "its Restart installs the update and starts the app" wait_for 90 updated
    sleep 5
    look 5-restarted
  fi
fi
quit_app
cp "$FEED/asked.txt" "$OUT/feed.txt"
cp -R "$HOME/Library/Logs/$BUNDLE_ID" "$OUT/app-logs" 2>/dev/null || true
sed 's/^/feed: /' "$OUT/feed.txt"
log "macOS, $PART: Backstage $FROM, $FAILS failed"
[ "$FAILS" -eq 0 ]

# shellcheck shell=bash disable=SC2034
# Capture parts of installed-app-macos.sh, which sources this file (Refs #165).
# Every display is filled with colored tiles, so that a toolbar, countdown or
# outline in a result shows, and so does the wrong display or place.
#   shots          screenshot shortcuts with every window closed to the menu bar
#   takes          recording the display with the shortcuts, pause, stop; Quit
#                  in the menu bar, and after it no key does anything
#   areas          recording an area and the last area again; a full quit
#   toolbar        the toolbar shortcut, and cancel. The toolbar may be captured
#                  here, which proves that the check of the other parts sees it
#   display        a second display: the one under the pointer, and the choice in
#                  the toolbar and in the picker, proved by what is on the result
#   displayretina  the same with a second display of 2 pixels a point
#   displaymenu    the choice in the menu bar, after a restart, and without the
#                  chosen display
SC="$WORK/mac-screens"
case "$PART" in toolbar | display*) HIDE=False ;; *) HIDE=True ;; esac
KEYS=(optshiftf optshifts optshift5 optshift6 optshiftr optshift1 optshift2 optshift3 optshift4 optshiftt optshiftp optshiftx)

content() { "$WORK/py/bin/python" "$HERE/installed-app/capture-content.py" "$@"; }
app_pid() { pgrep -f "$APP/Contents/MacOS" | head -1; }
# Layers from 20 on are the menu bar and what hangs on it.
app_windows() { "$SC" windows "$(app_pid)" | awk '$1 < 20'; }
open_windows() { app_windows | awk '$1 == 0'; }
no_windows() { app_windows >>"$OUT/checks.log"; [ -n "$(app_pid)" ] && [ -z "$(open_windows)" ]; }
floating() { app_windows | awk '$1 > 0' | grep .; }
shots_made() { find "$SHOTS" -name '*.png' | wc -l | tr -d ' '; }
known() { right ids "$DATA"; }
running() { some_ts; }
within() { # within <seconds> <command...>
  local end=$((SECONDS + $1)); shift
  while ! "$@"; do [ "$SECONDS" -lt "$end" ] || return 1; sleep 1; done
}
saved_display() { "$WORK/py/bin/python" -c 'import json, sys; print(json.dumps((json.load(open(sys.argv[1])).get("captureDisplay") or {}).get("display")))' "$DATA/private/settings.json"; }
chose() { saved_display; [ "$(saved_display | sed -n 's/.*"width": \([0-9]*\).*/\1/p')" = "$1" ]; } # chose <pixels wide>

prepare_captures() { # before the app starts: the tiles, no Dock, no first notice
  clang -fobjc-arc -O -o "$SC" "$HERE/installed-app/mac-screens.m" -framework AppKit -framework CoreGraphics 2>"$OUT/clang.log" || { log "mac-screens was not built"; cat "$OUT/clang.log"; exit 1; }
  defaults write com.apple.dock autohide -bool true; killall Dock 2>/dev/null
  case "$PART" in
  displayretina) second 1280 720 2 ;;
  display*) second 1280 720 1 ;;
  esac
  "$SC" pattern >"$OUT/pattern.log" 2>&1 &
  sleep 3
  "$WORK/py/bin/python" - "$DATA/private/settings.json" "$HIDE" <<'PY'
import json, sys
path = sys.argv[1]
saved = json.load(open(path))
saved["capture"] = {**(saved.get("capture") or {}), "hideFromCapture": sys.argv[2] == "True"}
saved["trayNoticeShown"] = True
json.dump(saved, open(path, "w"))
PY
}
second() { # second <points wide> <points high> <scale>: plugs a second display in
  "$SC" display "$1" "$2" "$3" >"$OUT/second-display.log" 2>&1 &
  SECOND=$!
  within 25 grep -q ready "$OUT/second-display.log"
  "$SC" list | tee -a "$OUT/summary.txt"
}
close_windows() {
  local try
  for try in 1 2 3 4; do
    if no_windows; then return 0; fi
    osascript >>"$OUT/checks.log" 2>&1 <<AS
tell application "System Events" to tell (first process whose bundle identifier is "$BUNDLE_ID")
  repeat with w in windows
    try
      click (first button of w whose subrole is "AXCloseButton")
    end try
  end repeat
end tell
AS
    sleep 2
  done
  no_windows
}
screens() { # what is on every display now, without Backstage
  screencapture -x -D 1 "$OUT/screen1.png"
  if [ -n "${SECOND:-}" ]; then screencapture -x -D 2 "$OUT/screen2.png"; fi
  read -r W1 H1 P1 Q1 <<<"$("$SC" list | awk '$1 == "main" { print $5, $6, $7, $8 }')"
  read -r X2 Y2 W2 H2 P2 Q2 <<<"$("$SC" list | awk '$1 == "second" { print $3, $4, $5, $6, $7, $8 }')"
  S1=$((P1 / W1)); S2=1; if [ -n "$X2" ]; then S2=$((P2 / W2)); fi
  log "main display $W1 x $H1 points, $P1 x $Q1 pixels; second display ${W2:-none} x $H2 points at ${X2:-none}, $P2 x $Q2 pixels"
}
# The menu bar has a clock and the recording light of macOS; the pointer is parked at 30, 500.
SKIP() { echo "skip=0,0,10000,$((40 * $1)) skip=0,$((470 * $1)),$((80 * $1)),$((80 * $1))"; }
park() { ui move "${1:-30}" 500; }
start_closed() {
  park
  close_windows
  check "closed to the menu bar: no window is open and Backstage runs" no_windows
  sleep 2
  screens
  look closed
}
box() { # box <scale> <x> <y> <w> <h>: points of a display as pixels
  echo "$(($2 * $1)),$(($3 * $1)),$(($4 * $1)),$(($5 * $1))"
}

# take_runs <name>: a recording starts, also after its countdown
take_runs() {
  if within 40 running; then log "PASS $1"; return 0; fi
  look "refused-$(date +%H%M%S)"; app_windows | tee -a "$OUT/summary.txt"
  log "FAIL $1"; FAILS=$((FAILS + 1)); return 1
}
# stop_take <name> <pixels wide> <pixels high> <least seconds> <most seconds>: into the library, the windows closed again
stop_take() {
  shot "$(echo "$1" | tr ' ' '-')-running"
  app_windows >"$OUT/windows-running.txt"; log "on the screen while it records: $(tr '\n' ';' <"$OUT/windows-running.txt")"
  ui key optshiftr
  check "$1: the stop key puts a video that plays in the library" right wait=90 taken "$DATA" "$2" "$3" "$4" "$5" $KNOWN
  sleep 4
  close_windows; park
}
shows() { # shows <name> <kind> <file> <screen> <place> [skip...]: check of capture-content.py with its numbers in the log
  local name="$1" kind="$2" file="$3" screen="$4" place="$5" said; shift 5
  if said="$(content "$kind" "$file" "$OUT/$screen.png" "$place" "$OUT/$(echo "$name" | tr -c 'a-zA-Z0-9\n' '-').png" "$@" 2>&1)"; then log "PASS $name"; else log "FAIL $name"; FAILS=$((FAILS + 1)); fi
  echo "$said" | sed 's/^/    /' | tee -a "$OUT/summary.txt"
}
menu_bar() { # opens the menu of the icon in the menu bar with the mouse
  local at bar
  for bar in 2 1; do
    at="$(osascript -e "tell application \"System Events\" to tell (first process whose bundle identifier is \"$BUNDLE_ID\") to get {position, size} of menu bar item 1 of menu bar $bar" 2>>"$OUT/checks.log")" || continue
    log "menu bar icon at $at"
    IFS=', ' read -r a b c d <<<"$at"
    ui move $((a + c / 2)) $((b + d / 2)); sleep 2
    ui clickxy $((a + c / 2)) $((b + d / 2)); sleep 2
    return 0
  done
  return 1
}
nothing_listens() { # after a full quit: every key, and nothing happens
  local shots ids
  check "after the full quit no process of Backstage is left" test -z "$(app_pid)"
  check "after the full quit no recorder is left" test -z "$(pgrep -f "$FILES/ffmpeg")"
  shots="$(shots_made)"; ids="$(known)"
  for one in "${KEYS[@]}"; do ui key "$one"; sleep 1; done
  sleep 6
  look after-quit
  check "after the full quit no key starts Backstage" test -z "$(app_pid)"
  check "after the full quit no key makes a screenshot" test "$(shots_made)" = "$shots"
  check "after the full quit no key makes a recording" test "$(known)" = "$ids"
  shows "after the full quit nothing shows on the screen" same "$OUT/after-quit.png" screen1 all $(SKIP "$S1")
}
window_keys() { # macOS has no capture of one window: the keys do nothing
  local shots; shots="$(shots_made)"
  ui key optshift5; sleep 2; ui key optshift3; sleep 5
  app_windows | tee -a "$OUT/checks.log"
  if [ "$(shots_made)" = "$shots" ] && ! running; then log "the window keys (Option+Shift+3 and 5) do nothing on macOS"; else log "FAIL a window key did something"; FAILS=$((FAILS + 1)); fi
  not_tested "a screenshot or recording of one window" "Backstage does not offer that on macOS"
}

run_shots() {
  start_closed
  ui key optshiftf
  check "Option+Shift+F with the windows closed makes a screenshot" within 15 test_shots 1
  shows "the screenshot of the display is the screen and nothing else" same "$SHOTS/*.png" screen1 all $(SKIP "$S1")
  # The card of the first screenshot is still up.
  log "on the screen: $(app_windows | tr '\n' ';')"
  ui key optshiftf
  check "a second screenshot right after it" within 15 test_shots 2
  shows "the card of the last screenshot is not on the next one" same "$SHOTS/*.png" screen1 all $(SKIP "$S1")
  sleep 12
  ui key optshifts; sleep 3
  check "the picker shows" floating
  ui drag 300 200 900 600
  check "Option+Shift+S and a drag make a screenshot of the area" within 15 test_shots 3
  shows "it is that area of the screen, without the picker" same "$SHOTS/*.png" screen1 "$(box "$S1" 300 200 600 400)"
  park
  sleep 10
  ui key optshift6
  check "Option+Shift+6 makes a screenshot of the last area again" within 15 test_shots 4
  shows "it is the same area again" same "$SHOTS/*.png" screen1 "$(box "$S1" 300 200 600 400)"
  sleep 12
  ui key optshiftt; sleep 3
  check "Option+Shift+T shows the toolbar with the windows closed" floating
  log "toolbar: $(app_windows | tr '\n' ';')"
  shot toolbar-up
  ui key optshiftf
  check "a screenshot while the toolbar shows" within 15 test_shots 5
  shows "the toolbar is not on the screenshot" same "$SHOTS/*.png" screen1 all $(SKIP "$S1")
  window_keys
  check "no window opened by all of this" no_windows
  cp "$SHOTS"/*.png "$OUT/"
}
test_shots() { [ "$(shots_made)" = "$1" ] && sleep 1; }

run_takes() {
  local files size
  start_closed
  KNOWN="$(known)"
  ui key optshift1; sleep 1
  app_windows >"$OUT/windows-countdown.txt"; log "during the countdown: $(tr '\n' ';' <"$OUT/windows-countdown.txt")"
  if take_runs "Option+Shift+1 with the windows closed starts a recording of the display"; then
    check "the toolbar shows while it records" floating
    sleep 5
    ui key optshiftp; sleep 4
    size="$(cat "$DATA"/recordings/*/display-*.ts | wc -c)"; sleep 8
    check "Option+Shift+P pauses: the recording does not grow for 8 s" test "$(cat "$DATA"/recordings/*/display-*.ts | wc -c)" = "$size"
    ui key optshiftp; sleep 7
    check "Option+Shift+P goes on: the recording grows again" test "$(cat "$DATA"/recordings/*/display-*.ts | wc -c)" -gt "$size"
    # About 5 and 7 seconds, and up to 4 before the pause is through; with the pause it would be 24 or more.
    stop_take "whole display" "$P1" "$Q1" 8 19
    shows "no toolbar, countdown or anything else on the recording of the display" same "take:$DATA" screen1 all $(SKIP "$S1")
  fi
  window_keys
  # The Record key starts what the toolbar has chosen: the whole display on a new installation.
  KNOWN="$(known)"
  ui key optshiftr
  if take_runs "Option+Shift+R with the windows closed starts a recording"; then sleep 6; stop_take "record key" "$P1" "$Q1" 2 15; fi
  check "the menu bar icon opens its menu" menu_bar
  look menu-bar
  click "Quit Backstage" 1
  check "Quit Backstage in the menu bar ends Backstage" within 20 gone
  pkill -f "$APP/Contents/MacOS"; sleep 1
  nothing_listens
}
gone() { [ -z "$(app_pid)" ]; }

run_areas() {
  start_closed
  KNOWN="$(known)"
  ui key optshift2; sleep 3
  check "Option+Shift+2 with the windows closed shows the picker" floating
  ui drag 300 200 900 600; sleep 1; park; sleep 1
  ui key return
  if take_runs "Return starts the recording of the area"; then
    sleep 5
    stop_take "area" $((600 * S1)) $((400 * S1)) 3 15
    shows "it is that area, without picker, countdown and outline" same "take:$DATA" screen1 "$(box "$S1" 300 200 600 400)"
  fi
  KNOWN="$(known)"
  ui key optshift4
  if take_runs "Option+Shift+4 with the windows closed records the last area again"; then
    sleep 5
    stop_take "last area" $((600 * S1)) $((400 * S1)) 3 15
    shows "it is the same area again, without countdown and outline" same "take:$DATA" screen1 "$(box "$S1" 300 200 600 400)"
  fi
  quit_app
  nothing_listens
}

run_toolbar() {
  start_closed
  ui key optshiftt; sleep 3
  look toolbar
  check "Option+Shift+T shows the toolbar with the windows closed" wait_text 10 Record
  ui key optshiftt; sleep 2
  check "Option+Shift+T hides it again" not_floating
  KNOWN="$(known)"
  ui key optshift1; sleep 1
  ui key optshiftx; sleep 2; shot cancel-countdown
  sleep 6
  check "Option+Shift+X in the countdown cancels: nothing records, the library is as it was" cancelled
  ui key optshift1
  if take_runs "a recording to cancel starts"; then
    sleep 3
    ui key optshiftx; sleep 2
    look cancel-asked
    check "Option+Shift+X in a recording asks first" wait_text 8 "Delete this take" Discard
    check "it still records while it asks" running
    word Discard 5
    shot cancelled
    check "Discard deletes the take" cancelled
  fi
  close_windows
  ui key optshift1
  if take_runs "a recording with a toolbar that may be captured starts"; then
    sleep 6; look toolbar-recording
    stop_take "with toolbar" "$P1" "$Q1" 2 15
    shows "the check of the other parts sees a toolbar that is on a recording" extra "take:$DATA" screen1 all $(SKIP "$S1")
  fi
}
not_floating() { ! floating; }
cancelled() { ! running && [ "$(known)" = "$KNOWN" ] && [ -z "$(ls "$DATA/recordings" 2>/dev/null | grep -v -F "$(known | tr ' ' '\n' | grep . || echo none)")" ]; }

# record_shows <name> <1|2> [area]: the running recording is stopped, and is display 1 or 2 and not the other one
record_shows() {
  local name="$1" on="$2" place=all wide="$P1" high="$Q1" scale="$S1"
  if [ "$on" = 2 ]; then wide="$P2"; high="$Q2"; scale="$S2"; fi
  if [ -n "${3:-}" ]; then place="$(box "$scale" 200 150 640 360)"; wide=$((640 * scale)); high=$((360 * scale)); fi
  if take_runs "$name: the recording starts"; then
    sleep 6
    stop_take "$name" "$wide" "$high" 2 20
    shows "$name: it shows display $on" most "take:$DATA" "screen$on" "$place"
    # A picture of another size is told apart by its size.
    if [ -z "${3:-}" ] || [ "$S1" = "$S2" ]; then shows_not "$name: it does not show display $((3 - on))" "screen$((3 - on))" "$place"; fi
  else
    ui key escape; close_windows
  fi
}
shows_not() { if [ "$P1" = "$P2" ] || [ "$3" != all ]; then shows "$1" other "take:$DATA" "$2" "$3"; fi; }
picker_on() { app_windows | awk -v x="$1" -v w="$2" '$1 > 0 && $2 == x && $4 == w' | grep .; }

run_display() {
  start_closed
  if [ -z "$X2" ]; then not_tested "a second display" "this machine did not take a virtual one"; return; fi
  cp "$OUT/second-display.log" "$OUT/second-display.txt"
  # 1. Nothing chosen: the display under the pointer.
  ui move $((X2 + 300)) 600; sleep 1
  ui key optshiftf
  check "pointer on display 2: a screenshot" within 15 test_shots 1
  shows "pointer on display 2: the screenshot is display 2" most "$SHOTS/*.png" screen2 all
  sleep 8
  ui key optshifts; sleep 3
  check "pointer on display 2: the picker is on display 2" picker_on "$X2" "$W2"
  ui drag $((X2 + 200)) 150 $((X2 + 840)) 510
  check "a screenshot of an area on display 2" within 15 test_shots 2
  shows "it is that area of display 2" most "$SHOTS/*.png" screen2 "$(box "$S2" 200 150 640 360)"
  sleep 8
  ui move $((X2 + 300)) 600; KNOWN="$(known)"
  ui key optshift1
  record_shows "pointer on display 2, nothing chosen" 2
  # 2. The toolbar, with the pointer on the main display.
  ui key optshiftt; sleep 3
  look toolbar
  read -r a b _ <<<"$(ui findword Area)"
  log "the display button is right of Area at $a, $b"
  ui clickxy $((a + 80)) "$b"; sleep 4
  look toolbar-displays
  check "the toolbar offers both displays" wait_text 5 "Display 2"
  word "$P2" 3
  look toolbar-chosen
  check "display 2 chosen in the toolbar is remembered" chose "$P2"
  KNOWN="$(known)"
  word Record 1
  record_shows "display 2 chosen in the toolbar" 2
  # 3. The picker. Its buttons are in the middle, below the hints.
  KNOWN="$(known)"
  ui key optshift2; sleep 3
  check "the picker opens on the chosen display 2" picker_on "$X2" "$W2"
  screencapture -x -D 2 "$OUT/picker-2.png"
  ui clickxy $((X2 + W2 / 2 - 50)) 96; sleep 3
  shot picker-1
  check "Main display in the picker moves it to the main display" picker_on 0 "$W1"
  check "the main display chosen in the picker is remembered" chose "$P1"
  ui drag 200 150 840 510; sleep 1; ui key return
  record_shows "area on the main display chosen in the picker" 1 area
  KNOWN="$(known)"
  ui key optshift2; sleep 3
  check "the picker opens on the chosen main display" picker_on 0 "$W1"
  look picker-main
  ui clickxy $((W1 / 2 + 60)) 96; sleep 3
  screencapture -x -D 2 "$OUT/picker-3.png"
  check "Display 2 in the picker moves it to display 2" picker_on "$X2" "$W2"
  check "display 2 chosen in the picker is remembered" chose "$P2"
  ui drag $((X2 + 200)) 150 $((X2 + 840)) 510; sleep 1; ui key return
  record_shows "area on display 2 chosen in the picker" 2 area
  KNOWN="$(known)"
  ui key optshift4
  record_shows "the last area again, on display 2" 2 area
  cp "$SHOTS"/*.png "$OUT/"
}

run_displaymenu() {
  start_closed
  if [ -z "$X2" ]; then not_tested "a second display" "this machine did not take a virtual one"; return; fi
  check "the menu bar icon opens its menu" menu_bar
  look menu-bar
  click "Display to record" 2
  look menu-displays
  click "Display 2, $P2" 3
  shot menu-chosen
  check "display 2 chosen in the menu bar is remembered" chose "$P2"
  KNOWN="$(known)"
  ui key optshift1
  record_shows "display 2 chosen in the menu bar" 2
  KNOWN="$(known)"
  menu_bar; look menu-bar-again
  click "Record the d" 1; park # the text reader makes "disolav" of the last word
  record_shows "Record the display in the menu bar" 2
  quit_app; launch; close_windows; park
  KNOWN="$(known)"
  ui key optshift1
  record_shows "after a restart" 2
  log "the second display is unplugged"
  CHOSEN="$P2"; kill "$SECOND"; SECOND=""; sleep 6
  "$SC" list | tee -a "$OUT/summary.txt"
  screens # the main display can change its size when it is alone
  KNOWN="$(known)"
  ui key optshift1
  if take_runs "without display 2: the recording starts"; then
    sleep 6; stop_take "without display 2" "$P1" "$Q1" 2 20
    shows "without display 2: it shows the main display" most "take:$DATA" screen1 all
  fi
  check "the choice is kept while display 2 is gone" chose "$CHOSEN"
  log "the second display is plugged in again"
  second 1280 720 1; sleep 4; park
  screens
  KNOWN="$(known)"
  ui key optshift1
  record_shows "display 2 is back" 2
}

case "$PART" in displayretina) RUN=run_display ;; *) RUN="run_$PART" ;; esac

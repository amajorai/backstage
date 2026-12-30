#!/usr/bin/env bash
# The installed app used as a user would, on a macOS test machine (called by
# installed-app-test.yml). A new installation, never a real one: it deletes the
# app's data folder. A smaller set than installed-app-windows.ps1, because here
# the screen is read as a picture. PART is one of:
#   ffmpeg   the picker in the record window refuses two files that are no
#            ffmpeg and takes a real one
#   starts   many first starts, each without any data, all make the whole
#            library database
#   image    an image from disk becomes a project, exported as PNG, and is
#            still there after a restart
#   video    a video from disk becomes a project, exported as MP4
#   capture  screenshots of the display and of an area, and a recording
#   webp     an export as WebP, which macOS cannot write: a message and no file,
#            and then JPEG and PNG (#231)
# The parts of installed-app/captures-macos.sh (shortcuts with every window
# closed, a second display): shots, takes, areas, toolbar, display,
# displayretina, displaymenu.
# What a test machine cannot do is reported as "not tested here", never as a
# pass. Pictures, the text on them and logs go to $OUT. Exit code 1 when a
# check fails.
set -uo pipefail

: "${DMG:?}" "${OUT:?}" "${PART:?}"
WORK="$(mktemp -d)"
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=.github/scripts/macos-app-ui.sh
source "$HERE/macos-app-ui.sh"
FILES="$HOME/installed-app"
SHOTS="$FILES/shots"
MADE="$FILES/made"

right() { "$WORK/py/bin/python" "$HERE/installed-app.py" "$@"; } # one check of installed-app.py
look() { shot "$1"; screen_text "$1"; }
word() { log "click $1: $(ui clickword "$1" 2>&1)"; sleep "${2:-2}"; }
wait_text() { # wait_text <seconds> <text>...: true when one of the texts shows
  local end=$((SECONDS + $1)) text
  shift
  while [ "$SECONDS" -lt "$end" ]; do
    for text in "$@"; do ui find "$text" >/dev/null 2>&1 && return 0; done
    sleep 1
  done
  return 1
}
add() { word Create; click "$1" 3; } # an entry of the Create menu of an empty gallery
go_to() { # go_to <path>: the Go to Folder field of an open or save panel
  sleep 3
  ui key cmdshiftg; sleep 2
  ui type "$1"; sleep 2
  ui key return; sleep 2
  look "panel-$(date +%H%M%S)"
}
open_file() { go_to "$1"; ui key return; sleep 2; }
save_in() { go_to "$1"; ui key return; sleep 2; } # under the name the app offers
some_ts() { local f; for f in "$DATA"/recordings/*/display-*.ts; do [ -s "$f" ] && return 0; done; return 1; }

case "$PART" in
shots | takes | areas | toolbar | display | displayretina | displaymenu)
  # shellcheck source=.github/scripts/installed-app/captures-macos.sh
  source "$HERE/installed-app/captures-macos.sh"
  ;;
*) RUN="" ;;
esac

mkdir -p "$SHOTS" "$MADE"
ui_setup
python3 -m venv "$WORK/py" && "$WORK/py/bin/pip" install --quiet --disable-pip-version-check pillow numpy
if ! right samples "$FILES"; then log "the test files could not be made"; exit 1; fi
install_dmg "$DMG"
VERSION="$(app_version)"
rm -rf "$DATA"

# Screen recording is a permission that only a person gives, in System
# Settings. A test machine without System Integrity Protection lets the test
# write it. Where that does not work, the captures are "not tested here".
if [ "$PART" = capture ] || [ -n "$RUN" ]; then
  log "$(csrutil status 2>&1 | head -1)"
  if sudo sqlite3 "/Library/Application Support/com.apple.TCC/TCC.db" \
    "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags, last_modified) VALUES ('kTCCServiceScreenCapture', '$BUNDLE_ID', 0, 2, 4, 1, 'UNUSED', 0, strftime('%s','now'))" \
    >>"$OUT/checks.log" 2>&1; then log "screen permission written"; else log "screen permission not written"; fi
  # macOS 15 asks again after a while; a date far ahead stops that question.
  "$WORK/py/bin/python" - "$HOME/Library/Group Containers/group.com.apple.replayd/ScreenCaptureApprovals.plist" \
    "$APP/Contents/MacOS/$(defaults read "$APP/Contents/Info" CFBundleExecutable)" "$BUNDLE_ID" >>"$OUT/checks.log" 2>&1 <<'PY' || log "screen question not answered ahead"
import datetime, os, plistlib, sys
path, *names = sys.argv[1:]
saved = plistlib.load(open(path, "rb")) if os.path.exists(path) else {}
later = datetime.datetime(2099, 1, 1)
for name in names:
    saved[name] = {"kScreenCaptureApprovalLastAlerted": later, "kScreenCaptureApprovalLastUsed": later}
os.makedirs(os.path.dirname(path), exist_ok=True)
plistlib.dump(saved, open(path, "wb"))
PY
fi

# The setup of the database once stopped in half of the first starts (#252),
# so one start proves little.
if [ "$PART" = starts ]; then
  made() { # made: every table is there, and the setup stored its version
    log "tables $(sqlite3 -readonly "$DATA/gallery.db" "select count(*) from sqlite_master where type='table'" 2>&1), version $(sqlite3 -readonly "$DATA/gallery.db" 'pragma user_version' 2>&1)"
    [ "$(sqlite3 -readonly "$DATA/gallery.db" 'pragma user_version')" -ge 10 ] &&
      sqlite3 -readonly "$DATA/gallery.db" 'select count(*) from thumbnails, recordings'
  }
  for n in $(seq 1 20); do
    rm -rf "$DATA"
    open "$APP"
    for _ in $(seq 1 30); do [ -e "$DATA/gallery.db" ] && break; sleep 1; done
    sleep 7
    check "first start $n makes the whole library database" made
    quit_app
  done
  log "starts: Backstage $VERSION, $FAILS failed"
  echo "macOS, starts: Backstage $VERSION, $FAILS failed" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
  [ "$FAILS" -eq 0 ]
  exit
fi

launch
look 01-first
quit_app
check "the installed app starts and makes its database" test -s "$DATA/gallery.db"
if [ "$PART" = ffmpeg ]; then right prepare "$DATA" "$SHOTS"; else right prepare "$DATA" "$SHOTS" "$FILES/ffmpeg"; fi
if [ -n "$RUN" ]; then prepare_captures; fi
launch
look 02-start

case "$PART" in
ffmpeg)
  add "New Recording"
  check "without ffmpeg the record window asks for it" wait_text 30 "Use my own ffmpeg"
  look ffmpeg-asked
  for file in notes.txt other-tool; do
    click "Use my own ffmpeg"
    open_file "$FILES/$file"
    check "$file is refused with a message" wait_text 20 "cannot be used"
    look "ffmpeg-$file"
    check "$file is not saved" right refused "$DATA"
  done
  click "Use my own ffmpeg"
  open_file "$FILES/ffmpeg"
  check "the chosen ffmpeg is saved" right wait=30 chosen "$DATA" "$FILES/ffmpeg"
  # Past the video tools comes the recorder, or the question for the screen permission.
  check "a real ffmpeg opens the recorder" wait_text 30 "Start recording" "This screen cannot be recorded"
  look ffmpeg-taken
  ;;
image)
  add "Add Image"
  open_file "$FILES/installed-photo.png"
  check "the image is in the library, with its size and colors" right wait=30 imported-photo "$DATA"
  check "the image shows in the gallery" wait_text 20 SAMPLE
  look image-imported
  log "menu of the image: $(ui rightclick SAMPLE 2>&1)"; sleep 2
  look image-menu
  word Export 4
  look image-export
  word Export
  save_in "$MADE"
  check "the exported PNG is the image" right wait=60 photo "$MADE/*.png" PNG
  look image-exported
  quit_app
  launch
  check "the image is still in the gallery after a restart" wait_text 30 SAMPLE
  look image-restarted
  ;;
video)
  add "Import Video to Edit"
  open_file "$FILES/installed-video.mp4"
  check "the video is in the library, whole and with its sound" right wait=120 imported-video "$DATA"
  sleep 10
  look video-imported
  word Export 4
  look video-export
  word Export
  save_in "$MADE"
  check "the MP4 export finishes" wait_text 900 "Export finished"
  look video-exported
  # What the Export window offers first is 1080p with 30 pictures a second.
  check "the exported MP4 plays, with the right size and length" right video "$MADE/*.mp4" 1920 1080 30 6 sound
  ;;
capture)
  # A refused permission shows in the record window or in a message.
  captured() { # captured <name> <command...>
    local name="$1"; shift
    if "$@" >>"$OUT/checks.log" 2>&1; then log "PASS $name"; return 0; fi
    look "refused-$(date +%H%M%S)"
    if wait_text 3 "cannot be recorded" "Screen Recording" "Allow Backstage" "could not be captured" "bypass"; then
      not_tested "$name" "the app has no permission to capture the screen on this machine"
    else
      log "FAIL $name"; FAILS=$((FAILS + 1))
    fi
    return 1
  }
  shot screen
  WIDTH="$(sips -g pixelWidth "$OUT/screen.png" | awk 'END { print $2 }')"
  HEIGHT="$(sips -g pixelHeight "$OUT/screen.png" | awk 'END { print $2 }')"
  log "screen $WIDTH x $HEIGHT pixels"
  ui key optshiftf
  captured "a screenshot of the display is saved and shows the display" right wait=20 shot "$SHOTS" 1 "$OUT/screen.png"
  look capture-display
  if ui find Allow >/dev/null 2>&1; then click Allow 3; fi
  COUNT="$(find "$SHOTS" -name '*.png' | wc -l | tr -d ' ')"
  sleep 12
  shot screen
  # Points on the screen are pixels only on a display that is not Retina.
  SCALE=$((WIDTH / $(ui width)))
  ui key optshifts; sleep 3
  shot capture-overlay
  ui drag 200 200 600 500
  captured "a screenshot of an area is saved, has its size and shows it" right wait=20 shot "$SHOTS" $((COUNT + 1)) "$OUT/screen.png" $((200 * SCALE)) $((200 * SCALE)) $((400 * SCALE)) $((300 * SCALE))
  look capture-area
  cp "$SHOTS"/*.png "$OUT/" 2>/dev/null || true
  ui key escape; sleep 10

  ui key optshift1
  end=$((SECONDS + 60)); while ! some_ts && [ "$SECONDS" -lt "$end" ]; do sleep 1; done
  if captured "the recording runs" some_ts; then
    sleep 10
    shot record-running
    ui key optshiftr
    check "the recording is in the library, with a video that plays" right wait=120 taken "$DATA" "$WIDTH" "$HEIGHT" 5 60
    sleep 5
    look record-opened
  fi
  not_tested "recording a camera, a microphone" "the test does not choose one, and the machine has none of its own"
  not_tested "recording the sound of the computer or one window" "Backstage does not offer that on macOS"
  not_tested "the sign-in to YouTube" "it needs a real account"
  ;;
webp)
  add "Add Image"
  open_file "$FILES/installed-photo.png"
  check "the image is in the library, with its size and colors" right wait=30 imported-photo "$DATA"
  check "the image shows in the gallery" wait_text 20 SAMPLE
  no_webp() { find "$MADE" "$HOME/Desktop" "$HOME/Documents" "$HOME/Downloads" -iname '*.webp*' | tee -a "$OUT/checks.log" | grep -q . && return 1; return 0; }
  message_gone() { # an error stays over the Export button (#266) until its cross is pressed; other messages go by themselves
    local end=$((SECONDS + 30)) at
    while [ "$SECONDS" -lt "$end" ]; do
      at="$(ui findword failed 2>/dev/null | tail -1)"
      if [ -n "$at" ] && [ "$at" != "not found" ]; then
        # The cross is at the right end of the message, a little lower than its title.
        ui clickxy $(($(echo "$at" | cut -d' ' -f1) + 285)) $(($(echo "$at" | cut -d' ' -f2) + 10)); sleep 2
      elif ui findword successful >/dev/null 2>&1; then sleep 2
      else return 0; fi
    done
    return 1
  }
  export_as() { # export_as <format>: from the menu of the image, into $MADE
    if ! ui find Resolution >/dev/null 2>&1; then ui rightclick SAMPLE >/dev/null 2>&1; sleep 2; word Export 4; fi
    word "$1"; look "webp-choice-$1"
    word Export
    save_in "$MADE"
  }
  export_as WebP
  for n in 1 2 3; do look "webp-message-$n"; done
  if grep -qi "cannot be written here" "$OUT"/webp-message-*.ocr.txt; then log "PASS the export as WebP says that it cannot be written here"; else log "FAIL the export as WebP says that it cannot be written here"; FAILS=$((FAILS + 1)); fi
  check "the message says what to choose" grep -qi "PNG or JPEG" "$OUT/webp-message-1.ocr.txt" "$OUT/webp-message-2.ocr.txt" "$OUT/webp-message-3.ocr.txt"
  sleep 5
  ls -la "$MADE" | tee -a "$OUT/summary.txt"
  for file in "$MADE"/*; do if [ -f "$file" ]; then file "$file" | tee -a "$OUT/summary.txt"; fi; done
  check "no file named .webp is on the disk" no_webp
  check "the refused export left no other file" test -z "$(ls -A "$MADE")"
  check "the message closes with its cross and frees the Export button" message_gone
  look webp-message-gone
  export_as JPEG
  check "the export as JPEG is the image" right wait=60 photo "$MADE/*.jp*g" JPEG
  look webp-jpeg; message_gone
  export_as PNG
  check "the export as PNG is the image" right wait=60 photo "$MADE/*.png" PNG
  look webp-png
  ls -la "$MADE" | tee -a "$OUT/summary.txt"
  ;;
*)
  if [ -z "$RUN" ]; then log "unknown part $PART"; exit 1; fi
  "$RUN"
  ;;
esac

quit_app
for logs in "$DATA/logs" "$HOME/Library/Logs/$BUNDLE_ID"; do
  if [ -d "$logs" ]; then cp -R "$logs" "$OUT/app-logs-$(basename "$(dirname "$logs")" | tr ' ' '-')"; fi
done
PASSED="$(grep -c '\] PASS ' "$OUT/summary.txt")"
RESULT="$PART: Backstage $VERSION, $PASSED passed, $FAILS failed, $SKIPPED not tested here"
log "$RESULT"
echo "macOS, $RESULT" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
[ "$FAILS" -eq 0 ]

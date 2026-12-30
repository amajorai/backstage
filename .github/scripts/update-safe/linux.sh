#!/usr/bin/env bash
# An AppImage on a Linux test machine, updated by feed.sh. The window is closed
# while the update installs: the close must wait, and the file must be whole
# afterwards (#240). The folder of the app is one that takes writes slowly, so
# that there is time to close the window. PART is one of:
#   close  about 14 s for the new file
#   slow   about 45 s, longer than the 30 s after which the app closes in any case
set -uo pipefail
: "${APPIMAGE_FILE:?}" "${OUT:?}" "${PART:?}" "${FEED:?}" "${FEED_FILE:?}"
RATE=10M
if [ "$PART" = slow ]; then RATE=3M; fi
WORK="$(mktemp -d)"
FAILS=0
DATA="$HOME/.local/share/com.backstage.desktop"
APP="$HOME/slow/Backstage.AppImage"
mkdir -p "$OUT" "$HOME/real" "$HOME/slow" "$DATA"
log() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$OUT/summary.txt"; }
check() { local name="$1"; shift; if "$@" >>"$OUT/checks.log" 2>&1; then log "PASS $name"; else log "FAIL $name"; FAILS=$((FAILS + 1)); fi; }
shot() { import -window root "$OUT/$1.png" 2>>"$OUT/checks.log" || true; }
# find_text <text>: "x y" of a line that starts with it, read from a picture of the screen
find_text() {
  import -window root "$WORK/screen.png"
  read_text "$1" -negate || read_text "$1"
}
# Dark words are read best from the turned picture, those on a black button from the plain one.
read_text() {
  convert "$WORK/screen.png" -colorspace Gray -resize 200% ${2:-} "$WORK/grey.png"
  tesseract "$WORK/grey.png" stdout --psm 11 tsv 2>/dev/null | python3 -c '
import csv, sys
lines = {}
for row in csv.DictReader(sys.stdin, delimiter="\t", quoting=csv.QUOTE_NONE):
    if row["level"] == "5" and row["text"].strip():
        lines.setdefault((row["block_num"], row["par_num"], row["line_num"]), []).append(row)
hits = []
for words in lines.values():
    text = " ".join(w["text"] for w in words)
    if text.lower().startswith(sys.argv[1].lower()):
        left = min(int(w["left"]) for w in words); right = max(int(w["left"]) + int(w["width"]) for w in words)
        hits.append((len(text), (left + right) // 4, int(words[0]["top"]) // 2 + int(words[0]["height"]) // 4))
if not hits: sys.exit(1)
print(*min(hits)[1:])' "$1"
}
wait_for() { local end=$((SECONDS + $1)); shift; while [ "$SECONDS" -lt "$end" ]; do "$@" >/dev/null 2>&1 && return 0; sleep 0.5; done; return 1; }
window() { wmctrl -l | grep -q " Backstage"; }
running() { pgrep -x backstage >/dev/null; }
gone() { ! running; }
size() { stat -c %s "$HOME/real/Backstage.AppImage" 2>/dev/null || echo missing; }
sum() { sha256sum "$HOME/real/Backstage.AppImage" 2>/dev/null | cut -d' ' -f1; }
start() { "$APP" >>"$OUT/app.log" 2>&1 & }

export DISPLAY=:99 WEBKIT_DISABLE_DMABUF_RENDERER=1 LIBGL_ALWAYS_SOFTWARE=1
Xvfb :99 -screen 0 1440x900x24 >/dev/null 2>&1 &
sleep 2
eval "$(dbus-launch --sh-syntax)"
openbox >/dev/null 2>&1 &
# A place for secrets, as every desktop has one. Without it the app puts a message over its window.
printf 'update-test-only' | gnome-keyring-daemon --unlock --daemonize --components=secrets >"$OUT/keyring.log" 2>&1
cp "$APPIMAGE_FILE" "$HOME/real/Backstage.AppImage"
chmod +x "$HOME/real/Backstage.AppImage"
bindfs --no-allow-other --write-rate="$RATE" "$HOME/real" "$HOME/slow"
if [ ! -x "$APP" ]; then log "the slow folder is not there"; exit 1; fi
OLD="$(sum)"; OLD_SIZE="$(size)"
NEW="$(sha256sum "$FEED/files/$FEED_FILE" | cut -d' ' -f1)"; NEW_SIZE="$(stat -c %s "$FEED/files/$FEED_FILE")"
log "app $OLD ($OLD_SIZE bytes); update $NEW ($NEW_SIZE bytes); writes $RATE a second"
echo '{"onboarding_completed": true}' >"$DATA/settings.json"
touch "$FEED/go"

start
check "the app starts" wait_for 60 window
# What follows says nothing about the app when a step before it did not work.
stop_here() { shot stopped; cp "$FEED/asked.txt" "$OUT/feed.txt"; sed 's/^/feed: /' "$OUT/feed.txt"; ps -ef >"$OUT/processes.txt"; log "stopped: $1"; exit 1; }
[ "$FAILS" -eq 0 ] || stop_here "no window"
check "the app shows \"Update ready\"" wait_for 120 find_text "Update ready"
shot 1-ready
# The pointer over the message opens it and keeps it open.
at="$(find_text "Update ready")" && xdotool mousemove ${at% *} ${at#* }
sleep 1
shot 2-open
# Its Restart button is always 291 to the right and 10 below the middle of the title.
if [ -n "$at" ]; then log "the title is at $at"; xdotool mousemove $((${at% *} + 291)) $((${at#* } + 10)) sleep 0.2 click 1; fi
installing() { [ "$(size)" != "$OLD_SIZE" ]; }
check "Restart starts the install" wait_for 30 installing
[ "$FAILS" -eq 0 ] || stop_here "no install to close the window in"
sleep 3
log "the window is closed now; on disk: $(size) of $NEW_SIZE bytes"
part="$(size)"
check "the test closes the window during the install" test "$part" != "$NEW_SIZE"
[ "$FAILS" -eq 0 ] || stop_here "no install to close the window in"
shot 3-installing
wmctrl -c Backstage
began=$SECONDS
check "the app ends by itself" wait_for 100 gone
log "the app ended $((SECONDS - began)) s after the close; on disk: $(size) of $NEW_SIZE bytes"
sleep 8
check "it stays closed" gone
ls -la "$HOME/real" | tee -a "$OUT/summary.txt"
check "the app file is the whole update (#240)" test "$(sum)" = "$NEW"
check "the app file can be started" test -x "$HOME/real/Backstage.AppImage"
start
check "the next start opens the app" wait_for 60 window
sleep 10
check "it still runs" running
shot 4-next-start
pkill -x backstage; sleep 2
cp "$FEED/asked.txt" "$OUT/feed.txt"; sed 's/^/feed: /' "$OUT/feed.txt"
log "Linux, $PART: $FAILS failed"
fusermount -u "$HOME/slow" || true
[ "$FAILS" -eq 0 ]

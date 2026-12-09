#!/usr/bin/env bash
# DMG window check on a macOS runner (build.yml and release.yml).
#
# Tauri's bundle_dmg.sh lays the DMG window out with a Finder AppleScript.
# When that script does not run (CI=true without TAURI_BUNDLER_DMG_IGNORE_CI)
# the DMG still builds, only without background and icon positions, and
# nothing goes red. This check mounts the built DMG, fails when the layout
# files are missing, and photographs the Finder window in light and dark mode.
#   dmg-window-shots.sh <file.dmg> <out dir>
set -euo pipefail

DMG="$1"
OUT="$2"
BACKGROUND=".background/dmg-background.tiff"
MARGIN=24
mkdir -p "$OUT"
FAILS=0

log() { echo "$*" | tee -a "$OUT/summary.txt"; }
need() { # need <name> <command...>
  local name="$1"
  shift
  if "$@" >>"$OUT/checks.log" 2>&1; then
    log "PASS $name"
  else
    log "FAIL $name"
    FAILS=$((FAILS + 1))
  fi
}

log "DMG $(basename "$DMG") ($(wc -c <"$DMG" | tr -d ' ') bytes)"
hdiutil attach -readonly "$DMG" >"$OUT/attach.txt"
VOL="$(sed -n 's|.*\(/Volumes/.*\)$|\1|p' "$OUT/attach.txt" | tail -1)"
if [ -z "$VOL" ] || [ ! -d "$VOL" ]; then
  log "FAIL the DMG did not mount"
  exit 1
fi
DISK="$(basename "$VOL")"
trap 'hdiutil detach "$VOL" -force >/dev/null 2>&1 || true' EXIT
log "mounted at $VOL"
ls -la "$VOL" "$VOL/.background" >"$OUT/volume-files.txt" 2>&1 || true

# What AppKit (and so Finder) reads from the background: one line per
# picture, as pixels and as points. Retina needs 660x400 pt twice, once with
# 660x400 pixels and once with 1320x800.
JXA="$(mktemp -d)"
cat >"$JXA/pictures.js" <<'EOF_JXA'
ObjC.import("AppKit");
function run(argv) {
  const image = $.NSImage.alloc.initWithContentsOfFile(argv[0]);
  const reps = image.representations;
  const lines = [];
  for (let i = 0; i < reps.count; i++) {
    const rep = reps.objectAtIndex(i);
    lines.push(`${rep.pixelsWide}x${rep.pixelsHigh}px=${rep.size.width}x${rep.size.height}pt`);
  }
  return lines.join("\n");
}
EOF_JXA
osascript -l JavaScript "$JXA/pictures.js" "$VOL/$BACKGROUND" >"$OUT/background-pictures.txt" 2>&1 || true

# The icon Finder shows for the mounted volume, as a picture (4 = PNG).
cat >"$JXA/volume-icon.js" <<'EOF_JXA'
ObjC.import("AppKit");
function run(argv) {
  const icon = $.NSWorkspace.sharedWorkspace.iconForFile(argv[0]);
  icon.setSize($.NSMakeSize(256, 256));
  const rep = $.NSBitmapImageRep.imageRepWithData(icon.TIFFRepresentation);
  const png = rep.representationUsingTypeProperties(4, $.NSDictionary.dictionary);
  return png.writeToFileAtomically(argv[1], true);
}
EOF_JXA
osascript -l JavaScript "$JXA/volume-icon.js" "$VOL" "$OUT/volume-icon.png" >>"$OUT/checks.log" 2>&1 || true

need "app bundle on the volume" test -d "$VOL/Backstage.app"
need "Applications link" test -L "$VOL/Applications"
need "background picture" test -s "$VOL/$BACKGROUND"
need "background has the 1x picture" grep -q "^660x400px=660x400pt$" "$OUT/background-pictures.txt"
need "background has the 2x picture" grep -q "^1320x800px=660x400pt$" "$OUT/background-pictures.txt"
need "window layout (.DS_Store)" test -s "$VOL/.DS_Store"
need "volume icon file" test -s "$VOL/.VolumeIcon.icns"
need "volume carries the custom icon flag" bash -c 'GetFileInfo -a "$0" | grep -q C' "$VOL"

dark_mode() { # dark_mode <true|false>
  osascript -e "tell application \"System Events\" to tell appearance preferences to set dark mode to $1" \
    || log "could not set dark mode to $1"
  sleep 4
}

window_bounds() {
  osascript -e "tell application \"Finder\" to get bounds of container window of disk \"$DISK\""
}

open_window() {
  osascript -e "tell application \"Finder\"" -e "activate" -e "open disk \"$DISK\"" -e "end tell" >/dev/null
  sleep 4
}

close_window() {
  osascript -e "tell application \"Finder\" to close container window of disk \"$DISK\"" >/dev/null 2>&1 || true
  sleep 1
}

window_shot() { # window_shot <name>: the window with a margin, and the whole screen
  local bounds x y x2 y2
  bounds="$(window_bounds)"
  IFS=', ' read -r x y x2 y2 <<<"$bounds"
  log "$1 window bounds $bounds"
  screencapture -x -R "$((x - MARGIN)),$((y - MARGIN)),$((x2 - x + 2 * MARGIN)),$((y2 - y + 2 * MARGIN))" \
    "$OUT/dmg-window-$1.png"
  screencapture -x "$OUT/screen-$1.png"
}

shots() {
  local bounds x y x2 y2
  dark_mode false
  open_window
  window_shot light

  # Finder's window bounds include the title bar, so the picture area is
  # shorter than the window. A second light shot with the window 28 pt
  # taller (this session only, the volume is read only) shows the art uncut.
  bounds="$(window_bounds)"
  IFS=', ' read -r x y x2 y2 <<<"$bounds"
  osascript -e "tell application \"Finder\" to set bounds of container window of disk \"$DISK\" to {$x, $y, $x2, $((y2 + 28))}"
  sleep 2
  window_shot light-28pt-taller
  osascript -e "tell application \"Finder\" to set bounds of container window of disk \"$DISK\" to {$x, $y, $x2, $y2}"
  close_window

  dark_mode true
  open_window
  window_shot dark
  close_window
  dark_mode false
}

if shots; then
  log "screenshots taken"
else
  log "screenshots failed (the file checks above still count)"
fi

if [ "$FAILS" -gt 0 ]; then
  log "$FAILS check(s) failed"
  exit 1
fi
log "DMG window check passed"

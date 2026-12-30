#!/usr/bin/env bash
# How many Backstage icons the Dock shows after a restart (#219). Sourced by
# update-proof-macos.sh after macos-app-ui.sh, whose helpers it uses.
MAC_RESTART="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/apps/desktop/src-tauri/src/update_install/mac_restart.sh"
EXE="$APP/Contents/MacOS/backstage"

dock_tiles() { # one line per Backstage icon: "running" or "not running"
  osascript <<'OSA' 2>>"$OUT/checks.log" | sed '/^$/d'
set out to ""
tell application "System Events" to tell process "Dock"
  repeat with e in (every UI element of list 1 whose name is "Backstage")
    if value of attribute "AXIsApplicationRunning" of e then
      set out to out & "running" & linefeed
    else
      set out to out & "not running" & linefeed
    end if
  end repeat
end tell
return out
OSA
}
dock_count() { { dock_tiles || true; } | grep -c running || true; }
dock_line() { { dock_tiles || true; } | paste -sd, -; }

# Whether the installed build restarts through mac_restart.sh: its text is in
# the program. The build before an update does the restart, not the one after.
has_mac_restart() { grep -aq "backstage-mac-restart" "$EXE"; }

app_pid() { pgrep -nx backstage || true; }

DOCK_KEPT=() # the icon a user keeps in the Dock, empty for a recent app
DOCK_CLEAN=0

# A new Dock with one icon. It remembers recent apps, old icons of Backstage
# too, and shows only a few of them: with those left in, a further icon does
# not show. SIGKILL, because a Dock that ends by itself writes its list back.
dock_reset() {
  DOCK_CLEAN=0
  defaults write com.apple.dock persistent-apps -array ${DOCK_KEPT[@]+"${DOCK_KEPT[@]}"}
  defaults write com.apple.dock recent-apps -array
  killall -KILL Dock || true
  for _ in $(seq 1 15); do
    sleep 1
    if [ "$(dock_line)" = running ]; then DOCK_CLEAN=1; sleep 2; return 0; fi
  done
  log "the Dock does not start with one icon: $(dock_line)"
}

swap_bundle() { # another folder under the same path, as an update leaves it
  local staged=/Applications/.backstage-dock-check
  rm -rf "$staged" "$staged.old"
  if ditto "$APP" "$staged" && mv "$APP" "$staged.old" && mv "$staged" "$APP"; then
    rm -rf "$staged.old"
  else
    [ -d "$APP" ] || mv "$staged.old" "$APP"
    log "the bundle could not be replaced; restarting the same one"
  fi
}

# One restart of the running app. "tauri": what the released apps do, the new
# process first and then the end of the old one. "app": mac_restart.sh. "same":
# mac_restart.sh without a new bundle, as after a restored backup.
dock_restart() { # dock_restart <tauri|app|same> <name of the case>
  local how="$1" name="$2" old new=""
  old="$(app_pid)"
  dock_reset
  if [ "$how" != same ]; then swap_bundle; fi
  if [ "$how" = tauri ]; then
    open -n -g "$APP" --args
    kill "$old" || true
  else
    sh "$MAC_RESTART" "$old" "$EXE" "$APP" &
    kill "$old" || true
  fi
  for _ in $(seq 1 30); do
    new="$(app_pid)"
    if [ -n "$new" ] && [ "$new" != "$old" ] && [ "$(windows)" -gt 0 ] 2>/dev/null; then break; fi
    sleep 1
  done
  sleep 3
  shot "04-dock-$name"
  DOCK_LAST="$(dock_count)"
  log "dock $name: process ${old:-none} -> ${new:-none}, $DOCK_LAST icon(s): $(dock_line)"
  if [ "$DOCK_CLEAN" = 0 ] || [ -z "$new" ] || [ "$new" = "$old" ]; then DOCK_LAST=0; fi
}

dock_check() {
  local place i good same tauri_two
  for place in recent kept; do
    if [ "$place" = kept ]; then
      DOCK_KEPT=("<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>$APP</string><key>_CFURLStringType</key><integer>0</integer></dict></dict></dict>")
    fi
    tauri_two=0 good=0 same=0
    for i in 1 2; do
      dock_restart tauri "$place-tauri-$i"
      if [ "$DOCK_LAST" -gt 1 ]; then tauri_two=$((tauri_two + 1)); fi
    done
    for i in 1 2 3 4 5; do
      dock_restart app "$place-app-$i"
      if [ "$DOCK_LAST" = 1 ]; then good=$((good + 1)); fi
    done
    for i in 1 2; do
      dock_restart same "$place-same-$i"
      if [ "$DOCK_LAST" = 1 ]; then same=$((same + 1)); fi
    done
    log "dock $place: Tauri's restart left a second icon in $tauri_two of 2"
    check "dock $place: mac_restart.sh came back with one icon in 5 of 5 (was $good)" test "$good" = 5
    check "dock $place: and with the same bundle in 2 of 2 (was $same)" test "$same" = 2
  done
  # The Dock's own words for it, where the system keeps them.
  log show --last 15m --info --debug --predicate 'process == "Dock"' 2>/dev/null \
    | grep -iE "already acting as process|new tile for process" >"$OUT/dock.log" || true
}

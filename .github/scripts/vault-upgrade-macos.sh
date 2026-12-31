#!/usr/bin/env bash
# Credential vault upgrade test on macOS (called by vault-upgrade-test.yml).
#
# 1. Install the old release, save two API keys through its own onboarding
#    screens (clicked and typed as a user would, see screen-ui.swift).
# 2. Install the new build over it, open it, and check that both keys still
#    read back in its Settings, that the vault key is in the login keychain and
#    no longer in the .mk file of older releases, and that the encrypted files
#    were not rewritten.
# 3. Quit and reopen the new build and check again (the key now comes from the
#    keychain only).
# Screenshots, on-screen text and file listings go to $OUT.
set -euo pipefail

: "${REPO:?}" "${OLD_TAG:?}" "${OUT:?}"
WORK="$(mktemp -d)"
# shellcheck source=.github/scripts/macos-app-ui.sh
source "$(dirname "$0")/macos-app-ui.sh"
VAULT="$DATA/secure_storage"
# Test values only, never real keys.
GEMINI_KEY="AIzaSyTEST-backstage-vault-upgrade-gemini-0001"
YOUTUBE_KEY="AIzaSyTEST-backstage-vault-upgrade-youtube-0002"

ui_setup
on_screen() { # on_screen <text>...: true when one of the texts shows
  local text
  for text in "$@"; do ui find "$text" >/dev/null 2>&1 && return 0; done
  return 1
}

next_until() { # next_until <text>...: press Next until one of the texts shows
  local i
  for i in $(seq 1 16); do
    ui text >"$OUT/step-${1// /_}-$i.ocr.txt" 2>&1 || true
    on_screen "$@" && return 0
    ui click "Next" >/dev/null 2>&1 || true
    sleep 2
  done
  on_screen "$@"
}

key_in_keychain() { # any item the releases have used for the vault key
  security find-generic-password -s Backstage -a "$ACCOUNT" ||
    security find-generic-password -s Backstage -a "encryption-key-$HASH"
}
old_keeps_key() { test -s "$VAULT/.mk" || key_in_keychain; }

vault_listing() { # vault_listing <name>
  { ls -la "$VAULT" || true; echo; (cd "$VAULT" && shasum -a 256 ./*.enc) || true; } >"$OUT/$1.vault.txt" 2>&1
}

enc_sums() { (cd "$VAULT" && shasum -a 256 ./*_api_key.enc); }

HASH="$(printf '%s' "$VAULT" | shasum -a 256 | cut -d' ' -f1)"
# From 2.0.21 the key is in the item of Backstage Keychain (#150); 2.0.20 and
# older kept it in an item of the app's own, encryption-key-<hash>.
ACCOUNT="vault-key-$HASH"
security delete-generic-password -s Backstage -a "$ACCOUNT" >/dev/null 2>&1 || true
security delete-generic-password -s Backstage -a "encryption-key-$HASH" >/dev/null 2>&1 || true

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

# 1.5.3 titles the step "Supercharge with AI", from 2.0.0 it is "Add an AI
# provider" and "Google Gemini key saved" (OCR may read AI as Al); its
# key field has autoFocus and
# a grey placeholder that OCR may not read, so the click is only a backup.
check "old onboarding reaches the Gemini key step" next_until "Supercharge with" "Add an"
click "Gemini API key" 1                       # focus the key field
ui type "$GEMINI_KEY"
ui key return
sleep 3
shot 02-old-gemini-saved
screen_text 02-old-gemini-saved
check "old UI shows: Gemini API key saved" on_screen "Gemini API key saved" "Gemini key saved"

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
check "old release keeps its vault key in .mk or in the keychain" old_keeps_key
enc_sums >"$WORK/before.sums" || true

# Up to 2.0.24 the setup of the library could store its version without some of
# its tables, and the app then never made them. That happens on some starts
# only, so one table is taken away here.
sqlite3 "$DATA/gallery.db" "DROP TABLE IF EXISTS folders; PRAGMA user_version = 9;" && log "the old library is without its table of folders"

# ---------- 2. New build over it ----------
if [ -n "${NEW_TAG:-}" ]; then
  log "new build from release $NEW_TAG"
  gh release download "$NEW_TAG" -R "$REPO" -p "Backstage_${NEW_TAG#v}_aarch64.dmg" -D "$WORK/new"
else
  if [ -z "${BUILD_RUN_ID:-}" ]; then
    BUILD_RUN_ID="$(gh run list -R "$REPO" --workflow build.yml --branch master --event push --status success -L 1 --json databaseId -q '.[0].databaseId')"
  fi
  log "new build from Build run $BUILD_RUN_ID"
  gh run download "$BUILD_RUN_ID" -R "$REPO" -p 'backstage-*-macos-arm64' -D "$WORK/new"
fi
NEW_DMG="$(find "$WORK/new" -name '*.dmg' | head -1)"
install_dmg "$NEW_DMG"

# gemini_connected <ocr file>: true when "Google Gemini" and "Connected" are read
# on one row (OCR lines are "x y text"; the badge can come as its own line).
gemini_connected() {
  awk '{ y = $2; $1 = $2 = ""; sub(/^ +/, "") }
       /Google Gemini.*Connected/ { hit = 1 }
       /^Google Gemini/ { g[++ng] = y }
       /^Connected/ { c[++nc] = y }
       END { for (i = 1; i <= ng; i++) for (j = 1; j <= nc; j++) if (g[i] - c[j] < 14 && c[j] - g[i] < 14) hit = 1
             exit !hit }' "$1"
}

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
  # A click can get lost while the machine is busy: the page General, where
  # Settings opens, is then still there.
  for step in 1 2 3; do
    if ui find "AI" >/dev/null 2>&1; then click "AI" 3; else click "Al" 3; fi
    ui find "Seasonal Effects" >/dev/null 2>&1 || break
  done
  # The API keys list sits below the AI features: scroll down to the Google
  # Gemini row, whose badge reads "Connected" when its key is in the vault.
  ai_text="$OUT/1${round}-new-settings-ai-$round.ocr.txt"
  for step in $(seq 1 24); do
    screen_text "1${round}-new-settings-ai-$round"
    gemini_connected "$ai_text" && break
    ui scroll 600 450 1; sleep 1
  done
  shot "1${round}-new-settings-ai-$round"
  click "Discovery" 3
  shot "1${round}-new-settings-discovery-$round"
  screen_text "1${round}-new-settings-discovery-$round"
  quit_app
  vault_listing "1${round}-new-$round"
  check "round $round: Gemini key reads back (Settings AI shows Google Gemini as Connected)" \
    gemini_connected "$ai_text"
  check "round $round: YouTube key reads back (Settings Discovery shows Remove, not the key field)" \
    grep -q "Remove" "$OUT/1${round}-new-settings-discovery-$round.ocr.txt"
  sqlite3 "$DATA/gallery.db" "SELECT name FROM sqlite_master WHERE type = 'table'" >"$OUT/1${round}-new-tables-$round.txt" 2>&1 || true
  check "round $round: the library has all its tables again" test "$(grep -cxE 'thumbnails|trash|folders|archive_folders|project_revisions|recordings' "$OUT/1${round}-new-tables-$round.txt")" = 6
  if grep -qi "could not be read" "$OUT/1${round}"-new-*.ocr.txt; then log "FAIL round $round: no message about the library"; FAILS=$((FAILS + 1)); else log "PASS round $round: no message about the library"; fi
  check "round $round: no .mk file, the vault key is not on disk" test ! -e "$VAULT/.mk"
  check "round $round: vault key in the login keychain (service Backstage, $ACCOUNT)" \
    security find-generic-password -s Backstage -a "$ACCOUNT"
  # Only the two keys saved above: the app writes other entries of its own
  # (mcp_bridge_token.enc appeared on a Windows upgrade).
  check "round $round: encrypted files unchanged (sha256)" bash -c 'cd "$1" && shasum -a 256 -c "$2"' _ "$VAULT" "$WORK/before.sums"
done

cp -R "$HOME/Library/Logs/$BUNDLE_ID" "$OUT/app-logs" 2>/dev/null || true
log "failures: $FAILS"
[ "$FAILS" -eq 0 ]

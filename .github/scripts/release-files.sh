#!/usr/bin/env bash
# Checks that a release is whole: every system of targets.json has its
# installers with their checksums, and latest.json offers each system the
# update of this release, with the signature that is on the page. The build
# jobs change latest.json side by side, so one can lose what another wrote.
# Usage: release-files.sh <owner/repo> <tag> [folder]
#   folder   assets.json (the files of the release, from the API), latest.json
#            and the .sig files. Without it they are downloaded.
# Prints what is missing and fails, or says that all is there.
set -euo pipefail

repo="$1" tag="$2" folder="${3:-}"
targets="$(dirname "$0")/../actions/desktop-targets/targets.json"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [ -z "$folder" ]; then
  folder="$work/files"
  mkdir "$folder"
  id=$(gh api "repos/$repo/releases/tags/$tag" --jq .id)
  gh api "repos/$repo/releases/$id/assets?per_page=100" > "$folder/assets.json"
  # Fails when the page has neither, which the check below says better.
  gh release download "$tag" -R "$repo" -D "$folder" -p latest.json -p '*.sig' || true
fi

echo '{}' > "$work/sigs.json"
for file in "$folder"/*.sig; do
  [ -f "$file" ] || continue
  jq --arg name "$(basename "$file")" --rawfile text "$file" \
    '.[$name] = $text' "$work/sigs.json" > "$work/next.json"
  mv "$work/next.json" "$work/sigs.json"
done
if [ -s "$folder/latest.json" ]; then
  cp "$folder/latest.json" "$work/latest.json"
else
  echo null > "$work/latest.json"
fi

missing=$(jq -rn --arg repo "$repo" --arg tag "$tag" \
  --slurpfile targets "$targets" --slurpfile assets "$folder/assets.json" \
  --slurpfile latest "$work/latest.json" --slurpfile sigs "$work/sigs.json" '
  ($tag | ltrimstr("v")) as $version
  # A pre-release has no .msi (release.yml, "Select bundles").
  | ($tag | split("+")[0] | contains("-")) as $beta
  | ($assets[0] | map(select(.state == "uploaded" and .size > 0) | .name)) as $have
  | $latest[0] as $offer
  | def wanted: select(($beta and endswith(".msi")) | not) | gsub("\\{version\\}"; $version);
    def text: . // "" | gsub("\\s+$"; "");
  [
    (if $offer == null then "latest.json is missing"
     elif $offer.version != $version then "latest.json is for version \($offer.version), not \($version)"
     else empty end),
    ($targets[0][] | .name as $system | (
      ((.installers[] | wanted | ., "\(.).sha256"), (.updates[] | wanted | ., "\(.).sig")
        | select(. as $file | $have | index($file) | not)
        | "\($system): \(.) is missing"),
      (if $offer == null then empty else
        .updates | to_entries[] | .key as $key | .value | wanted | . as $file
        | $offer.platforms[$key]
        | if . == null then "\($system): latest.json has no \($key)"
          elif .url != "https://github.com/\($repo)/releases/download/\($tag)/\($file)" then "\($system): \($key) in latest.json is not \($file) of this release"
          elif (.signature | text) == "" or (.signature | text) != ($sigs[0]["\($file).sig"] | text) then "\($system): the signature of \($key) in latest.json is not the one of \($file)"
          else empty end
      end)
    ))
  ] | unique[]')

if [ -n "$missing" ]; then
  echo "Not whole yet: $tag"
  printf '%s\n' "$missing"
  exit 1
fi
echo "Whole: $tag has the files and the update of $(jq -r 'map(.name) | join(", ")' "$targets")"

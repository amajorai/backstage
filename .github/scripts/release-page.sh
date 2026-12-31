#!/usr/bin/env bash
# Makes the page of a release before anything is built, as a pre-release, so
# the site and the in-app update do not offer it yet (release.yml).
# Usage: release-page.sh <owner/repo> <tag> <title> <file with the notes>
#
# A page that is there already is used, with its title and its notes: a person
# made it (docs/RELEASE.md, "A tag behind master"), or this is a second run.
# Prints the id of the page. Needs GH_TOKEN, GITHUB_REF_TYPE and GITHUB_SHA.
set -euo pipefail

repo="$1" tag="$2" title="$3" notes="$4"
answer=$(mktemp)
trap 'rm -f "$answer"' EXIT

if gh api "repos/$repo/releases/tags/$tag" \
  --jq '[.id, .prerelease, (.body // "" | length), ([.assets[].name] | index("latest.json") != null)] | @tsv' \
  > "$answer" 2>&1; then
  IFS=$'\t' read -r id pre length offered < "$answer"
  echo "The page of $tag is there already" >&2
  if [ "$length" = 0 ]; then
    gh api -X PATCH "repos/$repo/releases/$id" -F "body=@$notes" --silent
    echo "It had no notes, so it got the generated ones" >&2
  fi
  # Nothing to update to yet, so it must not be the current release either.
  if [ "$pre" = false ] && [ "$offered" = false ]; then
    gh api -X PATCH "repos/$repo/releases/$id" -F prerelease=true --silent
    echo "It has no files yet, so it is a pre-release now" >&2
  fi
  echo "$id"
  exit 0
fi
grep -q 'HTTP 404' "$answer" || { cat "$answer" >&2; exit 1; }

fields=(-f "tag_name=$tag" -f "name=$title" -F "body=@$notes" -F prerelease=true)
if [ "${GITHUB_REF_TYPE:-}" = tag ]; then
  # Without the tag GitHub would make one, on the newest commit of master.
  gh api "repos/$repo/git/ref/tags/$tag" --silent
  # No target_commitish: the tag says which commit it is. GitHub looks at the
  # commit named there, and the token of a workflow may not make a release for
  # one whose workflow files differ from master's (#345).
else
  # A release/v* branch has no tag yet: GitHub makes it on this commit.
  fields+=(-f "target_commitish=$GITHUB_SHA")
fi

if gh api -X POST "repos/$repo/releases" "${fields[@]}" --jq .id > "$answer" 2>&1; then
  echo "Made the page of $tag, as a pre-release" >&2
  cat "$answer"
  exit 0
fi
cat "$answer" >&2
echo "::error title=No page for $tag::GitHub did not let this workflow make the release page, so nothing was built. Make the page by hand and start the failed jobs again: docs/RELEASE.md, 'A tag behind master'." >&2
exit 1

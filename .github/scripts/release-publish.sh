#!/usr/bin/env bash
# Makes a whole release the current one: the site and the in-app update offer
# it from then on (release.yml, after release-files.sh).
# Usage: release-publish.sh <owner/repo> <tag> <id of the page>
# A tag older than the current release is published next to it, not over it.
# The tag named in HOLD stays a pre-release, to be tested first.
# Needs GH_TOKEN.
set -euo pipefail

repo="$1" tag="$2" id="$3"

case "${tag%%+*}" in
  *-*)
    echo "$tag is a pre-release and stays one"
    exit 0
    ;;
esac

if [ -n "${HOLD:-}" ] && [ "$HOLD" = "$tag" ]; then
  echo "$tag is whole, and stays a pre-release while RELEASE_HOLD names it (docs/RELEASE.md)"
  exit 0
fi

current=$(gh api "repos/$repo/releases/latest" --jq .tag_name)
latest=true
if [ "$(printf '%s\n%s\n' "$current" "$tag" | sort -V | tail -n 1)" != "$tag" ]; then
  latest=false
fi

if ! gh api -X PATCH "repos/$repo/releases/$id" \
  -F prerelease=false -f "make_latest=$latest" --silent; then
  echo "::error title=$tag is not the current release::All files are there, but GitHub did not let this workflow change the page. By hand: gh release edit $tag -R $repo --prerelease=false --latest=$latest" >&2
  exit 1
fi
if [ "$latest" = true ]; then
  echo "$tag is the current release (before: $current)"
else
  echo "$tag is published. The current release stays $current, which is newer"
fi

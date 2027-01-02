#!/usr/bin/env bash
# Lint only the files a push or pull request changed, with the repo's
# Ultracite rules (Biome with the repo's biome.json). Untouched files with older findings do not block.
# BASE_SHA is the pull request base or the commit before the push.
set -euo pipefail

base="${BASE_SHA:-}"
# A new branch push reports an all-zero "before" commit; fall back to the
# parent commit then.
if [ -z "$base" ] || [ "$base" = "0000000000000000000000000000000000000000" ] \
  || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  base="$(git rev-parse HEAD~1 2>/dev/null || true)"
fi
if [ -z "$base" ]; then
  echo "No base commit to compare with; nothing to lint."
  exit 0
fi

files=()
while IFS= read -r -d '' file; do
  if [ -f "$file" ]; then
    files+=("$file")
  fi
done < <(git diff -z --name-only --diff-filter=ACMR "$base"...HEAD -- \
  '*.js' '*.jsx' '*.ts' '*.tsx' '*.json' '*.jsonc' '*.css')

if [ "${#files[@]}" -eq 0 ]; then
  echo "No changed files to lint."
  exit 0
fi

echo "Linting ${#files[@]} changed file(s)."
# Biome directly, with the repo's biome.json (which extends the Ultracite
# presets). `ultracite check` 7.0.8 returned exit code 0 even when Biome
# reported errors, so it could never fail the job.
bun x biome check --max-diagnostics=200 --no-errors-on-unmatched "${files[@]}"

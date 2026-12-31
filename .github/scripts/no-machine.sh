#!/usr/bin/env bash
# Starts the jobs of a run again that never got a machine (no-machine.yml).
# Usage: no-machine.sh <owner/repo> <id of a run of build.yml or release.yml>
# Does nothing when another job has a fault of its own, or when the run is no
# longer the one that counts. Needs GH_TOKEN with actions: write.
set -euo pipefail

repo="$1" run="$2"
api="repos/$repo/actions"

IFS=$'\t' read -r path ref sha < <(gh api "$api/runs/$run" --jq '[.path, .head_branch, .head_sha] | @tsv')
case "$path" in
  .github/workflows/build.yml*)
    # A build from an older commit can cancel the newer one.
    newest=$(gh api "$api/workflows/build.yml/runs?branch=master&event=push&per_page=1" --jq '.workflow_runs[0].id')
    [ "$newest" = "$run" ] || { echo "Run $newest is newer and builds the same"; exit 0; }
    ;;
  .github/workflows/release.yml*)
    # A tag that was moved has a run of its own.
    now=$(gh api "repos/$repo/commits?sha=$ref&per_page=1" --jq '.[0].sha')
    [ "$now" = "$sha" ] || { echo "$ref is on another commit now, so this run stays as it is"; exit 0; }
    ;;
  *)
    echo "Run $run is neither a build nor a release"
    exit 1
    ;;
esac

jobs=$(gh api "$api/runs/$run/jobs?per_page=100" \
  --jq '.jobs[] | select(.conclusion != "success" and .conclusion != "skipped") | .id')
[ -n "$jobs" ] || { echo "Every job of run $run passed"; exit 0; }
for job in $jobs; do
  why=$(gh api "repos/$repo/check-runs/$job/annotations" --jq '.[].message')
  grep -q 'was not acquired by Runner' <<< "$why" || { echo "Job $job has another fault, so the run stays red"; exit 0; }
done
gh run rerun "$run" -R "$repo" --failed
echo "Started again, without a machine before: $(wc -w <<< "$jobs" | tr -d ' ') job(s) of run $run" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"

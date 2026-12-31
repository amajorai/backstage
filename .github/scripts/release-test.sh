#!/usr/bin/env bash
# Tests the scripts that make, check and publish a release, and the one that
# tries jobs without a machine again. Nothing here talks to GitHub: `gh` is a
# stand-in that answers from files and writes down what it was asked.
# Usage: release-test.sh   (needs jq; checks.yml runs it)
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export FAKE="$work/answers" GITHUB_SHA=abc123 GITHUB_REF_TYPE=tag
unset GITHUB_STEP_SUMMARY
failed=0

mkdir -p "$work/bin"
cat > "$work/bin/gh" <<'GH'
#!/usr/bin/env bash
echo "$*" >> "$FAKE/log"
[ "$1" = api ] || exit 0
shift
method=GET path="" filter=.
while [ $# -gt 0 ]; do
  case "$1" in
    -X) method=$2; shift 2 ;;
    --jq) filter=$2; shift 2 ;;
    -f | -F) shift 2 ;;
    --silent) filter=empty; shift ;;
    *) path=$1; shift ;;
  esac
done
file="$FAKE/$method $(tr '/?&=' '____' <<< "$path")"
if [ ! -f "$file" ]; then
  echo '{"message":"Not Found"}'
  echo 'gh: Not Found (HTTP 404)' >&2
  exit 1
fi
if grep -q '^refused' "$file"; then
  echo '{"message":"Resource not accessible by integration"}'
  echo 'gh: Resource not accessible by integration (HTTP 403)' >&2
  exit 1
fi
jq -r "$filter" "$file"
GH
chmod +x "$work/bin/gh"
PATH="$work/bin:$PATH"

fresh() { rm -rf "$FAKE"; mkdir -p "$FAKE"; : > "$FAKE/log"; }
# answer <method> <path> <body>
answer() { printf '%s\n' "$3" > "$FAKE/$1 $(tr '/?&=' '____' <<< "$2")"; }
# expect <what it shows> <exit code> <text in the output> <command...>
expect() {
  local what=$1 code=$2 text=$3 got=0
  shift 3
  "$@" > "$work/out" 2>&1 || got=$?
  if [ "$got" = "$code" ] && grep -qF -- "$text" "$work/out"; then
    echo "ok    $what"
  else
    echo "FAIL  $what: exit $got instead of $code, or no \"$text\" in:"
    sed 's/^/      /' "$work/out"
    failed=1
  fi
}
# asked <what it shows> <text>, never <what it shows> <text>: the calls to gh
asked() { grep -qF -- "$2" "$FAKE/log" && echo "ok    $1" || { echo "FAIL  $1: gh was not asked \"$2\""; cat "$FAKE/log"; failed=1; }; }
never() { grep -qF -- "$2" "$FAKE/log" && { echo "FAIL  $1: gh was asked \"$2\""; cat "$FAKE/log"; failed=1; } || echo "ok    $1"; }

echo "## release-page.sh"
echo "Notes" > "$work/notes.md"
page() { bash "$here/release-page.sh" o/r v2.1.0 "v2.1.0 - Title" "$work/notes.md"; }
fresh
answer GET repos/o/r/git/ref/tags/v2.1.0 '{}'
answer POST repos/o/r/releases '{"id":7}'
expect "a tag gets a page" 0 7 page
asked "it is a pre-release" "prerelease=true"
never "it names no commit" target_commitish
fresh
answer POST repos/o/r/releases '{"id":7}'
expect "a tag that is gone gets no page" 1 "HTTP 404" page
never "nothing was made" "-X POST"
GITHUB_REF_TYPE=branch expect "a release branch gets a page" 0 7 page
asked "it names its commit" "target_commitish=abc123"
fresh
answer GET repos/o/r/git/ref/tags/v2.1.0 '{}'
answer POST repos/o/r/releases refused
expect "a refusal says what to do" 1 "A tag behind master" page
fresh
answer GET repos/o/r/releases/tags/v2.1.0 '{"id":8,"prerelease":true,"body":"","assets":[]}'
answer PATCH repos/o/r/releases/8 '{}'
expect "a page made by hand is used" 0 8 page
asked "it gets the notes" "body=@"
never "no second page" "-X POST"
fresh
answer GET repos/o/r/releases/tags/v2.1.0 '{"id":8,"prerelease":false,"body":"By hand","assets":[]}'
answer PATCH repos/o/r/releases/8 '{}'
expect "an empty page that is current is used" 0 8 page
asked "it becomes a pre-release" "prerelease=true"
never "its notes stay" "body=@"
fresh
answer GET repos/o/r/releases/tags/v2.1.0 '{"id":8,"prerelease":false,"body":"By hand","assets":[{"name":"latest.json"}]}'
expect "a finished release is used" 0 8 page
never "it stays as it is" PATCH
fresh
answer GET repos/o/r/releases/tags/v2.1.0 refused
expect "any other answer stops" 1 "HTTP 403" page
never "nothing was made" "-X POST"

echo "## release-files.sh"
targets="$here/../actions/desktop-targets/targets.json"
# whole <version>: the folder of a release with everything
whole() {
  rm -rf "$work/files"
  mkdir "$work/files"
  jq --arg v "$1" '[.[] | (.installers[] | ., "\(.).sha256"), (.updates[] | ., "\(.).sig")]
    | unique | map({name: gsub("\\{version\\}"; $v), state: "uploaded", size: 1})' "$targets" > "$work/files/assets.json"
  jq --arg v "$1" '{version: $v, platforms: (map(.updates | to_entries[] | .value |= gsub("\\{version\\}"; $v)
    | .value |= {signature: "of \(.)", url: "https://github.com/o/r/releases/download/v\($v)/\(.)"}) | from_entries)}' \
    "$targets" > "$work/files/latest.json"
  jq -r '.platforms[].url | split("/") | last' "$work/files/latest.json" | sort -u | while read -r file; do
    printf 'of %s\n' "$file" > "$work/files/$file.sig"
  done
}
# change <file> <jq filter>
change() { jq "$2" "$work/files/$1" > "$work/next" && mv "$work/next" "$work/files/$1"; }
files() { bash "$here/release-files.sh" o/r "$1" "$work/files"; }
whole 2.1.0
expect "a whole release passes" 0 "Whole: v2.1.0" files v2.1.0
expect "files of another version do not" 1 "latest.json is for version 2.1.0, not 2.2.0" files v2.2.0
change assets.json 'map(select(.name | test("aarch64") | not))'
change latest.json 'del(.platforms["darwin-aarch64"], .platforms["darwin-aarch64-app"])'
expect "no Apple Silicon Mac is seen" 1 "macOS (Apple Silicon): Backstage_2.1.0_aarch64.dmg is missing" files v2.1.0
expect "so is its missing update" 1 "macOS (Apple Silicon): latest.json has no darwin-aarch64" files v2.1.0
whole 2.1.0
change latest.json 'del(.platforms["linux-x86_64-rpm"])'
expect "a system lost from latest.json is seen" 1 "Linux: latest.json has no linux-x86_64-rpm" files v2.1.0
whole 2.1.0
change latest.json '.platforms["windows-x86_64"].signature = "old"'
expect "an old signature is seen" 1 "Windows: the signature of windows-x86_64" files v2.1.0
whole 2.1.0
change latest.json '.platforms["windows-x86_64"].url |= sub("v2.1.0"; "v2.0.0")'
expect "an update of another release is seen" 1 "Windows: windows-x86_64 in latest.json is not" files v2.1.0
whole 2.1.0
change assets.json 'map(if .name | endswith(".deb") then .state = "starter" else . end)'
expect "a half uploaded file is seen" 1 "Linux: Backstage_2.1.0_amd64.deb is missing" files v2.1.0
whole 2.1.0
rm "$work/files/latest.json"
expect "no latest.json is seen" 1 "latest.json is missing" files v2.1.0
whole 2.1.0-rc.1
change assets.json 'map(select(.name | test("[.]msi") | not))'
change latest.json 'del(.platforms["windows-x86_64-msi"])'
expect "a pre-release needs no .msi" 0 "Whole: v2.1.0-rc.1" files v2.1.0-rc.1
whole 2.1.0
change assets.json 'map(select(.name | test("[.]msi") | not))'
expect "a release does" 1 "Windows: Backstage_2.1.0_x64_en-US.msi is missing" files v2.1.0

echo "## release-publish.sh"
publish() { bash "$here/release-publish.sh" o/r "$1" 7; }
fresh
answer GET repos/o/r/releases/latest '{"tag_name":"v2.0.9"}'
answer PATCH repos/o/r/releases/7 '{}'
expect "a newer version becomes the current one" 0 "v2.0.10 is the current release" publish v2.0.10
asked "for the site and the app" "prerelease=false -f make_latest=true"
fresh
answer GET repos/o/r/releases/latest '{"tag_name":"v2.0.10"}'
answer PATCH repos/o/r/releases/7 '{}'
expect "an older version does not" 0 "stays v2.0.10" publish v2.0.9
asked "it is published next to it" "make_latest=false"
fresh
expect "a pre-release stays one" 0 "stays one" publish v2.1.0-rc.1
never "its page is left alone" PATCH
fresh
HOLD=v2.1.0 expect "a held release stays a pre-release" 0 "stays a pre-release while" publish v2.1.0
never "its page is left alone too" PATCH
answer GET repos/o/r/releases/latest '{"tag_name":"v2.0.9"}'
answer PATCH repos/o/r/releases/7 '{}'
HOLD=v2.1.0 expect "a hold counts for its own tag only" 0 "v2.0.10 is the current release" publish v2.0.10
fresh
answer GET repos/o/r/releases/latest '{"tag_name":"v2.0.9"}'
answer PATCH repos/o/r/releases/7 refused
expect "a refusal gives the command" 1 "gh release edit v2.1.0" publish v2.1.0

echo "## no-machine.sh"
again() { bash "$here/no-machine.sh" o/r 5; }
none="The job was not acquired by Runner of type hosted even after multiple attempts"
# run <workflow file> <branch or tag> <message of the second job>
run() {
  fresh
  answer GET repos/o/r/actions/runs/5 "{\"path\":\".github/workflows/$1\",\"head_branch\":\"$2\",\"head_sha\":\"aaa\"}"
  answer GET "repos/o/r/actions/workflows/build.yml/runs?branch=master&event=push&per_page=1" '{"workflow_runs":[{"id":5}]}'
  answer GET "repos/o/r/commits?sha=$2&per_page=1" '[{"sha":"aaa"}]'
  answer GET "repos/o/r/actions/runs/5/jobs?per_page=100" \
    '{"jobs":[{"id":1,"conclusion":"success"},{"id":2,"conclusion":"cancelled"},{"id":3,"conclusion":"skipped"}]}'
  answer GET repos/o/r/check-runs/2/annotations "[{\"message\":\"$3\"}]"
}
run release.yml v2.1.0 "$none"
expect "a release without a machine is started again" 0 "Started again, without a machine before: 1 job(s)" again
asked "only its failed jobs" "run rerun 5 -R o/r --failed"
run release.yml v2.1.0 "error: could not compile"
expect "a release with a fault is not" 0 "has another fault" again
never "nothing was started" "run rerun"
run release.yml v2.1.0 "$none"
answer GET "repos/o/r/commits?sha=v2.1.0&per_page=1" '[{"sha":"bbb"}]'
expect "nor one whose tag was moved" 0 "is on another commit now" again
never "nothing was started" "run rerun"
run build.yml master "$none"
expect "a build is started again" 0 "Started again" again
answer GET "repos/o/r/actions/workflows/build.yml/runs?branch=master&event=push&per_page=1" '{"workflow_runs":[{"id":6}]}'
: > "$FAKE/log"
expect "an older build is not" 0 "Run 6 is newer" again
never "nothing was started" "run rerun"
run checks.yml master "$none"
expect "no other workflow is" 1 "neither a build nor a release" again

[ "$failed" = 0 ] && echo "All good"
exit "$failed"

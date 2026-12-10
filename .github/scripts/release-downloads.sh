#!/usr/bin/env bash
# Prints the Downloads table of a release's notes, with a link to each
# installer the release workflow uploads. Shared by release.yml and
# update-release-notes.yml.
# Usage: release-downloads.sh <owner/repo> <tag, e.g. v2.0.11>
set -euo pipefail

repo="$1"
tag="$2"
version="${tag#v}"
base="https://github.com/${repo}/releases/download/${tag}"

link() {
  echo "[$1](${base}/$1)"
}

echo "## Downloads"
echo ""
echo "| Platform | Download |"
echo "|----------|----------|"
echo "| macOS (Apple Silicon) | $(link "Backstage_${version}_aarch64.dmg") |"
echo "| macOS (Intel) | $(link "Backstage_${version}_x64.dmg") |"
echo "| Windows | $(link "Backstage_${version}_x64-setup.exe") or $(link "Backstage_${version}_x64_en-US.msi") |"
echo "| Linux (Debian, Ubuntu) | $(link "Backstage_${version}_amd64.deb") |"
echo "| Linux (Fedora, openSUSE) | $(link "Backstage-${version}-1.x86_64.rpm") |"
echo "| Linux (any) | $(link "Backstage_${version}_amd64.AppImage") |"
echo ""
echo "Each file has a \`.sha256\` checksum next to it in the assets below."

// The files of a release a visitor can install, in the order the download
// page lists them, each with a short address of its own that always leads to
// the newest one: /download/windows, /download/mac and so on. The docs link
// to those (apps/fumadocs/src/components/download-file.tsx).

import type { DoorFile, PlatformId } from "@/app/download/platforms";
import type { GitHubRelease } from "./latest-release";

export interface ReleaseFile extends DoorFile {
  /** The last part of its short address: "windows" for /download/windows. */
  address: string;
  platform: PlatformId;
}

const APPLE_SILICON = /(aarch64|arm64).*\.dmg$/;

const KINDS: {
  address: string;
  kind: string;
  matches: (name: string) => boolean;
  platform: PlatformId;
}[] = [
  {
    address: "windows",
    kind: "Installer (.exe)",
    matches: (name) => name.endsWith("-setup.exe"),
    platform: "windows",
  },
  {
    address: "windows-msi",
    kind: "MSI package",
    matches: (name) => name.endsWith(".msi"),
    platform: "windows",
  },
  {
    address: "mac",
    kind: "Apple silicon (.dmg)",
    matches: (name) => APPLE_SILICON.test(name),
    platform: "macos",
  },
  {
    address: "mac-intel",
    kind: "Intel (.dmg)",
    matches: (name) => name.endsWith(".dmg") && !APPLE_SILICON.test(name),
    platform: "macos",
  },
  {
    address: "linux",
    kind: "AppImage",
    matches: (name) => name.endsWith(".AppImage"),
    platform: "linux",
  },
  {
    address: "linux-deb",
    kind: "Debian and Ubuntu (.deb)",
    matches: (name) => name.endsWith(".deb"),
    platform: "linux",
  },
  {
    address: "linux-rpm",
    kind: "Fedora and RHEL (.rpm)",
    matches: (name) => name.endsWith(".rpm"),
    platform: "linux",
  },
];

/** Every short address there is, also while GitHub cannot be reached. */
export const DOWNLOAD_ADDRESSES = KINDS.map((kind) => kind.address);

/** The files to install, without the signatures and checksums. */
export function releaseFiles(
  release: Pick<GitHubRelease, "assets"> | null
): ReleaseFile[] {
  const assets = release?.assets ?? [];
  return KINDS.flatMap(({ address, kind, matches, platform }) =>
    assets
      .filter((asset) => matches(asset.name))
      .map((asset) => ({
        address,
        kind,
        name: asset.name,
        platform,
        size: asset.size,
        url: asset.browser_download_url,
      }))
  );
}

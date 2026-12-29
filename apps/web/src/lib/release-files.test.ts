import { expect, test } from "bun:test";
import { DOWNLOAD_ADDRESSES, releaseFiles } from "./release-files";

const NAMES = [
  "Backstage-2.0.22-1.x86_64.rpm",
  "Backstage_2.0.22_aarch64.dmg",
  "Backstage_2.0.22_aarch64.dmg.sha256",
  "Backstage_2.0.22_amd64.AppImage",
  "Backstage_2.0.22_amd64.AppImage.sig",
  "Backstage_2.0.22_amd64.deb",
  "Backstage_2.0.22_x64-setup.exe",
  "Backstage_2.0.22_x64-setup.exe.sig",
  "Backstage_2.0.22_x64.dmg",
  "Backstage_2.0.22_x64_en-US.msi",
  "latest.json",
  "linuxdeploy-x86_64.AppImage.sha256",
];

const assets = NAMES.map((name) => ({
  browser_download_url: `https://github.com/amajorai/backstage/releases/download/v2.0.22/${name}`,
  name,
  size: 1024,
}));

test("each file of a release gets its own address, main file first", () => {
  expect(
    releaseFiles({ assets }).map(({ address, name, platform }) => [
      platform,
      address,
      name,
    ])
  ).toEqual([
    ["windows", "windows", "Backstage_2.0.22_x64-setup.exe"],
    ["windows", "windows-msi", "Backstage_2.0.22_x64_en-US.msi"],
    ["macos", "mac", "Backstage_2.0.22_aarch64.dmg"],
    ["macos", "mac-intel", "Backstage_2.0.22_x64.dmg"],
    ["linux", "linux", "Backstage_2.0.22_amd64.AppImage"],
    ["linux", "linux-deb", "Backstage_2.0.22_amd64.deb"],
    ["linux", "linux-rpm", "Backstage-2.0.22-1.x86_64.rpm"],
  ]);
});

test("no release means no files, and the addresses still stand", () => {
  expect(releaseFiles(null)).toEqual([]);
  expect(new Set(DOWNLOAD_ADDRESSES).size).toBe(7);
});

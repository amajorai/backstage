import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// What Windows shows for the app: the exe, setup exe and msi version info
// (Company, Copyright, Product version), the installer art, and the
// publisher in Apps & features. Tauri builds these from tauri.conf.json, plus
// the NSIS hooks for the setup exe's CompanyName, which its template leaves
// out. A blank field here ships an exe that looks like a stray portable build.

const HTTPS_URL = /^https:\/\//;
const COMPANY_KEY = /VIAddVersionKey\s+"CompanyName"\s+"([^"]+)"/;
const CARGO_VERSION = /^version\s*=\s*"([^"]+)"/m;

const TAURI = join(import.meta.dir, "../../../src-tauri");
const conf = JSON.parse(readFileSync(join(TAURI, "tauri.conf.json"), "utf8"));
const cargo = readFileSync(join(TAURI, "Cargo.toml"), "utf8");
const desktopPackage = JSON.parse(
  readFileSync(join(TAURI, "../package.json"), "utf8")
);
const hooks = readFileSync(
  join(TAURI, conf.bundle.windows.nsis.installerHooks),
  "utf8"
);

/** "BM <width>x<height>" for a BMP, from its file and info headers. */
const bmpSize = (path: string) => {
  const data = readFileSync(join(TAURI, path));
  const magic = data.subarray(0, 2).toString("latin1");
  const width = data.readInt32LE(18);
  const height = Math.abs(data.readInt32LE(22));
  return `${magic} ${width}x${height}`;
};

describe("Windows bundle metadata", () => {
  test("names the product, publisher and copyright", () => {
    expect(conf.productName).toBe("Backstage");
    expect(conf.bundle.publisher).toBe("A Major Pte. Ltd.");
    expect(conf.bundle.copyright).toContain(conf.bundle.publisher);
    expect(conf.bundle.homepage).toMatch(HTTPS_URL);
  });

  test("the setup exe's CompanyName is the publisher", () => {
    const company = hooks.match(COMPANY_KEY);
    expect(company?.[1]).toBe(conf.bundle.publisher);
  });

  test("the exe, Cargo package and desktop package carry one version", () => {
    const cargoVersion = cargo.match(CARGO_VERSION)?.[1];
    expect(cargoVersion).toBe(conf.version);
    expect(desktopPackage.version).toBe(conf.version);
  });

  test("every icon and installer image exists at the size Windows uses", () => {
    expect(conf.bundle.icon).toContain("icons/icon.ico");
    for (const icon of conf.bundle.icon) {
      expect(existsSync(join(TAURI, icon))).toBe(true);
    }
    const { nsis, wix } = conf.bundle.windows;
    expect(existsSync(join(TAURI, nsis.installerIcon))).toBe(true);
    expect(bmpSize(nsis.sidebarImage)).toBe("BM 164x314");
    expect(bmpSize(wix.bannerPath)).toBe("BM 493x58");
    expect(bmpSize(wix.dialogImagePath)).toBe("BM 493x312");
  });
});

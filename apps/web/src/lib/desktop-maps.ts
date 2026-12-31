import { SourceMap } from "node:module";
import { gunzipSync } from "node:zlib";
import type { DesktopReport } from "./desktop-report";
import { type LoadMap, readableStack } from "./readable-stack";
import { windowLimiter } from "./server-log";

/**
 * Makes the stack of a desktop report readable, with the source maps that
 * release.yml put on the release of that version, one file per system
 * (apps/desktop/scripts/pack-source-maps.ts). Whatever goes wrong, the stack
 * stays as the app sent it.
 *
 * Anyone can send a report. So the address is made here from a strict version
 * and a fixed system name, a file is fetched once and kept, a version without
 * one is not asked for again for a while, and downloads are counted.
 */

const RELEASES = "https://github.com/amajorai/backstage/releases/download";
const VERSION =
  /^(\d{1,3})\.(\d{1,3})\.(\d{1,4})(?:-(?:alpha|beta|rc|nightly)(?:\.\d{1,8})?)?$/;
/** The first version with maps on its release. */
const FIRST = [2, 0, 25];

/** `tauri://localhost/assets/a.js:1:2`; Windows has `http://tauri.localhost`. */
const PLACE =
  /(?:tauri:\/\/|https?:\/\/tauri\.)localhost\/([\w./-]{1,200}\.js):(\d{1,9}):(\d{1,9})/;

const WINDOWS = /^windows/i;
const MACOS = /^macos/i;

const FORMAT = 1;
const TIMEOUT_MS = 5000;
/** Far above what they are: 4 MB for a file, 2 MB for the largest map in it. */
const MAX_FILE_BYTES = 20_000_000;
const MAX_MAP_BYTES = 30_000_000;
/** Release files kept in memory: about the systems of one version. */
const MAX_FILES = 3;
/** How long a version without maps is not asked for again, and how many. */
const MISSING_MS = 30 * 60_000;
const MAX_MISSING = 200;
const DOWNLOADS = 6;
const DOWNLOADS_MS = 10 * 60_000;

/** The id of a system in .github/targets.json, from the text in a report. */
export function systemOf(os: string | undefined): string | null {
  if (!os) {
    return null;
  }
  if (WINDOWS.test(os)) {
    return "windows-x64";
  }
  if (MACOS.test(os)) {
    return os.includes("aarch64") ? "macos-arm64" : "macos-x64";
  }
  return "linux-x64";
}

function hasMaps(version: string): boolean {
  const parts = VERSION.exec(version)?.slice(1, 4).map(Number);
  if (!parts) {
    return false;
  }
  const at = parts.findIndex((part, index) => part !== FIRST[index]);
  return at === -1 || (parts[at] ?? 0) > (FIRST[at] ?? 0);
}

/** The address of a version's maps, or null when it can have none. */
export function mapsAddress(
  version: string,
  os: string | undefined
): string | null {
  const system = systemOf(os);
  return system && hasMaps(version)
    ? `${RELEASES}/v${version}/backstage-desktop-maps-${system}.json`
    : null;
}

/** The body as text, or an error once it is larger than `max`. */
async function readBody(response: Response, max: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  const reader = response.body?.getReader();
  let size = 0;
  let part = await reader?.read();
  while (part?.value) {
    size += part.value.byteLength;
    if (size > max) {
      await reader?.cancel();
      throw new Error("too large");
    }
    chunks.push(part.value);
    part = await reader?.read();
  }
  return Buffer.concat(chunks).toString("utf8");
}

type Scripts = Map<string, string>;

async function download(address: string, version: string): Promise<Scripts> {
  const response = await fetch(address, {
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`answered ${response.status}`);
  }
  const file = JSON.parse(await readBody(response, MAX_FILE_BYTES));
  if (file?.format !== FORMAT || file.version !== version) {
    throw new Error("not the maps of this version");
  }
  return new Map(Object.entries(file.scripts as Record<string, string>));
}

/** Reads stacks with its own cache and limits; the site has one. */
export function desktopStackReader() {
  const files = new Map<string, Promise<Scripts | null>>();
  const missing = new Map<string, number>();
  const mayDownload = windowLimiter(DOWNLOADS, DOWNLOADS_MS);

  const keepMissing = (address: string): void => {
    files.delete(address);
    missing.delete(address);
    missing.set(address, Date.now() + MISSING_MS);
    const oldest = missing.keys().next().value;
    if (missing.size > MAX_MISSING && oldest !== undefined) {
      missing.delete(oldest);
    }
  };

  const fileOf = (
    address: string,
    version: string
  ): Promise<Scripts | null> => {
    const kept = files.get(address);
    if (kept) {
      return kept;
    }
    if ((missing.get(address) ?? 0) > Date.now() || !mayDownload("maps")) {
      return Promise.resolve(null);
    }
    const file = download(address, version).catch((error: unknown) => {
      console.warn(`No desktop source maps from ${address}: ${error}`);
      keepMissing(address);
      return null;
    });
    files.set(address, file);
    const oldest = files.keys().next().value;
    if (files.size > MAX_FILES && oldest !== undefined) {
      files.delete(oldest);
    }
    return file;
  };

  return ({
    appVersion,
    os,
    stack = "",
  }: Pick<DesktopReport, "appVersion" | "os" | "stack">): Promise<string> => {
    const address = mapsAddress(appVersion, os);
    if (!address) {
      return Promise.resolve(stack);
    }
    // One stack names the same script many times: its map is unpacked once.
    const maps = new Map<string, Promise<SourceMap | null>>();
    const unpack = async (script: string): Promise<SourceMap | null> => {
      const packed = (await fileOf(address, appVersion))?.get(script);
      if (typeof packed !== "string") {
        return null;
      }
      const json = gunzipSync(Buffer.from(packed, "base64"), {
        maxOutputLength: MAX_MAP_BYTES,
      });
      return new SourceMap(JSON.parse(json.toString("utf8")));
    };
    const load: LoadMap = (script) => {
      const map = maps.get(script) ?? unpack(script).catch(() => null);
      maps.set(script, map);
      return map;
    };
    return readableStack(stack, load, PLACE).catch(() => stack);
  };
}

export const readableDesktopStack = desktopStackReader();

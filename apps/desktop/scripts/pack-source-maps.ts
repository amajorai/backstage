// The source maps of a released app, as one file for the release.
//
// The app itself is built without maps. After the release, `build:maps`
// builds its pages a second time, with maps, into `dist-maps/app`, and this
// packs those maps into `dist-maps/maps.json` without the text of the source
// files. release.yml puts that file on the release, one per system, and the
// site reads it there to turn the stack of a problem report into source files
// and lines (apps/web/src/lib/desktop-maps.ts).
//
// Only the map of a script that is the same, byte for byte, as the one in the
// app (`dist`) goes in, so a stack is never read with the wrong map.

import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

/** The form of the file; the site refuses any other. */
export const MAPS_FORMAT = 1;

export interface MapsFile {
  format: typeof MAPS_FORMAT;
  /**
   * The map of each script, by its path in the app (`assets/index-1a2b3c4d.js`),
   * packed one by one (gzip, base64), so a reader unpacks only what it needs.
   */
  scripts: Record<string, string>;
  /** The app version, the same one a problem report names. */
  version: string;
}

const slashes = (file: string): string => file.replaceAll(path.sep, "/");

/**
 * A map with nothing but the places, and sources named from the top of the
 * repository. A map names its sources from its own folder; a worker's map is
 * made before its folder is known and counts from the app's folder instead.
 */
export function slimMap(
  json: string,
  script: string,
  { app, built }: { app: string; built: string }
): string {
  const { mappings, sources } = JSON.parse(json) as {
    mappings: string;
    sources: (string | null)[];
  };
  const repository = path.resolve(app, "../..");
  const folders = [built, app].map((top) =>
    path.dirname(path.join(top, script))
  );
  const named = sources.map((source) => {
    if (!source) {
      return null;
    }
    const places = folders.map((folder) => path.resolve(folder, source));
    const file = places.find((place) => fs.existsSync(place));
    return file ? slashes(path.relative(repository, file)) : source;
  });
  return JSON.stringify({ mappings, names: [], sources: named, version: 3 });
}

/** The map of every script that `dist` and `built` have in common. */
export function packMaps(
  folders: { app: string; built: string; dist: string },
  version: string
): MapsFile {
  const { built, dist } = folders;
  const scripts: MapsFile["scripts"] = {};
  for (const name of fs.readdirSync(dist, {
    encoding: "utf8",
    recursive: true,
  })) {
    const map = path.join(built, `${name}.map`);
    if (!(name.endsWith(".js") && fs.existsSync(map))) {
      continue;
    }
    const shipped = fs.readFileSync(path.join(dist, name));
    if (shipped.equals(fs.readFileSync(path.join(built, name)))) {
      const script = slashes(name);
      const slim = slimMap(fs.readFileSync(map, "utf8"), script, folders);
      scripts[script] = gzipSync(slim).toString("base64");
    }
  }
  return { format: MAPS_FORMAT, scripts, version };
}

if (import.meta.main) {
  const app = path.resolve(import.meta.dirname, "..");
  const { version } = JSON.parse(
    fs.readFileSync(path.join(app, "src-tauri/tauri.conf.json"), "utf8")
  ) as { version: string };
  const folders = {
    app,
    built: path.join(app, "dist-maps/app"),
    dist: path.join(app, "dist"),
  };
  const maps = packMaps(folders, version);
  const count = Object.keys(maps.scripts).length;
  if (count === 0) {
    throw new Error("No script of the second build is the same as the app's.");
  }
  fs.writeFileSync(path.join(app, "dist-maps/maps.json"), JSON.stringify(maps));
  console.log(`Packed the source maps of ${count} scripts.`);
}

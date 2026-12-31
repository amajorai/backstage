import { readFile } from "node:fs/promises";
import { SourceMap } from "node:module";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { CLIENT_MAPS_DIR } from "./private-source-maps";

/**
 * Turns a browser stack of the published, minified scripts into the source
 * files and lines they came from, with the maps the build kept for the
 * server (private-source-maps.ts). A line it has no map for stays as it is:
 * another build's script, another site's, or a local run without maps.
 */

/** `https://host/_next/static/<script>.js?dpl=1:12:345` inside a line. */
const SCRIPT =
  /https?:\/\/[^\s()]+?\/_next\/static\/([\w./~%-]+\.js)(?:\?[^\s():]*)?:(\d+):(\d+)/;
const MAX_LINES = 60;
/** Maps kept in memory, so a burst of one error reads its map once. */
const MAX_LOADED = 8;

export type LoadMap = (script: string) => Promise<SourceMap | null>;

const loaded = new Map<string, Promise<SourceMap | null>>();

async function readMap(script: string): Promise<SourceMap | null> {
  const folder = path.join(process.cwd(), ".next", CLIENT_MAPS_DIR);
  const file = path.join(folder, `${decodeURIComponent(script)}.map.gz`);
  if (!file.startsWith(folder + path.sep)) {
    return null;
  }
  const json = gunzipSync(await readFile(file)).toString("utf8");
  return new SourceMap(JSON.parse(json));
}

const loadMap: LoadMap = (script) => {
  let map = loaded.get(script);
  if (!map) {
    map = readMap(script).catch(() => null);
    loaded.set(script, map);
    const oldest = loaded.keys().next().value;
    if (loaded.size > MAX_LOADED && oldest !== undefined) {
      loaded.delete(oldest);
    }
  }
  return map;
};

const SOURCE_PREFIX = /^(?:turbopack|webpack|file):\/\/\/?(?:\[project\]\/)?/;

/**
 * `stack` with every known place replaced by "file:line:column". `place`
 * finds one in a line: the script, the row and the column.
 */
export async function readableStack(
  stack: string,
  load: LoadMap = loadMap,
  place = SCRIPT
): Promise<string> {
  const lines = await Promise.all(
    stack
      .split("\n")
      .slice(0, MAX_LINES)
      .map(async (line) => {
        const [found, script, row, column] = place.exec(line) ?? [];
        if (!(found && script)) {
          return line;
        }
        const map = await load(script);
        const entry = map?.findEntry(Number(row) - 1, Number(column) - 1);
        if (!(entry && "originalSource" in entry && entry.originalSource)) {
          return line;
        }
        const source = entry.originalSource.replace(SOURCE_PREFIX, "");
        const at = `${source}:${entry.originalLine + 1}:${entry.originalColumn + 1}`;
        return line.replace(found, at);
      })
  );
  return lines.join("\n");
}

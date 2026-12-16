import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";

/**
 * The browser's source maps, kept for the server only.
 *
 * The build makes them next to the scripts, where anyone could download
 * them. Right after compiling, and before anything is published, this moves
 * them out of the public folder into CLIENT_MAPS_DIR and takes the comment
 * naming them out of the scripts. The report route reads them there to turn
 * a stack of minified names into files and lines (readable-stack.ts).
 */

/** Where the maps go, inside the build folder; never served. */
export const CLIENT_MAPS_DIR = "client-maps";

const MAP_COMMENT =
  /\n?(?:\/\/|\/\*)# sourceMappingURL=([^\n*]*?)\s*(?:\*\/)?\s*$/;

/** A source map without the text of the source files. */
export function slimSourceMap(json: string): string {
  return JSON.stringify(JSON.parse(json), (key, value) =>
    key === "sourcesContent" ? undefined : value
  );
}

/** A script or style sheet without the comment that names its map. */
export function withoutMapComment(code: string): string {
  return code.replace(MAP_COMMENT, "\n");
}

/**
 * Moves the map of every script out of `<distDir>/static`, named after its
 * script: the build gives the two files different names, and a stack only
 * has the script's. Returns how many.
 */
export async function keepSourceMapsPrivate(distDir: string): Promise<number> {
  const publicDir = path.join(distDir, "static");
  const privateDir = path.join(distDir, CLIENT_MAPS_DIR);
  await rm(privateDir, { force: true, recursive: true });
  await mkdir(privateDir, { recursive: true });

  const files = (
    await readdir(publicDir, { recursive: true, withFileTypes: true })
  )
    .filter((file) => file.isFile())
    .map((file) => path.join(file.parentPath, file.name));
  const maps = new Set(files.filter((file) => file.endsWith(".map")));
  let moved = 0;
  for (const file of files) {
    if (!(file.endsWith(".js") || file.endsWith(".css"))) {
      continue;
    }
    const code = await readFile(file, "utf8");
    const name = MAP_COMMENT.exec(code)?.[1];
    if (name === undefined) {
      continue;
    }
    const map = path.join(path.dirname(file), decodeURIComponent(name));
    if (file.endsWith(".js") && maps.has(map)) {
      const script = path.relative(publicDir, file);
      const target = path.join(privateDir, `${script}.map.gz`);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(
        target,
        gzipSync(slimSourceMap(await readFile(map, "utf8")))
      );
      moved += 1;
    }
    await writeFile(file, withoutMapComment(code));
  }
  await Promise.all([...maps].map((map) => rm(map)));
  return moved;
}

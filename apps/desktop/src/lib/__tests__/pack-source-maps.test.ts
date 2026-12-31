import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { packMaps } from "../../../scripts/pack-source-maps";

const root = mkdtempSync(join(tmpdir(), "pack-maps-"));
const app = join(root, "apps/desktop");
const folders = {
  app,
  built: join(app, "dist-maps/app"),
  dist: join(app, "dist"),
};
const put = (path: string, text: string): void => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const map = (source: string): string =>
  JSON.stringify({
    mappings: "AAAA",
    names: ["secret"],
    sources: [source, null],
    sourcesContent: ["source text", null],
    version: 3,
  });

beforeAll(() => {
  put("apps/desktop/src/page.ts", "source text");
  put("apps/desktop/src/worker.ts", "source text");
  for (const folder of ["dist", "dist-maps/app"]) {
    put(`apps/desktop/${folder}/assets/page-1.js`, "same()");
    put(`apps/desktop/${folder}/assets/worker-1.js`, "same()");
    put(`apps/desktop/${folder}/assets/other-1.js`, `in("${folder}")`);
    put(`apps/desktop/${folder}/assets/plain.js`, "no map");
  }
  const built = "apps/desktop/dist-maps/app/assets";
  put(`${built}/page-1.js.map`, map("../../../src/page.ts"));
  put(`${built}/worker-1.js.map`, map("../src/worker.ts"));
  put(`${built}/other-1.js.map`, map("../../../src/page.ts"));
});
afterAll(() => rmSync(root, { force: true, recursive: true }));

test("packs only the places, of scripts that are the same as the app's", () => {
  const packed = packMaps(folders, "2.0.25");
  expect(packed).toMatchObject({ format: 1, version: "2.0.25" });
  expect(Object.keys(packed.scripts).sort()).toEqual([
    "assets/page-1.js",
    "assets/worker-1.js",
  ]);
  const read = (script: string) =>
    JSON.parse(
      gunzipSync(Buffer.from(packed.scripts[script] ?? "", "base64")).toString()
    );
  expect(read("assets/page-1.js")).toEqual({
    mappings: "AAAA",
    names: [],
    sources: ["apps/desktop/src/page.ts", null],
    version: 3,
  });
  // A worker's map counts from the app's folder.
  expect(read("assets/worker-1.js").sources[0]).toBe(
    "apps/desktop/src/worker.ts"
  );
});

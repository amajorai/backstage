import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";

import {
  CLIENT_MAPS_DIR,
  keepSourceMapsPrivate,
  withoutMapComment,
} from "./private-source-maps";
import { readableStack } from "./readable-stack";

// "a.ts": generated 1:1 is 1:1, generated 1:11 is 3:5 of the source.
const MAP = {
  mappings: "AAAA,UAEI",
  names: [],
  sources: ["turbopack:///[project]/apps/web/src/a.ts"],
  sourcesContent: ["secret source text"],
  version: 3 as const,
};

describe("readableStack", () => {
  const load = (script: string) =>
    Promise.resolve(
      script === "chunks/a.js"
        ? new SourceMap(
            MAP as unknown as ConstructorParameters<typeof SourceMap>[0]
          )
        : null
    );

  test("names the source file and line, in both stack forms", async () => {
    const stack = [
      "Error: it broke",
      "    at t (https://backstage.amajor.ai/_next/static/chunks/a.js:1:14)",
      "e@https://backstage.amajor.ai/_next/static/chunks/a.js?dpl=dpl_1:1:2",
      "    at x (https://backstage.amajor.ai/_next/static/chunks/old.js:1:14)",
      "    at y (https://example.com/a.js:1:14)",
    ].join("\n");
    expect(await readableStack(stack, load)).toBe(
      [
        "Error: it broke",
        "    at t (apps/web/src/a.ts:3:5)",
        "e@apps/web/src/a.ts:1:1",
        "    at x (https://backstage.amajor.ai/_next/static/chunks/old.js:1:14)",
        "    at y (https://example.com/a.js:1:14)",
      ].join("\n")
    );
  });

  test("a path that climbs out of the folder finds nothing", async () => {
    const line =
      "at x (https://a.b/_next/static/..%2F..%2F..%2Fpackage.js:1:1)";
    expect(await readableStack(line)).toBe(line);
  });
});

describe("keepSourceMapsPrivate", () => {
  let dist = "";
  beforeAll(async () => {
    dist = await mkdtemp(path.join(tmpdir(), "maps-"));
    const chunks = path.join(dist, "static", "chunks");
    await mkdir(chunks, { recursive: true });
    await writeFile(
      path.join(chunks, "a.js"),
      "t();\n//# sourceMappingURL=x9.js.map"
    );
    await writeFile(path.join(chunks, "x9.js.map"), JSON.stringify(MAP));
    await writeFile(
      path.join(chunks, "b.css"),
      "a{}\n/*# sourceMappingURL=b.css.map*/"
    );
    await writeFile(path.join(chunks, "b.css.map"), "{}");
  });
  afterAll(() => rm(dist, { force: true, recursive: true }));

  test("leaves no map and no map comment in the public folder", async () => {
    expect(await keepSourceMapsPrivate(dist)).toBe(1);
    const left = await readdir(path.join(dist, "static"), { recursive: true });
    expect(left.filter((name) => name.endsWith(".map"))).toEqual([]);
    const script = await readFile(
      path.join(dist, "static/chunks/a.js"),
      "utf8"
    );
    expect(script).toBe("t();\n");
    const kept = path.join(dist, CLIENT_MAPS_DIR, "chunks", "a.js.map.gz");
    const map = gunzipSync(await readFile(kept));
    expect(map.toString("utf8")).not.toContain("secret source text");
  });

  test("keeps code that only mentions a map", () => {
    const code = 'const a = "//# sourceMappingURL=";\nb();\n';
    expect(withoutMapComment(code)).toBe(code);
  });
});

import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

import { desktopStackReader } from "./desktop-maps";
import { redactPrivate } from "./redact";

// The whole way, with the real desktop build: the page of the capture windows
// (the small one of the app's two) is built as in a release, its script fails
// on its own, and the site turns that stack into the line of the source.

const DESKTOP = path.resolve(import.meta.dir, "../../../desktop");
const ENTRY = "apps/desktop/src/capture/main.tsx";
const folder = mkdtempSync(path.join(tmpdir(), "desktop-build-"));
const dist = path.join(folder, "dist");
const built = path.join(folder, "maps");
const mapsFile = path.join(folder, "maps.json");

const MAP_COMMENT = /^\/\/# sourceMappingURL=/m;
const CAPTURE_SCRIPT = /^capture-.*\.js$/;

const BUILD = `
import { writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "vite";
import { packMaps } from "./scripts/pack-source-maps.ts";
const [dist, built, target] = process.argv.slice(-3);
const onlyCapture = {
  name: "only-capture",
  config(config) {
    config.build.rollupOptions.input = { capture: path.resolve("capture.html") };
  },
};
for (const [outDir, sourcemap] of [[dist, false], [built, "hidden"]]) {
  await build({
    build: { emptyOutDir: true, outDir, sourcemap },
    logLevel: "warn",
    plugins: [onlyCapture],
  });
}
const maps = packMaps({ app: process.cwd(), built, dist }, "2.1.0");
writeFileSync(target, JSON.stringify(maps));
`;

// What the script reads before it looks for its place in the page.
const RUN = `
globalThis.window = Object.assign(new EventTarget(), { location: { hash: "#hud" } });
globalThis.document = {
  createElement: () => ({ relList: { supports: () => true } }),
  getElementById: () => null,
};
import(process.argv.at(-1)).catch((error) => console.log(error.stack));
`;

const run = (command: string, args: string[], cwd: string): string => {
  const done = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: "production" },
  });
  if (done.status !== 0) {
    throw new Error(`${command} ended with ${done.status}: ${done.stderr}`);
  }
  return done.stdout;
};

beforeAll(() => {
  run("bun", ["-e", BUILD, dist, built, mapsFile], DESKTOP);
}, 180_000);
afterAll(() => rmSync(folder, { force: true, recursive: true }));

test("the app's own files hold no map and do not name one", () => {
  const files = readdirSync(dist, { encoding: "utf8", recursive: true });
  expect(files.filter((name) => name.endsWith(".map"))).toEqual([]);
  for (const name of files.filter((file) => file.endsWith(".js"))) {
    const script = readFileSync(path.join(dist, name), "utf8");
    expect(script).not.toMatch(MAP_COMMENT);
  }
});

test("the capture windows load none of the app's stores", () => {
  const { scripts } = JSON.parse(readFileSync(mapsFile, "utf8")) as {
    scripts: Record<string, string>;
  };
  const sources = Object.values(scripts).flatMap(
    (packed): string[] =>
      JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString()).sources
  );
  expect(sources).toContain(ENTRY);
  expect(
    sources.filter((source) => source.startsWith("apps/desktop/src/stores/"))
  ).toEqual([]);
});

test("a real minified stack becomes the line of the source", async () => {
  const entry = readdirSync(path.join(dist, "assets")).find((name) =>
    CAPTURE_SCRIPT.test(name)
  );
  const runner = path.join(folder, "run.mjs");
  writeFileSync(runner, RUN);
  // A module, as the page loads it.
  writeFileSync(path.join(folder, "package.json"), '{"type":"module"}');
  const page = pathToFileURL(dist).href;
  const thrown = run("node", [runner, `${page}/assets/${entry}`], folder);
  expect(thrown).toContain("Root element not found");
  expect(thrown).toContain(`${page}/assets/${entry}:`);

  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(() => Promise.resolve(new Response(readFileSync(mapsFile))), {
      preconnect: globalThis.fetch.preconnect,
    })
  );
  try {
    const source = readFileSync(
      path.join(DESKTOP, "src/capture/main.tsx"),
      "utf8"
    ).split("\n");
    const line =
      source.findIndex((text) => text.includes("Root element not found")) + 1;
    const read = desktopStackReader();
    for (const [origin, os] of [
      ["http://tauri.localhost", "Windows 10.0.26100 (x86_64)"],
      ["tauri://localhost", "macOS 15.1 (aarch64)"],
    ] as const) {
      const stack = redactPrivate(thrown.replaceAll(page, origin));
      expect(stack).toContain(`${origin}/assets/${entry}:`);
      const readable = await read({ appVersion: "2.1.0", os, stack });
      expect(readable).toContain(`${ENTRY}:${line}:`);
    }
  } finally {
    fetchSpy.mockRestore();
  }
});

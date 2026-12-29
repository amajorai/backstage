import { expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// What App.tsx imports statically is read, compiled and kept in memory before
// the window can show anything. The parts below are large and most launches
// never need them, so they load with `import()` when they are used.
const SRC = path.join(import.meta.dir, "../..");
const HEAVY_FILES = [
  "lib/agent-tools/image.ts",
  "lib/agent-tools/index.ts",
  "lib/agent-tools/video.ts",
];
const HEAVY_NAMES = /embedding-provider|ai-providers/;
const HEAVY_PACKAGES = /^(?:ai|@ai-sdk\/.+|konva|react-konva)$/;

const CODE = /\.tsx?$/;
const IMPORT =
  /^(?:import|export)\s+(?!type\b)(?:([^"';]*?)\sfrom\s+)?"([^"]+)"/gm;
const NAMED = /^\{([\s\S]*)\}$/;
const ENDINGS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

/** `import { type A, type B }` is gone once compiled. */
function onlyTypes(names: string): boolean {
  const list = NAMED.exec(names.trim())?.[1];
  return (
    list
      ?.split(",")
      .map((name) => name.trim())
      .filter(Boolean)
      .every((name) => name.startsWith("type ")) ?? false
  );
}

function findFile(from: string, name: string): string | undefined {
  const base = name.startsWith("@/")
    ? path.join(SRC, name.slice(2))
    : path.join(path.dirname(from), name);
  return ENDINGS.map((ending) => base + ending).find(
    (file) => existsSync(file) && statSync(file).isFile()
  );
}

/** The app's own files and the packages that load with `entry`. */
function loadedWith(entry: string) {
  const files = new Set([path.join(SRC, entry)]);
  const packages = new Set<string>();
  for (const file of files) {
    if (!CODE.test(file)) {
      continue;
    }
    for (const [, names, from] of readFileSync(file, "utf8").matchAll(IMPORT)) {
      if (!from || (names && onlyTypes(names))) {
        continue;
      }
      if (from.startsWith(".") || from.startsWith("@/")) {
        const found = findFile(file, from);
        if (found) {
          files.add(found);
        }
      } else {
        packages.add(from);
      }
    }
  }
  return {
    files: [...files].map((file) =>
      path.relative(SRC, file).replaceAll("\\", "/")
    ),
    packages: [...packages],
  };
}

test("the app starts without the AI, agent tool and canvas code", () => {
  const { files, packages } = loadedWith("App.tsx");
  // The walk itself works: the app shell is far more than a few files.
  expect(files.length).toBeGreaterThan(100);
  expect(files.filter((file) => HEAVY_FILES.includes(file))).toEqual([]);
  expect(files.filter((file) => HEAVY_NAMES.test(file))).toEqual([]);
  expect(packages.filter((name) => HEAVY_PACKAGES.test(name))).toEqual([]);
});

test("the agent tools do bring that code, so the check above can fail", () => {
  const { files } = loadedWith("lib/agent-tools/index.ts");
  for (const file of HEAVY_FILES) {
    expect(files).toContain(file);
  }
});

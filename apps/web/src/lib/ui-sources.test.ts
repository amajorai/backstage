import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SITE = path.join(import.meta.dir, "..");
const KIT = path.join(SITE, "../../../packages/ui/src");

const CODE = /\.tsx?$/;
const TEST = /\.test\.tsx?$/;
const KIT_IMPORT = /"@repo\/ui\/([^"]+)"/g;
const KIT_NEIGHBOUR = /(?:from|import)\s*\(?\s*"(\.[^"]+)"/g;
const SOURCE = /@source "\.\.\/\.\.\/\.\.\/packages\/ui\/src\/([^"]+)";/g;

/** The kit's own names for its files, from the "exports" of its package. */
function kitFile(name: string): string {
  if (["dialog-container", "sounds", "utils"].includes(name)) {
    return `lib/${name}.ts`;
  }
  return name.startsWith("hooks/") ? `${name}.ts` : `components/ui/${name}.tsx`;
}

function kitImports(code: string): string[] {
  return [...code.matchAll(KIT_IMPORT)]
    .map(([, name]) => name ?? "")
    .filter((name) => !name.endsWith(".css"))
    .map(kitFile);
}

/** The files of the kit a file of the kit imports by a relative path. */
function neighbours(file: string, code: string): string[] {
  return [...code.matchAll(KIT_NEIGHBOUR)].flatMap(([, to]) => {
    const target = path.join(path.dirname(file), to ?? "");
    return [target, `${target}.ts`, `${target}.tsx`, `${target}/index.ts`]
      .filter((name) => {
        const full = path.join(KIT, name);
        return existsSync(full) && statSync(full).isFile();
      })
      .slice(0, 1)
      .map((name) => name.replaceAll("\\", "/"));
  });
}

/** Every file of the UI kit the site reaches, in order. */
function kitFilesInUse(): string[] {
  const found = new Set<string>();
  const queue = readdirSync(SITE, { encoding: "utf8", recursive: true })
    .filter((file) => CODE.test(file) && !TEST.test(file))
    .flatMap((file) => kitImports(readFileSync(path.join(SITE, file), "utf8")));
  for (const file of queue) {
    if (!found.has(file)) {
      found.add(file);
      const code = readFileSync(path.join(KIT, file), "utf8");
      queue.push(...kitImports(code), ...neighbours(file, code));
    }
  }
  return [...found].sort();
}

test("index.css names every file of the UI kit the site uses, and no more", () => {
  const css = readFileSync(path.join(SITE, "index.css"), "utf8");
  const named = [...css.matchAll(SOURCE)].map(([, file]) => file ?? "").sort();
  expect(named).toEqual(kitFilesInUse());
});

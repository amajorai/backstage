// `src/lib/zod-no-eval.ts` turns on zod's jitless mode, so zod never probes
// for `new Function`, which the CSP blocks. It only works if it runs before
// any schema is built, so `main.tsx` must import it first.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { config } from "zod";
import "@/lib/zod-no-eval";

const MAIN = join(import.meta.dir, "../../main.tsx");
const NO_EVAL = join(import.meta.dir, "../zod-no-eval.ts");
const IMPORT_LINE = /^\s*import\b/;

/** What a fresh Bun process reads from zod's global config after `script`. */
const jitlessAfter = (script: string): string => {
  const read = "console.log(String(globalThis.__zod_globalConfig?.jitless))";
  const run = spawnSync(
    process.execPath,
    ["-e", `${script}.then(() => ${read})`],
    { encoding: "utf8" }
  );
  return run.stdout.trim();
};

describe("zod without eval", () => {
  test("main.tsx imports zod-no-eval before anything else", () => {
    const imports = readFileSync(MAIN, "utf8")
      .split("\n")
      .filter((line) => IMPORT_LINE.test(line));
    expect(imports[0]?.trim()).toBe('import "./lib/zod-no-eval";');
  });

  test("importing it sets zod's shared config to jitless", () => {
    expect(config().jitless).toBe(true);
  });

  test("in a fresh process, only the import sets jitless", () => {
    const module = JSON.stringify(pathToFileURL(NO_EVAL).href);
    expect(jitlessAfter(`import(${module})`)).toBe("true");
    expect(jitlessAfter("Promise.resolve()")).toBe("undefined");
  });
});

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { backupSection } from "@/lib/backup-texts";
import { DATA_SCHEMA_VERSIONS } from "@/lib/data-versions";

const BACKUP_RS = path.resolve(
  import.meta.dir,
  "../../../src-tauri/src/backup.rs"
);

/** The string items of a `const NAME: &[&str] = &[...]` list in backup.rs. */
const rustList = (name: string): string[] => {
  const source = readFileSync(BACKUP_RS, "utf8");
  const body = new RegExp(`const ${name}: &\\[&str\\] = &\\[([^\\]]*)\\]`).exec(
    source
  )?.[1];
  if (body === undefined) {
    throw new Error(`no ${name} list in backup.rs`);
  }
  return [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "");
};

describe("data versions", () => {
  test("every schema version is a positive whole number", () => {
    for (const version of Object.values(DATA_SCHEMA_VERSIONS)) {
      expect(Number.isInteger(version) && version > 0).toBe(true);
    }
  });

  test("no folder or file is listed twice", () => {
    for (const list of [rustList("DIRS"), rustList("FILES")]) {
      expect(new Set<string>(list).size).toBe(list.length);
    }
  });

  test("no list names the keys, the private settings or the models", () => {
    const all = [...rustList("DIRS"), ...rustList("FILES")];
    for (const name of ["secure_storage", "private", "models"]) {
      expect(all).not.toContain(name);
    }
  });

  test("the progress names every part of a backup in plain words", () => {
    const parts = [...rustList("DIRS"), ...rustList("FILES")].filter(
      // Not written: the search index. Written before the progress starts:
      // the manifest.
      (name) => !name.startsWith("embeddings.db") && name !== "manifest.json"
    );
    for (const name of parts) {
      expect(backupSection(name)).not.toBe("data");
    }
    expect(backupSection("recordings/one/screen.mp4")).toBe("recordings");
    expect(backupSection("something-new/file")).toBe("data");
  });
});

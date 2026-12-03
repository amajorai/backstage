import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  APP_DATA_DIRS,
  APP_DATA_FILES,
  DATA_SCHEMA_VERSIONS,
} from "@/lib/data-versions";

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
    expect(new Set(APP_DATA_DIRS).size).toBe(APP_DATA_DIRS.length);
    expect(new Set(APP_DATA_FILES).size).toBe(APP_DATA_FILES.length);
  });

  test("the backup import in Rust accepts exactly what the export writes", () => {
    // backup.rs refuses any archive entry outside its own lists, so a folder
    // added here but not there would make every new backup fail to restore.
    expect<string[]>([...APP_DATA_DIRS].sort()).toEqual(
      rustList("DIRS").sort()
    );
    expect([...APP_DATA_FILES, "manifest.json"].sort()).toEqual(
      rustList("FILES").sort()
    );
  });

  test.todo(
    "screen recordings (<appData>/recordings) are in backups and the wipe: " +
      "not fixed here. The folder is in neither list, so a backup restores " +
      "gallery.db rows whose project folders are missing and a wipe leaves " +
      "every recording, which the next start lists again. Adding it needs " +
      "backup.rs (DIRS and the 512 MB archive limit, recordings are large) " +
      "and a product decision on backing up video files.",
    () => {
      expect<readonly string[]>(APP_DATA_DIRS).toContain("recordings");
      expect(rustList("DIRS")).toContain("recordings");
    }
  );
});

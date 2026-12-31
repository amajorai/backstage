import { describe, expect, test } from "bun:test";
import {
  BACKUP_CONTENTS,
  backupSizeText,
  sizeText,
  writtenBackupText,
} from "@/lib/backup-texts";

const MB = 1024 * 1024;
const GB = 1024 * MB;

describe("backup texts", () => {
  test("a size reads in MB, and from 1000 MB on in GB", () => {
    expect(sizeText(0)).toBe("less than 1 MB");
    expect(sizeText(MB)).toBe("1 MB");
    expect(sizeText(850.4 * MB)).toBe("850 MB");
    expect(sizeText(1000 * MB)).toBe("1.0 GB");
    expect(sizeText(3.24 * GB)).toBe("3.2 GB");
  });

  test("the export says what a backup does not hold", () => {
    expect(BACKUP_CONTENTS).toEndWith(
      "Capture settings, API keys and downloaded models are not included."
    );
  });

  test("the size before an export says how much of it is recordings", () => {
    expect(backupSizeText({ total: 3.2 * GB, recordings: 2.9 * GB })).toBe(
      "About 3.2 GB, 2.9 GB of it recordings."
    );
    expect(backupSizeText({ total: 120 * MB, recordings: 0 })).toBe(
      "About 120 MB."
    );
  });

  test("a finished backup names what it lacks", () => {
    const text = (count: number, example: string | null) =>
      writtenBackupText({ bytes: 5 * MB, leftOut: { count, example } });
    expect(text(0, null)).toBe("Size: 5 MB.");
    expect(text(1, "settings.json")).toBe(
      'Size: 5 MB. "settings.json" was left out because it cannot be restored.'
    );
    expect(text(1, null)).toBe(
      "Size: 5 MB. One item was left out because it cannot be restored."
    );
    expect(text(3, "trash/a:b")).toBe(
      'Size: 5 MB. 3 items, such as "trash/a:b", were left out because they cannot be restored.'
    );
  });
});

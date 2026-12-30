import { describe, expect, test } from "bun:test";
import { buildImportedProject } from "@/studio/lib/import-video";
import type { RecordingResult } from "@/studio/lib/native";
import {
  fileInDir,
  formatRecordingDuration,
  isProjectDirInside,
  keepNewer,
  mergeScanned,
  type RecordingItem,
  recordingItemFromProject,
  recordingItemFromRow,
  sortRecordings,
  trashedRecordings,
  visibleRecordings,
} from "@/studio/lib/recording-library";

const ROOT = "C:\\Users\\me\\AppData\\Roaming\\backstage\\recordings";

const item = (
  patch: Partial<RecordingItem> & { id: string }
): RecordingItem => ({
  name: `Recording ${patch.id}`,
  projectDir: `${ROOT}\\${patch.id}`,
  kind: "recording",
  createdAt: 1000,
  updatedAt: 1000,
  durationMs: 5000,
  width: 1920,
  height: 1080,
  posterPath: null,
  deletedAt: null,
  ...patch,
});

const RESULT: RecordingResult = {
  projectId: "p9",
  projectDir: `${ROOT}\\p9`,
  display: {
    path: "display.mp4",
    width: 2560,
    height: 1440,
    fps: 60,
    durationMs: 61_000,
    offsetMs: 0,
  },
  cursorPath: "cursor.json",
  capture: {
    mode: "screen",
    rect: { x: 0, y: 0, width: 2560, height: 1440 },
    scaleFactor: 1,
  },
};

describe("recordingItemFromProject", () => {
  test("reads name, kind, size and the edited length from the project", () => {
    const created = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
    const project = buildImportedProject(RESULT, "Talk", created);
    const listed = recordingItemFromProject(project, RESULT.projectDir, {
      posterPath: "poster.jpg",
      now: 42,
    });
    expect(listed).toMatchObject({
      id: "p9",
      name: "Talk",
      kind: "imported",
      width: 2560,
      height: 1440,
      durationMs: 61_000,
      posterPath: "poster.jpg",
      deletedAt: null,
      createdAt: created.getTime(),
    });
  });
});

describe("recordingItemFromRow", () => {
  test("repairs missing numbers and unknown kinds instead of failing", () => {
    const listed = recordingItemFromRow({
      id: "r1",
      name: "Old",
      projectDir: `${ROOT}\\r1`,
      kind: "something-new",
      createdAt: 500,
      updatedAt: Number.NaN,
      durationMs: null,
      width: null,
      height: 720,
      posterPath: "",
      deletedAt: null,
    });
    expect(listed.kind).toBe("recording");
    expect(listed.updatedAt).toBe(500);
    expect(listed.durationMs).toBe(0);
    expect(listed.width).toBe(0);
    expect(listed.height).toBe(720);
    expect(listed.posterPath).toBeNull();
  });
});

describe("keepNewer", () => {
  const a = item({ id: "a" });
  const b = item({ id: "b" });

  test("a recording added while the folder is read stays in the library", () => {
    const lost = item({ id: "lost", createdAt: 5000 });
    expect(keepNewer([a], [a, lost], [a])).toEqual([lost, a]);
  });

  test("a change made while the folder is read is not undone", () => {
    const renamed = { ...a, name: "New name" };
    expect(keepNewer([a, b], [renamed, b], [a, b])).toEqual([renamed, b]);
  });

  test("a recording deleted while the folder is read does not come back", () => {
    expect(keepNewer([a, b], [b], [a, b])).toEqual([b]);
  });

  test("else it is what the read found", () => {
    const found = { ...a, name: "From the folder" };
    expect(keepNewer([a], [a], [found, b])).toEqual([found, b]);
  });
});

describe("mergeScanned", () => {
  test("adds unknown folders and reports changed ones", () => {
    const known = [item({ id: "a", name: "Old name", createdAt: 10 })];
    const scanned = [
      item({ id: "a", name: "New name", createdAt: 99 }),
      item({ id: "b", createdAt: 20 }),
    ];
    const merged = mergeScanned(known, scanned);
    expect(merged.added.map((entry) => entry.id)).toEqual(["b"]);
    expect(merged.changed).toHaveLength(1);
    // The folder wins for the name, the table keeps the creation time.
    expect(merged.changed[0]).toMatchObject({
      id: "a",
      name: "New name",
      createdAt: 10,
    });
  });

  test("keeps the trash state and a poster the scan did not see", () => {
    const known = [item({ id: "a", deletedAt: 777, posterPath: "poster.jpg" })];
    const merged = mergeScanned(known, [item({ id: "a" })]);
    expect(merged.items[0]?.deletedAt).toBe(777);
    expect(merged.items[0]?.posterPath).toBe("poster.jpg");
    expect(merged.changed).toHaveLength(0);
  });

  test("keeps rows whose folder was not found", () => {
    const merged = mergeScanned([item({ id: "gone" })], []);
    expect(merged.items.map((entry) => entry.id)).toEqual(["gone"]);
  });
});

describe("sortRecordings, visibleRecordings and trashedRecordings", () => {
  const items = [
    item({ id: "old", createdAt: 1 }),
    item({ id: "new", createdAt: 3, name: "Product demo" }),
    item({ id: "trashed", createdAt: 2, deletedAt: 50 }),
  ];

  test("newest first", () => {
    expect(sortRecordings(items).map((entry) => entry.id)).toEqual([
      "new",
      "trashed",
      "old",
    ]);
  });

  test("visible hides the trash and filters by name, case blind", () => {
    expect(visibleRecordings(items, "").map((entry) => entry.id)).toEqual([
      "old",
      "new",
    ]);
    expect(
      visibleRecordings(items, "  DEMO ").map((entry) => entry.id)
    ).toEqual(["new"]);
  });

  test("trashed lists only the trash", () => {
    expect(trashedRecordings(items).map((entry) => entry.id)).toEqual([
      "trashed",
    ]);
  });
});

describe("fileInDir", () => {
  test("uses the folder's own separator and no double separator", () => {
    expect(fileInDir(`${ROOT}\\a\\`, "poster.jpg")).toBe(
      `${ROOT}\\a\\poster.jpg`
    );
    expect(fileInDir("/home/me/rec/a/", "poster.jpg")).toBe(
      "/home/me/rec/a/poster.jpg"
    );
  });
});

describe("isProjectDirInside", () => {
  test("accepts a direct child with a plain name only", () => {
    expect(isProjectDirInside(`${ROOT}\\abc-123`, ROOT)).toBe(true);
    expect(isProjectDirInside(`${ROOT.toUpperCase()}/abc-123/`, ROOT)).toBe(
      true
    );
    expect(isProjectDirInside(ROOT, ROOT)).toBe(false);
    expect(isProjectDirInside(`${ROOT}\\a\\b`, ROOT)).toBe(false);
    expect(isProjectDirInside(`${ROOT}\\..`, ROOT)).toBe(false);
    expect(isProjectDirInside(`${ROOT}-other\\abc`, ROOT)).toBe(false);
    expect(isProjectDirInside("C:\\Windows", "")).toBe(false);
  });
});

describe("formatRecordingDuration", () => {
  test("minutes and seconds, hours when needed, never negative", () => {
    expect(formatRecordingDuration(42_000)).toBe("0:42");
    expect(formatRecordingDuration(725_400)).toBe("12:05");
    expect(formatRecordingDuration(3_723_000)).toBe("1:02:03");
    expect(formatRecordingDuration(-5)).toBe("0:00");
    expect(formatRecordingDuration(59_600)).toBe("1:00");
  });
});

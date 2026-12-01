import { describe, expect, test } from "bun:test";
import {
  buildImportedProject,
  fileExtension,
  type ImportOutcome,
  importInTurn,
  isImportableVideo,
  projectNameFromPath,
  splitDroppedFiles,
  unsupportedDropMessage,
} from "@/studio/lib/import-video";
import type { RecordingResult } from "@/studio/lib/native";
import { outputDuration } from "@/studio/lib/timeline";
import { migrateStudioProject } from "@/studio/types";

const RESULT: RecordingResult = {
  projectId: "imp1",
  projectDir: "C:/Users/me/AppData/Roaming/backstage/recordings/imp1",
  display: {
    path: "display.mp4",
    width: 1920,
    height: 1080,
    fps: 30,
    durationMs: 12_500,
    offsetMs: 0,
  },
  cursorPath: "cursor.json",
  capture: {
    mode: "screen",
    rect: { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor: 1,
  },
};

const NOW = new Date(Date.UTC(2026, 10, 30, 2, 0, 0));

describe("projectNameFromPath", () => {
  test("drops the folder and the extension on both separators", () => {
    expect(projectNameFromPath("C:\\Videos\\Launch demo.mp4")).toBe(
      "Launch demo"
    );
    expect(projectNameFromPath("/home/me/clips/talk.final.mov")).toBe(
      "talk.final"
    );
  });

  test("a dot file keeps its name and an empty name gets a fallback", () => {
    expect(projectNameFromPath("/tmp/.hidden")).toBe(".hidden");
    expect(projectNameFromPath("/tmp/   .mp4")).toBe("Imported video");
    expect(projectNameFromPath("")).toBe("Imported video");
  });
});

describe("fileExtension", () => {
  test("is lower case and empty without a dot", () => {
    expect(fileExtension("Clip.MP4")).toBe("mp4");
    expect(fileExtension("C:\\a.b\\noext")).toBe("");
    expect(fileExtension(".bashrc")).toBe("");
  });
});

describe("isImportableVideo", () => {
  test("takes known video extensions and video MIME types only", () => {
    expect(isImportableVideo({ name: "a.MKV" })).toBe(true);
    expect(isImportableVideo({ name: "a.bin", type: "video/quicktime" })).toBe(
      true
    );
    expect(isImportableVideo({ name: "a.png", type: "image/png" })).toBe(false);
    expect(isImportableVideo({ name: "mp4" })).toBe(false);
  });
});

describe("splitDroppedFiles", () => {
  test("keeps the drop order inside each group", () => {
    const files = [
      { name: "one.png", type: "image/png" },
      { name: "two.mp4", type: "" },
      { name: "three.jpg", type: "image/jpeg" },
      { name: "four.webm", type: "video/webm" },
    ];
    const { videos, images, unsupported } = splitDroppedFiles(files);
    expect(videos.map((file) => file.name)).toEqual(["two.mp4", "four.webm"]);
    expect(images.map((file) => file.name)).toEqual(["one.png", "three.jpg"]);
    expect(unsupported).toEqual([]);
  });

  test("files that are neither images nor videos are kept apart", () => {
    const { videos, images, unsupported } = splitDroppedFiles([
      { name: "notes.txt", type: "text/plain" },
      { name: "clip.GIF", type: "image/gif" },
      { name: "report.pdf", type: "application/pdf" },
      { name: "README", type: "" },
    ]);
    expect(videos).toEqual([]);
    expect(images.map((file) => file.name)).toEqual(["clip.GIF"]);
    expect(unsupported.map((file) => file.name)).toEqual([
      "notes.txt",
      "report.pdf",
      "README",
    ]);
  });
});

describe("unsupportedDropMessage", () => {
  test("is null when every file was taken", () => {
    expect(unsupportedDropMessage([])).toBeNull();
  });

  test("names the files, and counts the rest after three", () => {
    expect(unsupportedDropMessage(["a.pdf"])).toBe("a.pdf was not added.");
    expect(unsupportedDropMessage(["a.pdf", "b.txt"])).toBe(
      "a.pdf, b.txt were not added."
    );
    expect(
      unsupportedDropMessage(["a.pdf", "b.txt", "c.doc", "d.zip", "e.exe"])
    ).toBe("a.pdf, b.txt, c.doc and 2 more were not added.");
  });
});

describe("importInTurn", () => {
  test("imports one file after the other and keeps going after a failure", async () => {
    const order: string[] = [];
    let running = 0;
    const outcomes = await importInTurn(["a", "b", "c"], async (name) => {
      running += 1;
      expect(running).toBe(1);
      order.push(name);
      await Promise.resolve();
      running -= 1;
      return name === "b" ? "failed" : "imported";
    });
    expect(order).toEqual(["a", "b", "c"]);
    expect(outcomes).toEqual(["imported", "failed", "imported"]);
  });

  test("stops at the first file that needs the video tools", async () => {
    const seen: string[] = [];
    const outcomes = await importInTurn(
      ["a", "b", "c"],
      (name): Promise<ImportOutcome> => {
        seen.push(name);
        return Promise.resolve(name === "a" ? "tools-missing" : "imported");
      }
    );
    expect(seen).toEqual(["a"]);
    expect(outcomes).toEqual(["tools-missing"]);
  });
});

describe("buildImportedProject", () => {
  test("is an imported project with one clip over the whole video", () => {
    const project = buildImportedProject(RESULT, "Launch demo", NOW);
    expect(project.kind).toBe("imported");
    expect(project.name).toBe("Launch demo");
    expect(project.id).toBe("imp1");
    expect(project.edit.clips).toHaveLength(1);
    expect(outputDuration(project.edit.clips)).toBe(12_500);
    expect(project.createdAt).toBe(NOW.toISOString());
  });

  test("survives the project migration unchanged", () => {
    const project = buildImportedProject(RESULT, "Launch demo", NOW);
    const migrated = migrateStudioProject(JSON.parse(JSON.stringify(project)));
    expect(migrated.kind).toBe("imported");
    expect(migrated.edit.clips).toEqual(project.edit.clips);
  });
});

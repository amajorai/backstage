import { afterEach, describe, expect, test } from "bun:test";
import {
  decodeDataUrl as decode,
  installFakeBrowser,
  sourceImage,
} from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

const fake = await installFakeTauri();
const browser = installFakeBrowser();
const storage = await import("@/lib/thumbnail-storage");

const THUMBS = `${APP_DATA_DIR}/thumbnails`;
const TRASH = `${APP_DATA_DIR}/trash`;

afterEach(() => {
  fake.reset();
  browser.reset();
});

const fileText = (path: string) => fake.readText(path);

describe("saveThumbnail", () => {
  test("keeps the full image at its size and caps the preview at 1920 on the long side", async () => {
    const { previewUrl } = await storage.saveThumbnail(
      "wide",
      sourceImage(4000, 1000)
    );
    expect(fileText(`${THUMBS}/wide/full.webp`)).toBe("4000x1000");
    expect(fileText(`${THUMBS}/wide/preview.webp`)).toBe("1920x480");
    expect(decode(previewUrl)).toBe("1920x480");

    await storage.saveThumbnail("tall", sourceImage(1000, 3000));
    expect(fileText(`${THUMBS}/tall/preview.webp`)).toBe("640x1920");

    await storage.saveThumbnail("small", sourceImage(800, 600));
    expect(fileText(`${THUMBS}/small/preview.webp`)).toBe("800x600");
  });

  test("refuses to store an image the canvas could not encode as WebP", async () => {
    browser.webpSupported = false;
    await expect(
      storage.saveThumbnail("t", sourceImage(10, 10))
    ).rejects.toThrow("Failed to encode image as WebP");
    expect(fake.files.size).toBe(0);
  });

  test("refuses identifiers that could leave the thumbnails folder", async () => {
    for (const id of ["../x", "a/b", "", "a.b"]) {
      await expect(
        storage.saveThumbnail(id, sourceImage(1, 1))
      ).rejects.toThrow("Invalid thumbnail identifier");
    }
  });

  test("regeneratePreviewFromFull rebuilds the preview, or returns null without a full image", async () => {
    fake.writeText(`${THUMBS}/t/full.webp`, "3000x2000");
    expect(decode(await storage.regeneratePreviewFromFull("t"))).toBe(
      "1920x1280"
    );
    expect(fileText(`${THUMBS}/t/preview.webp`)).toBe("1920x1280");
    // A full image that cannot be decoded fails cleanly.
    fake.writeText(`${THUMBS}/bad/full.webp`, "garbage");
    expect(await storage.regeneratePreviewFromFull("bad")).toBeNull();
    expect(await storage.regeneratePreviewFromFull("missing")).toBeNull();
  });
});

describe("loading images", () => {
  test("preview and full image load as WebP data URLs, missing ones as null", async () => {
    fake.writeText(`${THUMBS}/t/preview.webp`, "pv");
    fake.writeText(`${THUMBS}/t/full.webp`, "fl");
    expect(await storage.loadPreview("t")).toBe(
      `data:image/webp;base64,${btoa("pv")}`
    );
    expect(await storage.loadFullImage("t")).toBe(
      `data:image/webp;base64,${btoa("fl")}`
    );
    expect(await storage.loadPreview("none")).toBeNull();
    expect(await storage.loadFullImage("none")).toBeNull();
    expect(await storage.thumbnailFilesExist("t")).toBe(true);
    expect(await storage.thumbnailFilesExist("none")).toBe(false);
    expect(await storage.thumbnailFilesExist("../t")).toBe(false);
  });

  test("a read error loads as null instead of throwing", async () => {
    fake.writeText(`${THUMBS}/t/preview.webp`, "pv");
    fake.fsFault = (operation) => {
      if (operation === "readFile") {
        throw new Error("locked");
      }
    };
    expect(await storage.loadPreview("t")).toBeNull();
  });
});

describe("layer data", () => {
  test("round-trips through a versioned file", async () => {
    const layers = [{ id: "l1", type: "text" }, { id: "l2" }];
    await storage.saveLayerData("t", layers);
    expect(JSON.parse(fileText(`${THUMBS}/t/layers.json`))).toEqual({
      schemaVersion: 1,
      layers,
    });
    expect(await storage.loadLayerData("t")).toEqual(layers);
  });

  test("reads both old formats: a bare array and an object without schemaVersion", async () => {
    fake.writeText(`${THUMBS}/a/layers.json`, JSON.stringify([{ id: "x" }]));
    fake.writeText(
      `${THUMBS}/b/layers.json`,
      JSON.stringify({ layers: [{ id: "y" }] })
    );
    expect(await storage.loadLayerData("a")).toEqual([{ id: "x" }]);
    expect(await storage.loadLayerData("b")).toEqual([{ id: "y" }]);
  });

  test("missing or corrupt layer files load as null", async () => {
    expect(await storage.loadLayerData("none")).toBeNull();
    fake.writeText(`${THUMBS}/c/layers.json`, "{");
    expect(await storage.loadLayerData("c")).toBeNull();
  });

  test("for the editor a damaged file is an error, and only a missing one is null", async () => {
    expect(await storage.readLayerData("none")).toBeNull();
    for (const damaged of ["", "{", '{"schemaVersion":1}', "null"]) {
      fake.writeText(`${THUMBS}/c/layers.json`, damaged);
      await expect(storage.readLayerData("c")).rejects.toThrow();
    }
  });
});

describe("a save that stops halfway", () => {
  test("a failed write leaves the saved layers as they were", async () => {
    await storage.saveLayerData("t", [{ id: "old" }]);
    // The disk is full after the first bytes: the target of the write is cut.
    fake.fsFault = (operation, path) => {
      if (operation === "writeFile") {
        fake.writeText(path, "{");
        throw new Error("disk full");
      }
    };
    await expect(storage.saveLayerData("t", [{ id: "new" }])).rejects.toThrow(
      "disk full"
    );
    expect(await storage.loadLayerData("t")).toEqual([{ id: "old" }]);
    // The half-written file does not stay behind.
    expect([...fake.files.keys()]).toEqual([`${THUMBS}/t/layers.json`]);
  });

  test("a failed write leaves the saved picture as it was", async () => {
    await storage.saveThumbnail("t", sourceImage(800, 600));
    fake.fsFault = (operation, path) => {
      if (operation === "writeFile") {
        fake.writeText(path, "half");
        throw new Error("disk full");
      }
    };
    await expect(
      storage.saveThumbnail("t", sourceImage(400, 300))
    ).rejects.toThrow("disk full");
    expect(fileText(`${THUMBS}/t/full.webp`)).toBe("800x600");
    expect(fileText(`${THUMBS}/t/preview.webp`)).toBe("800x600");
  });
});

describe("trash", () => {
  test("move to trash, preview from trash, restore, all keep the files intact", async () => {
    fake.writeText(`${THUMBS}/t/full.webp`, "fl");
    fake.writeText(`${THUMBS}/t/preview.webp`, "pv");
    fake.writeText(`${THUMBS}/other/full.webp`, "o");

    await storage.moveFilesToTrash("t");
    expect(fake.dirs.has(`${THUMBS}/t`)).toBe(false);
    expect(fileText(`${TRASH}/t/full.webp`)).toBe("fl");
    expect(await storage.loadTrashPreview("t")).toBe(
      `data:image/webp;base64,${btoa("pv")}`
    );
    expect(await storage.loadPreview("t")).toBeNull();

    await storage.restoreFilesFromTrash("t");
    expect(fake.dirs.has(`${TRASH}/t`)).toBe(false);
    expect(fileText(`${THUMBS}/t/preview.webp`)).toBe("pv");
    expect(fileText(`${THUMBS}/other/full.webp`)).toBe("o");
  });

  test("moving or restoring something that is not there changes nothing", async () => {
    await storage.moveFilesToTrash("ghost");
    await storage.restoreFilesFromTrash("ghost");
    expect(fake.files.size).toBe(0);
    expect(await storage.loadTrashPreview("ghost")).toBeNull();
  });

  test("permanent delete removes only that trashed item", async () => {
    fake.writeText(`${TRASH}/a/full.webp`, "a");
    fake.writeText(`${TRASH}/b/full.webp`, "b");
    await storage.deleteFromTrash("a");
    await storage.deleteFromTrash("never");
    expect(fake.dirs.has(`${TRASH}/a`)).toBe(false);
    expect(fileText(`${TRASH}/b/full.webp`)).toBe("b");
  });

  test("deleteThumbnailFiles removes the whole thumbnail folder", async () => {
    fake.writeText(`${THUMBS}/t/full.webp`, "fl");
    fake.writeText(`${THUMBS}/t/layers.json`, "[]");
    await storage.deleteThumbnailFiles("t");
    expect(fake.dirs.has(`${THUMBS}/t`)).toBe(false);
    expect(fake.files.size).toBe(0);
  });
});

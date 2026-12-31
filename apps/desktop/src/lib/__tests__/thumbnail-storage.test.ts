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

/**
 * Runs `work` with a canvas that cannot write WebP, as in the macOS webview:
 * asked for WebP it answers with a PNG. `alpha` is that of every pixel. With
 * `encodes` false it can write nothing, as a canvas over the size limit.
 */
const withoutWebp = async (
  alpha: number,
  work: () => Promise<void>,
  encodes = true
) => {
  const { createElement } = document;
  document.createElement = (() => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => undefined,
        getImageData: () => ({ data: [0, 0, 0, alpha] }),
      }),
      toDataURL: (type: string): string => {
        const written = type === "image/jpeg" ? type : "image/png";
        const size = `${canvas.width}x${canvas.height}`;
        return encodes ? `data:${written};base64,${btoa(size)}` : "data:,";
      },
    };
    return canvas;
  }) as never;
  try {
    await work();
  } finally {
    document.createElement = createElement;
  }
};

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

  // Regression: the macOS webview has no WebP encoder, so every save threw.
  test("without a WebP encoder an opaque image is stored as JPEG, a transparent one as PNG", async () => {
    await withoutWebp(255, async () => {
      const { previewUrl } = await storage.saveThumbnail(
        "opaque",
        sourceImage(4000, 1000)
      );
      expect(previewUrl).toBe(`data:image/jpeg;base64,${btoa("1920x480")}`);
      expect(fileText(`${THUMBS}/opaque/full.webp`)).toBe("4000x1000");
    });
    await withoutWebp(128, async () => {
      const { previewUrl } = await storage.saveThumbnail(
        "clear",
        sourceImage(10, 10)
      );
      expect(previewUrl).toBe(`data:image/png;base64,${btoa("10x10")}`);
    });
  });

  test("refuses to store an image the canvas could not encode at all", async () => {
    await withoutWebp(
      255,
      async () => {
        await expect(
          storage.saveThumbnail("t", sourceImage(10, 10))
        ).rejects.toThrow("Failed to encode image");
      },
      false
    );
    expect(fake.files.size).toBe(0);
  });

  test("a damaged image is refused and leaves no folder behind", async () => {
    await expect(
      storage.saveThumbnail("t", "data:image/png;base64,AAAA")
    ).rejects.toThrow("Failed to load image data URL");
    expect(fake.files.size).toBe(0);
    expect([...fake.dirs]).not.toContain(`${THUMBS}/t`);
  });

  test("a new picture that cannot be written leaves no folder behind", async () => {
    fake.fsFault = (operation, path) => {
      if (operation === "writeFile" && path.includes("preview.webp")) {
        throw new Error("disk full");
      }
    };
    await expect(
      storage.saveThumbnail("t", sourceImage(800, 600))
    ).rejects.toThrow("disk full");
    expect(fake.files.size).toBe(0);
    expect([...fake.dirs]).not.toContain(`${THUMBS}/t`);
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

  test("a file that holds JPEG or PNG is labelled as what it is", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    fake.files.set(`${THUMBS}/t/preview.webp`, jpeg);
    fake.files.set(`${THUMBS}/t/full.webp`, png);
    expect(await storage.loadPreview("t")).toStartWith("data:image/jpeg;");
    expect(await storage.loadFullImage("t")).toStartWith("data:image/png;");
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
    await storage.saveLayerData("t", layers, { savedAt: 1234 });
    expect(JSON.parse(fileText(`${THUMBS}/t/layers.json`))).toEqual({
      schemaVersion: 1,
      savedAt: 1234,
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

describe("guides in the layer file", () => {
  test("are written with the layers and read back", async () => {
    const userGuides = { h: [10], v: [20, 30] };
    await storage.saveLayerData("t", [{ id: "a" }], { userGuides });
    expect(await storage.readLayerFile("t")).toEqual({
      layers: [{ id: "a" }],
      userGuides,
    });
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

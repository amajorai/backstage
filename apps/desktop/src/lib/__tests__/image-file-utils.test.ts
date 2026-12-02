import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";
import { installFakeFileReader } from "@/test-support/fake-file-reader";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const reader = installFakeFileReader();

// The file dialog: the Tauri fake has none, so this file answers `open` itself
// while it runs and hands calls back to the earlier module afterwards.
let picked: string | string[] | null = null;
const dialogCalls: unknown[] = [];
let active = true;
const earlierDialog = await import("@tauri-apps/plugin-dialog");
const earlierOpen = earlierDialog.open;
mock.module("@tauri-apps/plugin-dialog", () => ({
  ...earlierDialog,
  open: (options: unknown) => {
    if (!active) {
      return earlierOpen(options as never);
    }
    dialogCalls.push(options);
    return Promise.resolve(picked);
  },
}));
afterAll(() => {
  active = false;
});

const {
  IMAGE_EXTENSIONS,
  fileToDataUrl,
  getFileNameFromPath,
  loadDroppedImageFiles,
  openAndLoadImages,
} = await import("@/lib/image-file-utils");

afterEach(() => {
  fake.reset();
  picked = null;
  dialogCalls.length = 0;
});

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><text>Ä &amp; #</text></svg>';
const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SVG)}`;
const base64 = (text: string) => Buffer.from(text).toString("base64");

describe("getFileNameFromPath", () => {
  test("the last part of a Windows or POSIX path", () => {
    expect(getFileNameFromPath("C:\\Users\\me\\Pictures\\cat.png")).toBe("cat.png");
    expect(getFileNameFromPath("/home/me/dog.webp")).toBe("dog.webp");
    expect(getFileNameFromPath("plain.gif")).toBe("plain.gif");
    expect(getFileNameFromPath("/trailing/")).toBe("Image");
  });
});

describe("fileToDataUrl", () => {
  test("bytes with their type, or none", async () => {
    const bytes = new TextEncoder().encode("png");
    expect(await fileToDataUrl(bytes, "image/png")).toBe(
      `data:image/png;base64,${base64("png")}`
    );
    expect(await fileToDataUrl(bytes)).toBe(
      `data:application/octet-stream;base64,${base64("png")}`
    );
  });
});

describe("loadDroppedImageFiles", () => {
  test("keeps images in order, reads SVG as text and skips the rest", async () => {
    const files = [
      new File(["jpg"], "photo.JPG", { type: "image/jpeg" }),
      new File(["notes"], "notes.txt", { type: "text/plain" }),
      new File([SVG], "logo.svg", { type: "image/svg+xml" }),
      new File(["noext"], "README"),
    ];

    expect(await loadDroppedImageFiles(files)).toEqual([
      {
        dataUrl: `data:image/jpeg;base64,${base64("jpg")}`,
        fileName: "photo.JPG",
        kind: "raster",
      },
      { dataUrl: svgDataUrl, fileName: "logo.svg", kind: "svg", svgString: SVG },
    ]);
  });

  test("a file that cannot be read is skipped", async () => {
    reader.failNext = true;
    const files = [
      new File(["a"], "broken.png", { type: "image/png" }),
      new File(["b"], "fine.png", { type: "image/png" }),
    ];
    const loaded = await loadDroppedImageFiles(files);
    expect(loaded.map((f) => f.fileName)).toEqual(["fine.png"]);
  });
});

describe("openAndLoadImages", () => {
  test("offers every image type and loads the picked files", async () => {
    fake.writeText("/pics/a.png", "png bytes");
    fake.writeText("/pics/b.svg", SVG);
    picked = ["/pics/a.png", "/pics/b.svg", "/pics/missing.webp"];

    const loaded = await openAndLoadImages();

    expect(dialogCalls).toEqual([
      {
        multiple: true,
        filters: [{ name: "Images", extensions: IMAGE_EXTENSIONS }],
      },
    ]);
    expect(loaded).toEqual([
      {
        dataUrl: `data:image/png;base64,${base64("png bytes")}`,
        fileName: "a.png",
        kind: "raster",
      },
      { dataUrl: svgDataUrl, fileName: "b.svg", kind: "svg", svgString: SVG },
    ]);
  });

  test("one picked path works like a list of one", async () => {
    fake.writeText("/pics/c.jpeg", "jpeg");
    picked = "/pics/c.jpeg";
    const loaded = await openAndLoadImages();
    expect(loaded.map((f) => f.dataUrl)).toEqual([
      `data:image/jpeg;base64,${base64("jpeg")}`,
    ]);
  });

  test("a cancelled dialog loads nothing", async () => {
    picked = null;
    expect(await openAndLoadImages()).toEqual([]);
  });
});

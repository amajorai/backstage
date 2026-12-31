// Exports into a picked folder: which files they write, at which size, and
// that they never replace a file that is there.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { installFakeBrowser, sourceImage } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { until } from "@/test-support/until";

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes. Its messages are not shown here.
const { toast } = await import("@yusufceng1z/ding-react");
const { dismiss, error, loading, success } = toast;
const messages: string[] = [];
Object.assign(toast, {
  dismiss: () => undefined,
  error: (title: string, options?: { description?: unknown }) => {
    messages.push(`${title}: ${options?.description}`);
    return "toast-1";
  },
  loading: () => "toast-1",
  success: (title: string) => {
    messages.push(title);
    return "toast-1";
  },
});
afterAll(() => {
  Object.assign(toast, { dismiss, error, loading, success });
});

const browser = installFakeBrowser();
browser.storage.set("previewMigrationV3", "1");
const fake = await installFakeTauri();

// What an export needs and the fake browser leaves out. A file holds the size
// of its canvas and the sizes of the pictures drawn on it: "300x200: 30x20".
class SizedImage extends Image {
  override get naturalHeight() {
    return this.height;
  }
  override get naturalWidth() {
    return this.width;
  }
}
const createCanvas = () => {
  const drawn: string[] = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    toBlob: (done: (blob: Blob) => void, type: string) => {
      const text = `${canvas.width}x${canvas.height}: ${drawn.join(" ")}`;
      done(new Blob([text], { type }));
    },
  };
  const calls = {
    drawImage: (source: { height: number; width: number }) => {
      drawn.push(`${source.width}x${source.height}`);
    },
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
    }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
  const context = new Proxy(calls, {
    get: (target, name) =>
      name in target ? Reflect.get(target, name) : () => undefined,
    set: () => true,
  });
  return canvas;
};
Object.assign(globalThis, { Image: SizedImage });
Object.assign(document, { createElement: createCanvas });

const { useGalleryStore } = await import("@/stores/use-gallery-store");
await useGalleryStore.getState().loadFromDb();
await until(() => useGalleryStore.getState().isLoaded, "gallery start up");
const { NEW_LAYER } = await import("@/stores/editor-store/page-layers");
const { exportAnimatedPages } = await import("@/lib/export-animated");
const { exportPages } = await import("@/lib/export-pages");
const { exportThumbnails } = await import("@/lib/export-thumbnails");

/** A page with one picture on it, `size` pixels wide and high. */
const pageWith = (size: number) => ({
  id: `page-${size}`,
  layers: [
    {
      ...NEW_LAYER,
      id: `picture-${size}`,
      type: "image" as const,
      name: "Image",
      dataUrl: sourceImage(size, size),
      width: size,
      height: size,
      cornerRadius: 0,
    },
  ],
});
type SavedPage = ReturnType<typeof pageWith>;

const pictures = new Map<string, string>();
const designs = new Map<string, SavedPage[]>();
const { loadFullImageForId, loadLayerDataForId } = useGalleryStore.getState();
useGalleryStore.setState({
  loadFullImageForId: (id) => Promise.resolve(pictures.get(id) ?? null),
  loadLayerDataForId: (id) => Promise.resolve(designs.get(id) ?? null),
});
afterAll(() => {
  useGalleryStore.setState({ loadFullImageForId, loadLayerDataForId });
});

/** An imported picture: `addThumbnail` saves no canvas size and no layers. */
const picture = (name: string, width = 40, height = 30) => {
  const id = `picture-${pictures.size}`;
  pictures.set(id, sourceImage(width, height));
  return { id, name, createdAt: 1, updatedAt: 1 };
};
/** A saved design of 300 x 200 with one picture on each page. */
const design = (name: string, pageSizes: number[]) => {
  const id = `design-${designs.size}`;
  designs.set(id, pageSizes.map(pageWith));
  return {
    id,
    name,
    createdAt: 1,
    updatedAt: 1,
    canvasWidth: 300,
    canvasHeight: 200,
  };
};

const files = () =>
  Object.fromEntries(
    [...fake.files.keys()]
      .filter((path) => path.startsWith("/out/"))
      .sort()
      .map((path) => [path.slice("/out/".length), fake.readText(path)])
  );

beforeEach(() => {
  messages.length = 0;
  pictures.clear();
  designs.clear();
  fake.files.clear();
  fake.fsFault = null;
  fake.dirs.add("/out");
  fake.commands.delete("write_export");
  fake.commands.set("pick_folder", () => "/out");
});

const exportImages = (
  thumbnails: ReturnType<typeof picture>[],
  signal = new AbortController().signal
) =>
  exportThumbnails({
    dims: null,
    fallbackSize: { width: 1920, height: 1080 },
    format: "png",
    pixelRatio: 1,
    quality: 0.9,
    signal,
    thumbnails,
    transparentBackground: false,
    watermark: false,
  });

describe("export of several images", () => {
  test("a picture that was never opened keeps its own size", async () => {
    const images = [
      design("Design", [20]),
      picture("Portrait", 480, 640),
      picture("Landscape", 800, 600),
    ];
    expect(await exportImages(images)).toBe(true);
    expect(files()).toEqual({
      "Design.png": "300x200: 20x20",
      "Landscape.png": "800x600: 800x600",
      "Portrait.png": "480x640: 480x640",
    });
  });

  test("every page of every design gets a file", async () => {
    const images = [
      design("Deck", [10, 20, 30]),
      design("Cover", [40]),
      picture("Photo", 50, 60),
    ];
    expect(await exportImages(images)).toBe(true);
    expect(files()).toEqual({
      "Cover.png": "300x200: 40x40",
      "Deck_page_01.png": "300x200: 10x10",
      "Deck_page_02.png": "300x200: 20x20",
      "Deck_page_03.png": "300x200: 30x30",
      "Photo.png": "50x60: 50x60",
    });
    expect(messages).toEqual(["Exported 5 files"]);
  });

  test("a cancel stops between the pages of a design", async () => {
    const stop = new AbortController();
    fake.fsFault = (operation) => {
      if (operation === "writeFile") {
        stop.abort();
      }
    };
    const images = [design("Deck", [10, 20]), picture("Photo")];
    expect(await exportImages(images, stop.signal)).toBe(false);
    expect(Object.keys(files())).toEqual(["Deck_page_01.png"]);
  });

  test("files in the folder stay, the new ones get a free name", async () => {
    fake.writeText("/out/Photo.png", "mine");
    fake.writeText("/out/Deck_page_02.png", "mine");
    const images = [
      picture("Photo"),
      picture("Photo"),
      picture("Other"),
      design("Deck", [10, 20]),
    ];
    expect(await exportImages(images)).toBe(true);
    expect(files()).toEqual({
      // The pages of one design stay together under one name
      "Deck (2)_page_01.png": "300x200: 10x10",
      "Deck (2)_page_02.png": "300x200: 20x20",
      "Deck_page_02.png": "mine",
      "Other.png": "40x30: 40x30",
      "Photo (2).png": "40x30: 40x30",
      "Photo (3).png": "40x30: 40x30",
      "Photo.png": "mine",
    });
  });

  test("a file that comes into the folder meanwhile is not replaced", async () => {
    fake.fsFault = (operation, path) => {
      if (operation === "writeFile") {
        fake.writeText(path, "mine");
      }
    };
    expect(await exportImages([picture("Photo"), picture("Other")])).toBe(
      false
    );
    expect(files()).toEqual({ "Photo.png": "mine" });
    expect(messages).toEqual(["Export failed: File exists: /out/Photo.png"]);
  });
});

describe("export of the pages of a design", () => {
  const size = { width: 4, height: 2 };
  const job = (pageIndices: number[]) => ({
    dims: size,
    name: "Deck",
    pageIndices,
    pages: [pageWith(10), pageWith(20)],
    signal: new AbortController().signal,
    sourceSize: size,
    watermark: false,
  });
  const exportPictures = (pageIndices: number[]) => {
    const options = job(pageIndices);
    return exportPages({
      ...options,
      format: "png",
      layersOf: (pageIndex) => options.pages[pageIndex].layers,
      pixelRatio: 1,
      quality: 0.9,
      transparentBackground: false,
      upscale: null,
    });
  };
  const exportGifs = (pageIndices: number[]) =>
    exportAnimatedPages({ ...job(pageIndices), format: "gif", fps: 1 });

  test("one page in the folder moves the whole set to a free name", async () => {
    fake.writeText("/out/Deck_page_02.png", "mine");
    expect(await exportPictures([0, 1])).toBe(true);
    const second = {
      "Deck (2)_page_01.png": "4x2: 10x10",
      "Deck (2)_page_02.png": "4x2: 20x20",
      "Deck_page_02.png": "mine",
    };
    expect(files()).toEqual(second);
    expect(await exportPictures([0, 1])).toBe(true);
    expect(files()).toEqual({
      ...second,
      "Deck (3)_page_01.png": "4x2: 10x10",
      "Deck (3)_page_02.png": "4x2: 20x20",
    });
  });

  test("GIF files do not replace a file either", async () => {
    fake.writeText("/out/Deck_page_01.gif", "mine");
    expect(await exportGifs([0, 1])).toBe(true);
    expect(Object.keys(files())).toEqual([
      "Deck (2)_page_01.gif",
      "Deck (2)_page_02.gif",
      "Deck_page_01.gif",
    ]);
    expect(files()["Deck_page_01.gif"]).toBe("mine");
  });

  test("a file named in the save dialog is replaced: the system asked", async () => {
    fake.commands.set("plugin:dialog|save", () => "/out/Mine.png");
    fake.writeText("/out/Mine.png", "old");
    expect(await exportPictures([1])).toBe(true);
    expect(files()).toEqual({ "Mine.png": "4x2: 20x20" });
  });

  test("a failed export leaves the file that was there", async () => {
    // The app puts the file in place only when it is complete
    // (`export_write.rs`). A write by the page empties the old file first.
    const byThePage: string[] = [];
    fake.commands.set("write_export", () => {
      throw new Error("The disk is full.");
    });
    fake.fsFault = (operation, path) => {
      if (operation === "writeFile") {
        byThePage.push(path);
      }
    };
    fake.writeText("/out/Mine.png", "old");
    fake.commands.set("plugin:dialog|save", () => "/out/Mine.png");
    expect(await exportPictures([1])).toBe(false);
    expect(await exportGifs([1])).toBe(false);
    expect(await exportPictures([0, 1])).toBe(false);
    expect(await exportImages([picture("Photo")])).toBe(false);
    expect(byThePage).toEqual([]);
    expect(files()).toEqual({ "Mine.png": "old" });
  });
});

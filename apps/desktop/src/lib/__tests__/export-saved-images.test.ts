import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { installFakeBrowser, sourceImage } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { until } from "@/test-support/until";

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes. Its messages are not shown here.
const { toast } = await import("@yusufceng1z/ding-react");
const { dismiss, error, loading, success } = toast;
const errors: string[] = [];
const dismissed: (string | undefined)[] = [];
Object.assign(toast, {
  dismiss: (id?: string) => {
    dismissed.push(id);
  },
  error: (title: string, options?: { description?: unknown }) => {
    errors.push(`${title}: ${options?.description}`);
    return "toast-1";
  },
  loading: () => "toast-1",
  success: () => "toast-1",
});
afterAll(() => {
  Object.assign(toast, { dismiss, error, loading, success });
});

const browser = installFakeBrowser();
browser.storage.set("previewMigrationV3", "1");
const fake = await installFakeTauri();

// The fake browser leaves out what an export needs: the natural size of a
// picture, and a canvas that can be drawn on and saved. It takes its own
// `Image` and `document` back after this file.
class SizedImage extends Image {
  override get naturalHeight() {
    return this.height;
  }
  override get naturalWidth() {
    return this.width;
  }
}
const context = new Proxy(
  { getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) },
  {
    get: (target, name) =>
      name in target ? Reflect.get(target, name) : () => undefined,
    set: () => true,
  }
);
Object.assign(globalThis, { Image: SizedImage });
Object.assign(document, {
  createElement: () => ({
    getContext: () => context,
    // Like the web view of a Mac: a format it cannot write comes as a PNG.
    toBlob: (done: (blob: Blob) => void, mime: string) =>
      done(
        new Blob(["picture"], {
          type: mime === "image/webp" ? "image/png" : mime,
        })
      ),
  }),
});

const { useGalleryStore } = await import("@/stores/use-gallery-store");
await useGalleryStore.getState().loadFromDb();
await until(() => useGalleryStore.getState().isLoaded, "gallery start up");
const { readSaved } = await import("@/lib/export-source");
const { exportThumbnails } = await import("@/lib/export-thumbnails");
const { clearExportFailure } = await import("@/lib/export-failure");

const { loadFullImageForId, loadLayerDataForId } = useGalleryStore.getState();
useGalleryStore.setState({
  loadFullImageForId: () => Promise.resolve(sourceImage(640, 480)),
  loadLayerDataForId: () => Promise.resolve(null),
});
afterAll(() => {
  useGalleryStore.setState({ loadFullImageForId, loadLayerDataForId });
});

const image = (id: string, name: string) => ({
  id,
  name,
  createdAt: 1,
  updatedAt: 1,
});

describe("an image without saved layers", () => {
  test("exports as one page that holds its picture at its own size", async () => {
    // Before, it had no pages and the Export button did nothing
    const source = await readSaved(image("a", "Dropped"));
    expect(source.size).toEqual({ width: 640, height: 480 });
    expect(source.startPageIndex).toBe(0);
    expect(source.pages).toHaveLength(1);
    expect(source.pages[0].layers).toMatchObject([
      {
        type: "image",
        dataUrl: sourceImage(640, 480),
        visible: true,
        x: 0,
        y: 0,
        width: 640,
        height: 480,
      },
    ]);
  });
});

describe("export of several images", () => {
  beforeEach(() => {
    fake.files.clear();
    fake.fsFault = null;
    fake.dirs.add("/out");
    fake.commands.set("pick_folder", () => "/out");
  });

  const run = (
    names: string[],
    signal: AbortSignal,
    format: "png" | "webp" = "png"
  ) =>
    exportThumbnails({
      dims: null,
      fallbackSize: { width: 1920, height: 1080 },
      format,
      pixelRatio: 1,
      quality: 0.9,
      signal,
      thumbnails: names.map((name, i) => image(String(i), name)),
      transparentBackground: false,
      watermark: false,
    });
  const exported = () =>
    [...fake.files.keys()].filter((path) => path.startsWith("/out/")).sort();

  test("images with the same name do not replace each other", async () => {
    const names = ["AI Generated", "AI Generated"];
    expect(await run(names, new AbortController().signal)).toBe(true);
    expect(exported()).toEqual([
      "/out/AI Generated (2).png",
      "/out/AI Generated.png",
    ]);
  });

  test("a cancel stops it after the file that is being written", async () => {
    const stop = new AbortController();
    fake.fsFault = (operation) => {
      if (operation === "writeFile") {
        stop.abort();
      }
    };
    expect(await run(["One", "Two", "Three"], stop.signal)).toBe(false);
    expect(exported()).toEqual(["/out/One.png"]);
  });

  test("a format the web view cannot write is refused, not misnamed", async () => {
    errors.length = 0;
    expect(await run(["One"], new AbortController().signal, "webp")).toBe(
      false
    );
    expect(exported()).toEqual([]);
    expect(errors).toEqual([
      "Export failed: WebP cannot be written here. Choose PNG or JPEG.",
    ]);
    // The next format or export takes this message away, and only this one
    dismissed.length = 0;
    clearExportFailure();
    clearExportFailure();
    expect(dismissed).toEqual(["toast-1"]);
  });
});

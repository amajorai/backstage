import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { decodeDataUrl, installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";
import { until } from "@/test-support/until";

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes. The gallery loads while it is imported: the
// fakes go in before it, and its preview migration is marked as done.
const { toast } = await import("@yusufceng1z/ding-react");
const browser = installFakeBrowser();
browser.storage.set("previewMigrationV3", "1");
const fake = await installFakeTauri();
const { useGalleryStore } = await import("@/stores/use-gallery-store");
await useGalleryStore.getState().loadFromDb();
await until(() => useGalleryStore.getState().isLoaded, "gallery start up");
const { rebuildMissingPreviews } = await import(
  "@/components/settings/rebuild-previews"
);

const THUMBS = `${APP_DATA_DIR}/thumbnails`;
const blank = useGalleryStore.getState();
const { error: showError, success: showSuccess } = toast;
const shown: { kind: string; title: string; description?: unknown }[] = [];

beforeEach(() => {
  shown.length = 0;
  toast.error = (title: string, options?: object) => {
    shown.push({ kind: "error", title, ...options });
    return "toast-1";
  };
  toast.success = (title: string, options?: object) => {
    shown.push({ kind: "success", title, ...options });
    return "toast-1";
  };
});

afterEach(() => {
  useGalleryStore.setState(blank, true);
  fake.reset();
});

afterAll(() => {
  toast.error = showError;
  toast.success = showSuccess;
});

/** Projects in the gallery; only those in `withPicture` have a full picture. */
const gallery = (ids: string[], withPicture: string[]) => {
  for (const id of withPicture) {
    fake.writeText(`${THUMBS}/${id}/full.webp`, "800x600");
  }
  useGalleryStore.setState({
    thumbnails: ids.map((id) => ({ id, name: id })) as never,
    previewCache: new Map(),
  });
};

const cached = (id: string) =>
  decodeDataUrl(useGalleryStore.getState().previewCache.get(id) ?? null);

describe("Regenerate Previews", () => {
  test("a preview that could not be made is not counted as made", async () => {
    gallery(["a", "lost"], ["a"]);
    await rebuildMissingPreviews(() => undefined);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({
      kind: "error",
      title: "Could not regenerate 1 preview",
    });
    expect(shown[0]?.description).toContain("Regenerated 1 preview.");
    expect(cached("a")).toBe("800x600");
    expect(cached("lost")).toBeNull();
  });

  test("when none can be made, no success is shown", async () => {
    gallery(["x", "y"], []);
    await rebuildMissingPreviews(() => undefined);
    expect(shown.map((entry) => [entry.kind, entry.title])).toEqual([
      ["error", "Could not regenerate 2 previews"],
    ]);
    expect(shown[0]?.description).not.toContain("Regenerated");
  });

  test("when all are made, it says how many and counts up on the way", async () => {
    gallery(["a", "b"], ["a", "b"]);
    const progress: string[] = [];
    await rebuildMissingPreviews((text) => progress.push(text));
    expect(progress).toEqual(["0/2", "1/2"]);
    expect(shown).toEqual([
      { kind: "success", title: "Regenerated 2 previews" },
    ]);
  });
});

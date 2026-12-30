import { afterAll, afterEach, expect, test } from "bun:test";
import { installFakeBrowser, sourceImage } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";

const { toast } = await import("@yusufceng1z/ding-react");
const showError = toast.error;
const toasts: { title: string; description?: unknown; duration?: number }[] =
  [];
toast.error = (title: string, options?: object) => {
  toasts.push({ title, ...options });
  return "toast-1";
};
afterAll(() => {
  toast.error = showError;
});
const browser = installFakeBrowser();
const fake = await installFakeTauri();
const { closeDb } = await import("@/lib/db");
const { startGallery, useGalleryStore } = await import(
  "@/stores/use-gallery-store"
);
const { reportLibraryProblem } = await import("@/hooks/use-library-problem");
await startGallery();

const resetAll = async () => {
  useGalleryStore.setState({
    thumbnails: [],
    previewCache: new Map(),
    dbError: null,
  });
  toasts.length = 0;
  await closeDb();
  fake.reset();
  browser.reset();
};
await resetAll();
afterEach(resetAll);

// Regression: the reason was stored and shown nowhere, so a picture that was
// in no table looked saved until the next start.
test("a picture that could not be stored gives a message that stays", async () => {
  fake.sqlFault = (query) => {
    if (query.startsWith("INSERT")) {
      throw new Error("database is locked");
    }
  };
  await useGalleryStore.getState().addThumbnail(sourceImage(10, 10), "Lost");
  reportLibraryProblem(useGalleryStore.getState().dbError);
  expect(toasts).toHaveLength(1);
  expect(toasts[0]?.title).toBe("Your library could not be read or saved");
  expect(String(toasts[0]?.description)).toContain("database is locked");
  expect(toasts[0]?.duration).toBe(0);
});

test("says nothing while all is well", () => {
  reportLibraryProblem(useGalleryStore.getState().dbError);
  expect(toasts).toEqual([]);
});

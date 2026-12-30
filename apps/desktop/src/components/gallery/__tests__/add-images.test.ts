import { afterEach, expect, test } from "bun:test";
import { installFakeBrowser, sourceImage } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";

const browser = installFakeBrowser();
const fake = await installFakeTauri();
const { closeDb } = await import("@/lib/db");
const { startGallery, useGalleryStore } = await import(
  "@/stores/use-gallery-store"
);
const { addImages } = await import("@/components/gallery/add-images");
await startGallery();

const resetAll = async () => {
  useGalleryStore.setState({
    thumbnails: [],
    previewCache: new Map(),
    dbError: null,
  });
  await closeDb();
  fake.reset();
  browser.reset();
};
await resetAll();
afterEach(resetAll);

// Regression: the first damaged image of a drop stopped every one after it,
// and nothing said so.
test("a damaged or unreadable image is named and the others are still added", async () => {
  const result = await addImages([
    { name: "first.png", load: () => sourceImage(10, 10) },
    { name: "damaged.png", load: () => "data:image/png;base64,AAAA" },
    { name: "gone.png", load: () => Promise.reject(new Error("unplugged")) },
    { name: "last.png", load: () => sourceImage(20, 20) },
  ]);
  expect(result).toEqual({ added: 2, failed: ["damaged.png", "gone.png"] });
  expect(useGalleryStore.getState().thumbnails.map((t) => t.name)).toEqual([
    "last.png",
    "first.png",
  ]);
});

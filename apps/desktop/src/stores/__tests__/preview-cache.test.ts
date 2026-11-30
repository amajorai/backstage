import { describe, expect, test } from "bun:test";
import {
  createPreviewLoader,
  type PreviewCache,
  removeItemsAndPreviews,
  withPreview,
} from "@/stores/preview-cache";
import { toProjectMeta } from "@/stores/project-meta";

describe("removeItemsAndPreviews", () => {
  test("drops the ids from the list and the cache", () => {
    const state = {
      items: [{ id: "a" }, { id: "b" }, { id: "c" }],
      previewCache: new Map([
        ["a", "url-a"],
        ["c", "url-c"],
      ]),
    };
    const patch = removeItemsAndPreviews(state, "items", ["a", "b"]);
    expect(patch.items).toEqual([{ id: "c" }]);
    expect([...patch.previewCache]).toEqual([["c", "url-c"]]);
    // The input state is left alone.
    expect(state.previewCache.size).toBe(2);
  });
});

describe("withPreview", () => {
  test("returns a new map with the entry", () => {
    const cache: PreviewCache = new Map();
    const next = withPreview(cache, "a", "url");
    expect(next.get("a")).toBe("url");
    expect(cache.size).toBe(0);
  });
});

describe("createPreviewLoader", () => {
  function setup(load: (id: string) => Promise<string | null>) {
    let state = { previewCache: new Map([["cached", "url-cached"]]) };
    const loader = createPreviewLoader(
      () => state,
      (fn) => {
        state = { ...state, ...fn(state) };
      },
      load
    );
    return { loader, getState: () => state };
  }

  test("answers from the cache without loading", async () => {
    let loads = 0;
    const { loader } = setup(async () => {
      loads += 1;
      return "x";
    });
    expect(await loader("cached")).toBe("url-cached");
    expect(loads).toBe(0);
  });

  test("loads and caches a missing preview", async () => {
    const { loader, getState } = setup(async (id) => `url-${id}`);
    expect(await loader("new")).toBe("url-new");
    expect(getState().previewCache.get("new")).toBe("url-new");
  });

  test("does not cache a missing file", async () => {
    const { loader, getState } = setup(async () => null);
    expect(await loader("gone")).toBeNull();
    expect(getState().previewCache.has("gone")).toBe(false);
  });
});

describe("toProjectMeta", () => {
  test("keeps only the shared metadata fields", () => {
    const meta = toProjectMeta({
      id: "a",
      name: "A",
      createdAt: 1,
      updatedAt: 2,
      canvasWidth: 3,
      canvasHeight: 4,
      folderId: "f",
      previewUrl: "p",
    } as Parameters<typeof toProjectMeta>[0]);
    expect(meta).toEqual({
      id: "a",
      name: "A",
      createdAt: 1,
      updatedAt: 2,
      canvasWidth: 3,
      canvasHeight: 4,
    });
  });
});

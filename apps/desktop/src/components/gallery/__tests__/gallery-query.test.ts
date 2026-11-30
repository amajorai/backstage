import { describe, expect, test } from "bun:test";
import {
  encodeGalleryDrag,
  folderMoveMessage,
  parseGalleryDrag,
  reorderIds,
} from "@/components/gallery/folder-moves";
import {
  countByFolder,
  type GalleryQuery,
  inFolderFilter,
  NO_FOLDER_ID,
  queryThumbnails,
  selectedQueueInputs,
} from "@/components/gallery/thumbnail-query";
import type { ThumbnailItem } from "@/stores/use-gallery-store";

const item = (
  id: string,
  name: string,
  updatedAt: number,
  folderId?: string | null
): ThumbnailItem => ({
  id,
  name,
  createdAt: 100 - updatedAt,
  updatedAt,
  folderId,
});

const THUMBS = [
  item("a", "Beta", 3, "f1"),
  item("b", "alpha", 1),
  item("c", "Gamma", 2, null),
  item("d", "beta two", 4, "f2"),
];

const ids = (list: ThumbnailItem[]) => list.map((t) => t.id);

const query = (overrides: Partial<GalleryQuery>): GalleryQuery => ({
  folderId: null,
  searchQuery: "",
  sortField: "updatedAt",
  sortOrder: "desc",
  semanticIds: null,
  ...overrides,
});

describe("selectedQueueInputs", () => {
  test("keeps gallery order and skips ids that are not thumbnails", () => {
    expect(selectedQueueInputs(THUMBS, new Set(["d", "zzz", "a"]))).toEqual([
      { thumbnailId: "a", name: "Beta" },
      { thumbnailId: "d", name: "beta two" },
    ]);
    expect(selectedQueueInputs(THUMBS, new Set())).toEqual([]);
  });
});

describe("countByFolder", () => {
  test("counts per folder and puts unfiled thumbnails under NO_FOLDER_ID", () => {
    expect(countByFolder(THUMBS)).toEqual({ f1: 1, f2: 1, [NO_FOLDER_ID]: 2 });
    expect(countByFolder([])).toEqual({});
  });
});

describe("inFolderFilter", () => {
  test("null shows all, NO_FOLDER_ID shows unfiled, an id shows that folder", () => {
    expect(THUMBS.filter((t) => inFolderFilter(t, null))).toHaveLength(4);
    expect(ids(THUMBS.filter((t) => inFolderFilter(t, NO_FOLDER_ID)))).toEqual([
      "b",
      "c",
    ]);
    expect(ids(THUMBS.filter((t) => inFolderFilter(t, "f2")))).toEqual(["d"]);
  });
});

describe("queryThumbnails", () => {
  test("sorts by a number field in either direction", () => {
    expect(ids(queryThumbnails(THUMBS, query({})))).toEqual([
      "d",
      "a",
      "c",
      "b",
    ]);
    expect(ids(queryThumbnails(THUMBS, query({ sortOrder: "asc" })))).toEqual([
      "b",
      "c",
      "a",
      "d",
    ]);
  });

  test("sorts by name with localeCompare", () => {
    const result = queryThumbnails(
      THUMBS,
      query({ sortField: "name", sortOrder: "asc" })
    );
    expect(result.map((t) => t.name)).toEqual([
      "alpha",
      "Beta",
      "beta two",
      "Gamma",
    ]);
  });

  test("name search is case-insensitive and combines with the folder filter", () => {
    expect(
      ids(queryThumbnails(THUMBS, query({ searchQuery: " BETA " })))
    ).toEqual(["d", "a"]);
    expect(
      ids(
        queryThumbnails(THUMBS, query({ searchQuery: "beta", folderId: "f1" }))
      )
    ).toEqual(["a"]);
  });

  test("semantic hits keep their ranking, skip unknown ids and respect the folder", () => {
    const semanticIds = ["c", "zzz", "a", "b"];
    expect(ids(queryThumbnails(THUMBS, query({ semanticIds })))).toEqual([
      "c",
      "a",
      "b",
    ]);
    expect(
      ids(
        queryThumbnails(THUMBS, query({ semanticIds, folderId: NO_FOLDER_ID }))
      )
    ).toEqual(["c", "b"]);
  });

  test("does not mutate the input list", () => {
    const before = ids(THUMBS);
    queryThumbnails(THUMBS, query({ sortOrder: "asc" }));
    expect(ids(THUMBS)).toEqual(before);
  });
});

describe("gallery drag data", () => {
  test("round-trips thumbnails and folders in the old wire format", () => {
    const thumbs = encodeGalleryDrag({ kind: "thumbnails", ids: ["x", "y"] });
    expect(thumbs).toBe('t:["x","y"]');
    expect(parseGalleryDrag(thumbs)).toEqual({
      kind: "thumbnails",
      ids: ["x", "y"],
    });
    expect(encodeGalleryDrag({ kind: "folder", id: "f1" })).toBe("f:f1");
    expect(parseGalleryDrag("f:f1")).toEqual({ kind: "folder", id: "f1" });
  });

  test("ignores other drag data", () => {
    expect(parseGalleryDrag("")).toBeNull();
    expect(parseGalleryDrag("https://example.com")).toBeNull();
  });
});

describe("reorderIds", () => {
  const order = ["a", "b", "c", "d"];

  test("moves before or after the target", () => {
    expect(reorderIds(order, "d", "b", "before")).toEqual(["a", "d", "b", "c"]);
    expect(reorderIds(order, "a", "c", "after")).toEqual(["b", "c", "a", "d"]);
    expect(reorderIds(order, "a", "c", null)).toEqual(["b", "a", "c", "d"]);
  });

  test("returns null when nothing moves", () => {
    expect(reorderIds(order, "b", "b", "after")).toBeNull();
    expect(reorderIds(order, "zzz", "b", "after")).toBeNull();
  });
});

describe("folderMoveMessage", () => {
  test("single moves, counted moves and moves out of a folder", () => {
    expect(folderMoveMessage("Clips")).toBe('Moved to "Clips"');
    expect(folderMoveMessage(null)).toBe("Moved out of folder");
    expect(folderMoveMessage("Clips", 3)).toBe('Moved 3 items to "Clips"');
    expect(folderMoveMessage(null, 1)).toBe("Moved 1 item out of folder");
  });
});

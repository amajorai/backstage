import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { YoutubeVideo } from "@/lib/youtube-api";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { until } from "@/test-support/until";

const fake = await installFakeTauri();
const { closeDb, getDb } = await import("@/lib/db");
const { useYtFavouritesStore } = await import(
  "@/stores/use-yt-favourites-store"
);
const { ALL_SAVED_ID, useYtCollectionsStore } = await import(
  "@/stores/use-yt-collections-store"
);
await until(
  () =>
    useYtFavouritesStore.getState().isLoaded &&
    useYtCollectionsStore.getState().isLoaded,
  "YouTube library start up"
);

const T0 = Date.UTC(2026, 6, 1);
const blankFavourites = useYtFavouritesStore.getState();
const blankCollections = useYtCollectionsStore.getState();
const favs = () => useYtFavouritesStore.getState();
const cols = () => useYtCollectionsStore.getState();
const rows = (query: string) =>
  fake.sqlite("sqlite:gallery.db").query(query).all();

/** Empty stores, database and disk, so no test sees what another left. */
const resetAll = async () => {
  useYtFavouritesStore.setState(
    { ...blankFavourites, favourites: [], favouriteIds: new Set() },
    true
  );
  useYtCollectionsStore.setState(
    { ...blankCollections, collections: [], membership: new Map() },
    true
  );
  await closeDb();
  fake.reset();
  setSystemTime();
};
await resetAll();
afterEach(resetAll);

const video = (id: string): YoutubeVideo => ({
  id,
  title: `Video ${id}`,
  channelTitle: "Channel",
  thumbnailUrl: `https://i.ytimg.com/vi/${id}/hq.jpg`,
  viewCount: 1000,
  likeCount: 50,
  commentCount: 5,
  publishedAt: "2026-01-01T00:00:00Z",
  durationSeconds: 61,
});
const failOn = (prefix: string) => {
  fake.sqlFault = (query) => {
    if (query.trim().startsWith(prefix)) {
      throw new Error("database is locked");
    }
  };
};

describe("favourites", () => {
  test("a favourite keeps every video field and loads back newest first", async () => {
    setSystemTime(new Date(T0));
    await favs().addFavourite(video("a"));
    setSystemTime(new Date(T0 + 1));
    await favs().addFavourite(video("b"));

    useYtFavouritesStore.setState({ favourites: [], favouriteIds: new Set() });
    await favs().loadFromDb();
    expect(favs().favourites).toEqual([
      { ...video("b"), savedAt: T0 + 1 },
      { ...video("a"), savedAt: T0 },
    ]);
    expect(favs().isFavourite("a")).toBe(true);
    expect(favs().isFavourite("zzz")).toBe(false);
  });

  test("toggle adds and then removes, in memory and on disk", async () => {
    await favs().toggleFavourite(video("a"));
    expect(rows("SELECT videoId FROM yt_favourites")).toEqual([
      { videoId: "a" },
    ]);
    await favs().toggleFavourite(video("a"));
    expect(rows("SELECT videoId FROM yt_favourites")).toEqual([]);
    expect(favs().favourites).toEqual([]);
    expect(favs().isFavourite("a")).toBe(false);
  });

  test("a favourite that cannot be saved is taken back", async () => {
    await getDb();
    failOn("INSERT");
    await favs().addFavourite(video("a"));
    expect(favs().favourites).toEqual([]);
    expect(favs().isFavourite("a")).toBe(false);
  });

  test("a removal that cannot be saved puts the favourite back", async () => {
    await favs().addFavourite(video("a"));
    failOn("DELETE");
    await favs().removeFavourite("a");
    expect(favs().isFavourite("a")).toBe(true);
    expect(favs().favourites.map((f) => f.id)).toEqual(["a"]);
  });
});

describe("collections", () => {
  test("names are trimmed, blank names refused, order follows creation", async () => {
    await getDb();
    expect(await cols().createCollection("   ")).toBeNull();
    const a = await cols().createCollection("  Ideas ", "#f00");
    const b = await cols().createCollection("Later");
    expect([a?.name, a?.sortOrder, b?.sortOrder]).toEqual(["Ideas", 0, 1]);
    useYtCollectionsStore.setState({ collections: [] });
    await cols().loadFromDb();
    expect(cols().collections.map((c) => [c.name, c.color])).toEqual([
      ["Ideas", "#f00"],
      ["Later", null],
    ]);
  });

  test("a collection that cannot be saved is not listed and returns null", async () => {
    await getDb();
    failOn("INSERT INTO yt_collections");
    expect(await cols().createCollection("Lost")).toBeNull();
    expect(cols().collections).toEqual([]);
  });

  test("rename and colour update the row and its updatedAt, a failure rolls back", async () => {
    setSystemTime(new Date(T0));
    await getDb();
    const c = await cols().createCollection("Old");
    const id = c?.id ?? "";
    setSystemTime(new Date(T0 + 5));
    await cols().renameCollection(id, " New ");
    await cols().setCollectionColor(id, "#0f0");
    await cols().renameCollection(id, "  ");
    expect(rows("SELECT name, color, updatedAt FROM yt_collections")).toEqual([
      { name: "New", color: "#0f0", updatedAt: T0 + 5 },
    ]);

    failOn("UPDATE yt_collections");
    await cols().renameCollection(id, "Broken");
    await cols().setCollectionColor(id, null);
    expect(cols().collections[0]).toMatchObject({ name: "New", color: "#0f0" });
  });

  test("reorder moves one collection and saves every position", async () => {
    await getDb();
    for (const name of ["A", "B", "C"]) {
      await cols().createCollection(name);
    }
    await cols().reorderCollections(2, 0);
    await cols().reorderCollections(0, 9);
    await cols().reorderCollections(1, 1);
    useYtCollectionsStore.setState({ collections: [] });
    await cols().loadFromDb();
    expect(cols().collections.map((c) => [c.name, c.sortOrder])).toEqual([
      ["C", 0],
      ["A", 1],
      ["B", 2],
    ]);
  });

  test("videos are added, toggled and listed per collection", async () => {
    await getDb();
    const a = (await cols().createCollection("A"))?.id ?? "";
    const b = (await cols().createCollection("B"))?.id ?? "";
    await cols().addVideoToCollection("v1", a);
    await cols().addVideoToCollection("v1", b);
    await cols().addVideoToCollection("v1", a);
    await cols().toggleVideoInCollection("v2", a);
    await cols().toggleVideoInCollection("v1", b);

    expect([...(cols().getVideoIdsInCollection(a) ?? [])].sort()).toEqual([
      "v1",
      "v2",
    ]);
    expect(cols().isVideoInCollection("v1", b)).toBe(false);
    expect(cols().getVideoIdsInCollection(ALL_SAVED_ID)).toBeNull();
    expect(cols().isVideoInCollection("v1", ALL_SAVED_ID)).toBe(false);

    useYtCollectionsStore.setState({ membership: new Map() });
    await cols().loadFromDb();
    expect(cols().membership).toEqual(
      new Map([
        ["v1", new Set([a])],
        ["v2", new Set([a])],
      ])
    );
  });

  test("the All saved view cannot hold videos", async () => {
    await cols().addVideoToCollection("v1", ALL_SAVED_ID);
    expect(cols().membership.size).toBe(0);
  });

  test("failed adds and removes roll the membership back", async () => {
    await getDb();
    const a = (await cols().createCollection("A"))?.id ?? "";
    failOn("INSERT OR IGNORE");
    await cols().addVideoToCollection("v1", a);
    expect(cols().isVideoInCollection("v1", a)).toBe(false);
    expect(cols().membership.has("v1")).toBe(false);

    fake.sqlFault = null;
    await cols().addVideoToCollection("v1", a);
    failOn("DELETE FROM yt_collection_items");
    await cols().removeVideoFromCollection("v1", a);
    expect(cols().isVideoInCollection("v1", a)).toBe(true);
  });

  test("deleting a collection removes its items but not the videos' other collections", async () => {
    await getDb();
    const a = (await cols().createCollection("A"))?.id ?? "";
    const b = (await cols().createCollection("B"))?.id ?? "";
    await cols().addVideoToCollection("v1", a);
    await cols().addVideoToCollection("v1", b);
    await cols().addVideoToCollection("v2", a);
    await cols().deleteCollection(a);

    expect(cols().membership).toEqual(new Map([["v1", new Set([b])]]));
    expect(
      rows("SELECT collectionId, videoId FROM yt_collection_items")
    ).toEqual([{ collectionId: b, videoId: "v1" }]);
    expect(rows("SELECT id FROM yt_collections")).toEqual([{ id: b }]);
  });

  test("a delete that fails reloads the saved state", async () => {
    await getDb();
    const a = (await cols().createCollection("A"))?.id ?? "";
    await cols().addVideoToCollection("v1", a);
    failOn("DELETE FROM yt_collection_items");
    await cols().deleteCollection(a);
    fake.sqlFault = null;
    await until(() => cols().collections.length === 1, "reload after failure");
    expect(cols().isVideoInCollection("v1", a)).toBe(true);
  });
});

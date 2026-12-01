import { afterEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { until } from "@/test-support/until";

const fake = await installFakeTauri();
const SETTINGS = "settings.json";
// Histories saved by an earlier session load as soon as the store is imported.
fake.storeFiles.set(
  SETTINGS,
  new Map<string, unknown>([
    ["search_histories", { gallery: ["cats"], explore: ["minecraft"] }],
    ["app_theme", "light"],
  ])
);
const { useSearchHistoryStore } = await import(
  "@/stores/use-search-history-store"
);
await until(
  () => useSearchHistoryStore.getState().histories.gallery.length > 0,
  "search history start up"
);
const atStartup = useSearchHistoryStore.getState().histories;

const EMPTY = { gallery: [], explore: [], trash: [] };
const history = () => useSearchHistoryStore.getState();
const saved = () =>
  fake.storeFiles.get(SETTINGS)?.get("search_histories") as
    | Record<string, string[]>
    | undefined;

const resetAll = () => {
  useSearchHistoryStore.setState({ histories: { ...EMPTY } });
  fake.reset();
};
resetAll();
afterEach(resetAll);

describe("search history", () => {
  test("loads the saved lists and fills a missing one with an empty list", () => {
    expect(atStartup).toEqual({
      gallery: ["cats"],
      explore: ["minecraft"],
      trash: [],
    });
  });

  test("a new search goes first, trimmed, and a repeat moves to the front", async () => {
    await history().addSearch("gallery", "dogs");
    await history().addSearch("gallery", "  birds ");
    await history().addSearch("gallery", "dogs");
    expect(history().histories.gallery).toEqual(["dogs", "birds"]);
    expect(saved()?.gallery).toEqual(["dogs", "birds"]);
  });

  test("blank searches are not kept", async () => {
    await history().addSearch("gallery", "   ");
    expect(history().histories.gallery).toEqual([]);
    expect(saved()).toBeUndefined();
  });

  test("keeps the ten newest searches", async () => {
    for (let i = 0; i < 12; i++) {
      await history().addSearch("explore", `q${i}`);
    }
    expect(history().histories.explore).toEqual([
      "q11",
      "q10",
      "q9",
      "q8",
      "q7",
      "q6",
      "q5",
      "q4",
      "q3",
      "q2",
    ]);
  });

  test("each context has its own list", async () => {
    await history().addSearch("trash", "old");
    await history().addSearch("gallery", "new");
    expect(history().histories).toEqual({
      gallery: ["new"],
      explore: [],
      trash: ["old"],
    });
  });

  test("remove and clear change only their own context and are saved", async () => {
    await history().addSearch("gallery", "a");
    await history().addSearch("gallery", "b");
    await history().addSearch("trash", "t");
    await history().removeSearch("gallery", "a");
    expect(saved()?.gallery).toEqual(["b"]);
    await history().clearHistory("gallery");
    expect(saved()).toEqual({ gallery: [], explore: [], trash: ["t"] });
  });

  test("saving keeps the other settings in the same file", async () => {
    fake.storeFiles.set(SETTINGS, new Map([["app_theme", "dark"]]));
    await history().addSearch("gallery", "x");
    expect(fake.storeFiles.get(SETTINGS)?.get("app_theme")).toBe("dark");
  });

  test("an unreadable file keeps the current lists", async () => {
    await history().addSearch("gallery", "kept");
    fake.storeFault = (operation) => {
      if (operation === "get") {
        throw new Error("corrupt");
      }
    };
    await history().loadHistories();
    expect(history().histories.gallery).toEqual(["kept"]);
  });
});

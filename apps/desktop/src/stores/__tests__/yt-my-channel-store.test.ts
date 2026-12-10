import { afterEach, describe, expect, test } from "bun:test";
import { installFakeFetch, jsonResponse } from "@/test-support/fake-fetch";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The My Channel page shows the signed-in channel and its uploads. The access
// token comes from Rust (`youtube_access_token`, which refreshes it there);
// the channel and the pages come from the YouTube Data API.
const fake = await installFakeTauri();
const http = installFakeFetch();
const { useYtMyChannelStore } = await import(
  "@/stores/use-yt-my-channel-store"
);
const store = () => useYtMyChannelStore.getState();

/** Rust hands out `token` (or a fresh one when asked), or fails with `code`. */
function signIn({ code }: { code?: string } = {}) {
  fake.commands.set("youtube_access_token", (args) => {
    if (code) {
      throw code;
    }
    return {
      access_token: args.fresh ? "fresh-token" : "token",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    };
  });
}

const tokenCalls = () =>
  fake.calls.filter((call) => call.command === "youtube_access_token");

const upload = (id: string) => ({
  snippet: {
    title: `Upload ${id}`,
    description: "",
    publishedAt: "2026-11-30T10:00:00Z",
    thumbnails: { high: { url: `https://i.ytimg.com/vi/${id}/hq.jpg` } },
    resourceId: { videoId: id },
  },
});

const CHANNEL = {
  id: "UC1",
  snippet: { title: "Studio", customUrl: "@studio", thumbnails: {} },
  statistics: { viewCount: "10", subscriberCount: "2", videoCount: "3" },
  contentDetails: { relatedPlaylists: { uploads: "UU1" } },
};

const googleError = (status: number, reason: string) =>
  jsonResponse({ error: { code: status, errors: [{ reason }] } }, status);

/** The uploads playlist as pages: page token ("" for the first) to ids. */
type Pages = Record<string, { ids: string[]; next?: string }>;

/** Answers the Data API calls the channel and a page of uploads take. */
function serveChannel(pages: Pages, channel: unknown = CHANNEL) {
  http.respond = ({ url }) => {
    const route = url.pathname.split("/").pop();
    if (route === "channels") {
      return jsonResponse({ items: [channel] });
    }
    if (route === "playlistItems") {
      const page = pages[url.searchParams.get("pageToken") ?? ""];
      if (!page) {
        return googleError(400, "invalidPageToken");
      }
      return jsonResponse({
        items: page.ids.map(upload),
        nextPageToken: page.next,
      });
    }
    return jsonResponse({ items: [] });
  };
}

const ids = () => store().videos.map((v) => v.id);

afterEach(() => {
  store().reset();
  fake.reset();
  http.reset();
});

describe("loadVideos", () => {
  test("loads the channel and the first page of uploads", async () => {
    signIn();
    serveChannel({ "": { ids: ["a", "b"], next: "p2" } });

    const loading = store().loadVideos();
    expect(store().isLoading).toBe(true);
    await loading;

    expect(ids()).toEqual(["a", "b"]);
    expect(store()).toMatchObject({
      isLoading: false,
      nextPageToken: "p2",
      error: null,
    });
    expect(store().channel).toMatchObject({
      id: "UC1",
      title: "Studio",
      uploadsPlaylistId: "UU1",
    });
    for (const request of http.requests) {
      expect(request.headers.authorization).toBe("Bearer token");
    }
  });

  test("a channel that never uploaded shows an empty list", async () => {
    signIn();
    serveChannel({}, { ...CHANNEL, contentDetails: { relatedPlaylists: {} } });

    await store().loadVideos();

    expect(store().channel?.uploadsPlaylistId).toBeNull();
    expect(ids()).toEqual([]);
    expect(store().error).toBeNull();
    expect(http.requests).toHaveLength(1);
  });

  test("a token YouTube refuses is swapped for a fresh one once", async () => {
    signIn();
    serveChannel({ "": { ids: ["a"] } });
    const answer = http.respond;
    http.respond = (request) =>
      request.headers.authorization === "Bearer token"
        ? new Response("", { status: 401 })
        : (answer?.(request) ?? jsonResponse({}));

    await store().loadVideos();

    expect(ids()).toEqual(["a"]);
    expect(tokenCalls().map((call) => call.args.fresh ?? false)).toEqual([
      false,
      true,
    ]);
  });

  test("a sign-in that ended is the signin problem, and nothing is fetched", async () => {
    signIn({ code: "reauth" });

    await store().loadVideos();

    expect(store().error?.problem).toBe("signin");
    expect(store().channel).toBeNull();
    expect(http.requests).toHaveLength(0);
  });

  test("a used-up quota is kept as the quota problem", async () => {
    signIn();
    http.respond = () => googleError(403, "quotaExceeded");

    await store().loadVideos();

    expect(store()).toMatchObject({
      channel: null,
      videos: [],
      isLoading: false,
    });
    expect(store().error?.problem).toBe("quota");
  });

  test("an account without a channel is the noChannel problem", async () => {
    signIn();
    http.respond = () => jsonResponse({ items: [] });

    await store().loadVideos();

    expect(store().error?.problem).toBe("noChannel");
  });

  test("loading again clears the last problem", async () => {
    signIn();
    http.respond = () => googleError(403, "quotaExceeded");
    await store().loadVideos();
    serveChannel({ "": { ids: ["a"] } });

    await store().loadVideos();

    expect(store().error).toBeNull();
    expect(ids()).toEqual(["a"]);
  });
});

describe("loadMore", () => {
  test("appends the next page and moves the token on", async () => {
    signIn();
    serveChannel({ "": { ids: ["a"], next: "p2" }, p2: { ids: ["b"] } });
    await store().loadVideos();

    await store().loadMore();

    expect(ids()).toEqual(["a", "b"]);
    expect(store().nextPageToken).toBeUndefined();
    const last = http.requests.filter((r) =>
      r.url.pathname.endsWith("/playlistItems")
    )[1];
    expect(last?.url.searchParams.get("pageToken")).toBe("p2");
    expect(last?.url.searchParams.get("playlistId")).toBe("UU1");
  });

  test("does nothing without a next page", async () => {
    signIn();
    serveChannel({ "": { ids: ["a"] } });
    await store().loadVideos();
    const before = http.requests.length;

    await store().loadMore();

    expect(http.requests).toHaveLength(before);
  });

  test("a failed page keeps the list and the token, with its own problem", async () => {
    signIn();
    serveChannel({ "": { ids: ["a"], next: "gone" } });
    await store().loadVideos();

    await store().loadMore();

    expect(ids()).toEqual(["a"]);
    expect(store()).toMatchObject({
      isLoadingMore: false,
      nextPageToken: "gone",
      error: null,
    });
    expect(store().moreError?.problem).toBe("other");
  });

  test("regression: a page that arrives after the list started over is dropped", async () => {
    signIn();
    serveChannel({ "": { ids: ["a"], next: "p2" }, p2: { ids: ["old"] } });
    await store().loadVideos();

    // The second page is slow; meanwhile the page loads the list again.
    let release: () => void = () => undefined;
    const answer = http.respond;
    http.respond = async (request) => {
      if (request.url.searchParams.get("pageToken") === "p2") {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return answer?.(request) ?? jsonResponse({});
    };
    const more = store().loadMore();
    await store().loadVideos();
    release();
    await more;

    expect(ids()).toEqual(["a"]);
    expect(store().nextPageToken).toBe("p2");
    expect(store().isLoadingMore).toBe(false);
  });

  test("regression: a reset while a page loads keeps the list empty", async () => {
    signIn();
    serveChannel({ "": { ids: ["a"], next: "p2" }, p2: { ids: ["b"] } });
    await store().loadVideos();

    const more = store().loadMore();
    store().reset();
    await more;

    expect(store()).toMatchObject({
      channel: null,
      videos: [],
      isLoadingMore: false,
      nextPageToken: undefined,
    });
  });
});

import { afterEach, describe, expect, test } from "bun:test";
import { installFakeFetch, jsonResponse } from "@/test-support/fake-fetch";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The My Channel tab lists the signed in channel's uploads: the access token
// comes from secure storage (refreshed through the backend when it is about
// to expire) and the pages from the YouTube Data API.
const fake = await installFakeTauri();
const http = installFakeFetch();
const { useYtMyChannelStore } = await import(
  "@/stores/use-yt-my-channel-store"
);
const store = () => useYtMyChannelStore.getState();

const IN_AN_HOUR = () => String(Math.floor(Date.now() / 1000) + 3600);

/** A channel signed in with a token that is still good for an hour. */
function signIn(accessToken = "access-1") {
  fake.serveSecureStorage();
  fake.secureStorage.set("yt_oauth_access_token", accessToken);
  fake.secureStorage.set("yt_oauth_refresh_token", "refresh-1");
  fake.secureStorage.set("yt_oauth_expires_at", IN_AN_HOUR());
  fake.secureStorage.set("yt_oauth_channel_id", "UC1");
}

const upload = (id: string) => ({
  snippet: {
    title: `Upload ${id}`,
    description: "",
    publishedAt: "2026-11-30T10:00:00Z",
    thumbnails: { high: { url: `https://i.ytimg.com/vi/${id}/hq.jpg` } },
    resourceId: { videoId: id },
  },
});

/** The uploads playlist as pages: page token ("" for the first) to ids. */
type Pages = Record<string, { ids: string[]; next?: string }>;

/** Answers the three Data API calls a page of uploads takes. */
function serveChannel(pages: Pages) {
  http.respond = ({ url }) => {
    const route = url.pathname.split("/").pop();
    if (route === "channels") {
      return jsonResponse({
        items: [{ contentDetails: { relatedPlaylists: { uploads: "UU1" } } }],
      });
    }
    if (route === "playlistItems") {
      const page = pages[url.searchParams.get("pageToken") ?? ""];
      if (!page) {
        return jsonResponse({ error: { message: "Bad page token" } }, 400);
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
  test("lists the first page of uploads and keeps the next page token", async () => {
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
    expect(http.requests[0]?.headers.authorization).toBe("Bearer access-1");
  });

  test("an expiring token is refreshed before the channel is read", async () => {
    signIn("old");
    fake.secureStorage.set("yt_oauth_expires_at", "0");
    fake.secureStorage.set("yt_oauth_client_id", "client");
    fake.secureStorage.set("yt_oauth_client_secret", "secret");
    fake.commands.set("youtube_token_refresh", () => ({
      access_token: "fresh",
      expires_in: 3600,
    }));
    serveChannel({ "": { ids: ["a"] } });

    await store().loadVideos();

    expect(http.requests[0]?.headers.authorization).toBe("Bearer fresh");
    expect(fake.secureStorage.get("yt_oauth_access_token")).toBe("fresh");
    expect(ids()).toEqual(["a"]);
  });

  test("a failed load says why and keeps nothing loading", async () => {
    signIn();
    http.respond = () =>
      jsonResponse({ error: { message: "quotaExceeded" } }, 403);

    await store().loadVideos();

    expect(store()).toMatchObject({ isLoading: false, error: "quotaExceeded" });
  });

  test("loading again clears the last error", async () => {
    signIn();
    useYtMyChannelStore.setState({ error: "quotaExceeded" });
    serveChannel({ "": { ids: ["a"] } });

    await store().loadVideos();

    expect(store().error).toBeNull();
  });

  test("regression: with no channel signed in, the videos of the last channel are not listed", async () => {
    signIn();
    serveChannel({ "": { ids: ["a"], next: "p2" } });
    await store().loadVideos();
    expect(ids()).toEqual(["a"]);

    fake.secureStorage.clear();
    await store().loadVideos();

    expect(store()).toMatchObject({
      videos: [],
      nextPageToken: undefined,
      isLoading: false,
    });
  });
});

describe("loadMore", () => {
  test("appends the next page and moves the token on", async () => {
    signIn();
    serveChannel({
      "": { ids: ["a"], next: "p2" },
      p2: { ids: ["b"], next: "p3" },
      p3: { ids: ["c"] },
    });
    await store().loadVideos();

    await store().loadMore();
    expect(ids()).toEqual(["a", "b"]);
    expect(store().nextPageToken).toBe("p3");

    await store().loadMore();
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(store().nextPageToken).toBeUndefined();
  });

  test("does nothing on the last page", async () => {
    signIn();
    serveChannel({ "": { ids: ["a"] } });
    await store().loadVideos();
    const asked = http.requests.length;

    await store().loadMore();

    expect(http.requests).toHaveLength(asked);
    expect(store().isLoadingMore).toBe(false);
  });

  test("asks for a page only once while it is on its way", async () => {
    signIn();
    serveChannel({ "": { ids: ["a"], next: "p2" }, p2: { ids: ["b"] } });
    await store().loadVideos();

    await Promise.all([store().loadMore(), store().loadMore()]);

    expect(ids()).toEqual(["a", "b"]);
  });

  test("a failed page keeps the list and the token, so scrolling retries it", async () => {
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
  });

  test("regression: a page that arrives after the list started over is dropped", async () => {
    signIn();
    serveChannel({ "": { ids: ["a"], next: "p2" }, p2: { ids: ["old"] } });
    await store().loadVideos();

    // The second page is slow; meanwhile the tab loads the list again.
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
      videos: [],
      isLoadingMore: false,
      nextPageToken: undefined,
    });
  });
});

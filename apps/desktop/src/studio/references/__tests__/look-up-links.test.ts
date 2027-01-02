import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { VIDEO_A, VIDEO_B } from "@/studio/references/__tests__/samples";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { lookUpList, lookUpVideos, NO_YOUTUBE_KEY } = await import(
  "@/studio/references/links/look-up-links"
);
const { findLinks } = await import("@/studio/references/links/parse-links");

type ListLink = import("@/studio/references/links/look-up-links").ListLink;

const KEY = "made-up-key";
const VIDEO_C = "cccccccccc3";
const realFetch = globalThis.fetch;
/** Every address that was asked, in order. */
let asked: URL[] = [];

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });

/** Answers by the last part of the path, such as `videos` or `oembed`. */
const serve = (answers: Record<string, (url: URL) => Response>): void => {
  globalThis.fetch = ((address: string) => {
    const url = new URL(address);
    asked.push(url);
    const answer = answers[url.pathname.split("/").at(-1) ?? ""];
    return answer
      ? Promise.resolve(answer(url))
      : Promise.reject(new TypeError("no such address"));
  }) as unknown as typeof fetch;
};

const withKey = (key: string | null): void => {
  fake.commands.set("secure_storage_retrieve", () => key);
};

const rawVideo = (
  id: string,
  { views = 1, privacy = "public", live = "none" } = {}
) => ({
  id,
  snippet: { title: `Title ${id}`, liveBroadcastContent: live },
  contentDetails: { duration: "PT1M5S" },
  status: { privacyStatus: privacy },
  statistics: { viewCount: String(views) },
});

const VIEWS: Record<string, number> = {
  [VIDEO_A]: 5,
  [VIDEO_B]: 50,
  [VIDEO_C]: 500,
};

/** The asked videos, all public. */
const videos = (url: URL): Response =>
  json({
    items: (url.searchParams.get("id") ?? "")
      .split(",")
      .map((id) => rawVideo(id, { views: VIEWS[id] })),
  });

const uploads =
  (...ids: string[]) =>
  () =>
    json({ items: ids.map((videoId) => ({ contentDetails: { videoId } })) });

const listLink = (url: string): ListLink => findLinks(url)[0] as ListLink;

beforeEach(() => {
  fake.reset();
  asked = [];
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("looking up videos", () => {
  test("gives title and length, in the order that was asked", async () => {
    withKey(KEY);
    serve({
      videos: () => json({ items: [rawVideo(VIDEO_B), rawVideo(VIDEO_A)] }),
    });
    const found = await lookUpVideos([VIDEO_A, VIDEO_B]);
    expect(found.hasKey).toBe(true);
    expect(found.videos).toMatchObject([
      { videoId: VIDEO_A, title: `Title ${VIDEO_A}`, durationMs: 65_000 },
      { videoId: VIDEO_B, title: `Title ${VIDEO_B}`, durationMs: 65_000 },
    ]);
  });

  test("a video that is gone, hidden or live does not stop the others", async () => {
    withKey(KEY);
    serve({
      videos: () =>
        json({
          items: [
            rawVideo(VIDEO_B, { privacy: "unlisted" }),
            rawVideo(VIDEO_C, { live: "live" }),
          ],
        }),
    });
    const { videos: found } = await lookUpVideos([VIDEO_A, VIDEO_B, VIDEO_C]);
    expect(found[0].problem).toContain("private or deleted");
    // Hidden ones can be added: the user may have the file.
    expect(found[1].problem).toBeUndefined();
    expect(found[1].note).toContain("Unlisted");
    expect(found[1].hidden).toBe(true);
    expect(found[2].problem).toContain("Live");
  });

  test("without a key it asks only for the titles", async () => {
    withKey(null);
    serve({
      oembed: (url) =>
        url.searchParams.get("url")?.includes(VIDEO_A)
          ? json({ title: "A title" })
          : json({}, 404),
    });
    const found = await lookUpVideos([VIDEO_A, VIDEO_B]);
    expect(found.hasKey).toBe(false);
    expect(found.videos[0]).toEqual({ videoId: VIDEO_A, title: "A title" });
    expect(found.videos[1].problem).toBeDefined();
    expect(asked.every(({ hostname }) => hostname === "www.youtube.com")).toBe(
      true
    );
  });

  test("still finds titles when the key has reached its limit", async () => {
    withKey(KEY);
    serve({
      videos: () =>
        json({ error: { errors: [{ reason: "quotaExceeded" }] } }, 403),
      oembed: () => json({ title: "A title" }),
    });
    const found = await lookUpVideos([VIDEO_A]);
    expect(found.videos[0].title).toBe("A title");
    expect(found.notice?.message).toContain("limit for today");
    expect(found.notice?.needsKey).toBe(false);
  });
});

describe("looking up lists", () => {
  test("needs the user's own key, and asks nobody without it", async () => {
    withKey(null);
    serve({});
    await expect(
      lookUpList(listLink("https://www.youtube.com/@name"), "newest")
    ).rejects.toMatchObject({ message: NO_YOUTUBE_KEY, needsKey: true });
    expect(asked).toEqual([]);
  });

  test("gives a playlist in its own order, or by views", async () => {
    withKey(KEY);
    serve({
      playlists: () => json({ items: [{ snippet: { title: "Favourites" } }] }),
      playlistItems: uploads(VIDEO_B, VIDEO_A, VIDEO_C),
      videos,
    });
    const link = listLink("https://www.youtube.com/playlist?list=PL12345");
    const own = await lookUpList(link, "newest");
    expect(own.title).toBe("Favourites");
    expect(own.videos.map(({ videoId }) => videoId)).toEqual([
      VIDEO_B,
      VIDEO_A,
      VIDEO_C,
    ]);
    const watched = await lookUpList(link, "most-watched");
    expect(watched.videos.map(({ videoId }) => videoId)).toEqual([
      VIDEO_C,
      VIDEO_B,
      VIDEO_A,
    ]);
  });

  test("finds a channel by its handle and leaves out what cannot be watched", async () => {
    withKey(KEY);
    serve({
      channels: () =>
        json({
          items: [
            {
              id: "UC1",
              snippet: { title: "The channel" },
              contentDetails: { relatedPlaylists: { uploads: "UU1" } },
            },
          ],
        }),
      playlistItems: uploads(VIDEO_A, VIDEO_B),
      videos: () =>
        json({
          items: [rawVideo(VIDEO_A), rawVideo(VIDEO_B, { privacy: "private" })],
        }),
    });
    const list = await lookUpList(
      listLink("https://www.youtube.com/@name"),
      "newest"
    );
    expect(list.title).toBe("The channel");
    expect(list.videos.map(({ videoId }) => videoId)).toEqual([VIDEO_A]);
    expect(asked[0].searchParams.get("forHandle")).toBe("name");
  });

  test("says in plain words why a list cannot be shown, without the key", async () => {
    withKey(KEY);
    const link = listLink("https://www.youtube.com/@name");
    const refusals = [
      { status: 400, reason: "badRequest", needsKey: true },
      { status: 403, reason: "quotaExceeded", needsKey: false },
      { status: 403, reason: "accessNotConfigured", needsKey: true },
    ];
    for (const { status, reason, needsKey } of refusals) {
      serve({
        channels: () =>
          json({ error: { message: KEY, errors: [{ reason }] } }, status),
      });
      const error = await lookUpList(link, "newest").catch((cause) => cause);
      expect(error.needsKey).toBe(needsKey);
      expect(error.message).not.toContain(KEY);
      expect(error.message).not.toContain(reason);
    }
  });
});

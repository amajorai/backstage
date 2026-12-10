import { afterEach, describe, expect, test } from "bun:test";
import { YoutubeApiError } from "@/lib/youtube-api-error";
import {
  getMyChannel,
  getMyChannelVideos,
  parseChannel,
  uploadThumbnail,
} from "@/lib/youtube-my-channel-api";
import { installFakeFetch, jsonResponse } from "@/test-support/fake-fetch";

const fake = installFakeFetch();

afterEach(() => {
  fake.reset();
});

/** The error a call rejected with, or null when it resolved. */
const failureOf = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => null,
    (error: unknown) => error
  );

const problemOf = async (promise: Promise<unknown>) =>
  ((await failureOf(promise)) as YoutubeApiError).problem;

const snippet = (title: string) => ({
  title,
  description: `About ${title}`,
  publishedAt: "2026-02-01T00:00:00Z",
  thumbnails: { maxres: { url: `https://i/${title}.jpg` } },
});

const playlistItem = (id: string, title = `Upload ${id}`) => ({
  snippet: { ...snippet(title), resourceId: { videoId: id } },
});

/** Answers playlistItems and videos from the given bodies. */
const routes = (bodies: Record<string, unknown>) => (request: { url: URL }) => {
  const body = bodies[request.url.pathname.split("/").pop() ?? ""];
  return body instanceof Response ? body : jsonResponse(body);
};

const googleError = (status: number, reason: string) =>
  jsonResponse({ error: { code: status, errors: [{ reason }] } }, status);

const RAW_CHANNEL = {
  id: "UC1",
  snippet: {
    title: "Studio",
    customUrl: "@studio",
    thumbnails: {
      default: { url: "https://yt3/default.jpg" },
      high: { url: "https://yt3/high.jpg" },
    },
  },
  statistics: { viewCount: "1200", subscriberCount: "34", videoCount: "5" },
  contentDetails: { relatedPlaylists: { uploads: "UU1" } },
};

describe("parseChannel", () => {
  test("reads the overview the page shows", () => {
    expect(parseChannel({ items: [RAW_CHANNEL] })).toEqual({
      id: "UC1",
      title: "Studio",
      handle: "@studio",
      avatarUrl: "https://yt3/high.jpg",
      subscriberCount: 34,
      viewCount: 1200,
      videoCount: 5,
      uploadsPlaylistId: "UU1",
    });
  });

  test("a hidden subscriber count is null, not zero", () => {
    const hidden = {
      ...RAW_CHANNEL,
      statistics: { ...RAW_CHANNEL.statistics, hiddenSubscriberCount: true },
    };
    expect(parseChannel({ items: [hidden] }).subscriberCount).toBeNull();
  });

  test("an avatar that is not https is dropped", () => {
    const plain = {
      ...RAW_CHANNEL,
      snippet: {
        ...RAW_CHANNEL.snippet,
        thumbnails: { high: { url: "http://yt3/high.jpg" } },
      },
    };
    expect(parseChannel({ items: [plain] }).avatarUrl).toBe("");
  });

  test("no channel on the account is the noChannel problem", () => {
    expect(() => parseChannel({})).toThrow(YoutubeApiError);
    try {
      parseChannel({ items: [] });
    } catch (error) {
      expect((error as YoutubeApiError).problem).toBe("noChannel");
    }
  });
});

describe("getMyChannel", () => {
  test("asks for the signed-in channel with its uploads playlist", async () => {
    fake.respond = () => jsonResponse({ items: [RAW_CHANNEL] });
    const channel = await getMyChannel("token");
    expect(channel.uploadsPlaylistId).toBe("UU1");
    const request = fake.requests[0];
    expect(request?.url.pathname).toBe("/youtube/v3/channels");
    expect(request?.url.searchParams.get("mine")).toBe("true");
    expect(request?.url.searchParams.get("part")).toBe(
      "snippet,statistics,contentDetails"
    );
    expect(request?.headers.authorization).toBe("Bearer token");
  });

  test("a used-up quota is the quota problem", async () => {
    fake.respond = () => googleError(403, "quotaExceeded");
    expect(await problemOf(getMyChannel("t"))).toBe("quota");
  });

  test("an API that is off is dataApiOff", async () => {
    fake.respond = () => googleError(403, "accessNotConfigured");
    expect(await problemOf(getMyChannel("t"))).toBe("dataApiOff");
  });

  test("an expired token is the signin problem", async () => {
    fake.respond = () => new Response("", { status: 401 });
    expect(await problemOf(getMyChannel("t"))).toBe("signin");
  });
});

describe("getMyChannelVideos", () => {
  test("reads uploads in playlist order with full details", async () => {
    fake.respond = routes({
      playlistItems: {
        items: [playlistItem("b"), playlistItem("a")],
        nextPageToken: "more",
      },
      videos: {
        items: [
          {
            id: "a",
            snippet: snippet("Edited title"),
            statistics: { viewCount: "10", likeCount: "2", commentCount: "1" },
            contentDetails: { duration: "PT1H1S" },
          },
        ],
      },
    });

    const page = await getMyChannelVideos("token", "UU123", "page2", 25);

    expect(page.nextPageToken).toBe("more");
    expect(page.videos).toEqual([
      {
        id: "b",
        title: "Upload b",
        description: "About Upload b",
        thumbnailUrl: "https://i/Upload b.jpg",
        publishedAt: "2026-02-01T00:00:00Z",
        viewCount: 0,
        likeCount: 0,
        commentCount: 0,
        durationSeconds: 0,
      },
      {
        id: "a",
        title: "Edited title",
        description: "About Edited title",
        thumbnailUrl: "https://i/Edited title.jpg",
        publishedAt: "2026-02-01T00:00:00Z",
        viewCount: 10,
        likeCount: 2,
        commentCount: 1,
        durationSeconds: 3601,
      },
    ]);
    const [playlist, videos] = fake.requests;
    expect(playlist?.headers.authorization).toBe("Bearer token");
    expect(playlist?.url.searchParams.get("playlistId")).toBe("UU123");
    expect(playlist?.url.searchParams.get("pageToken")).toBe("page2");
    expect(playlist?.url.searchParams.get("maxResults")).toBe("25");
    expect(videos?.url.searchParams.get("id")).toBe("b,a");
  });

  test("an upload with no title is left out", async () => {
    fake.respond = routes({
      playlistItems: { items: [playlistItem("a", "")] },
      videos: { items: [] },
    });
    expect((await getMyChannelVideos("token", "UU1")).videos).toEqual([]);
  });

  test("an empty uploads list stops after the playlist", async () => {
    fake.respond = routes({ playlistItems: { items: [] } });
    expect(await getMyChannelVideos("token", "UU1")).toEqual({
      videos: [],
      nextPageToken: undefined,
    });
    expect(fake.requests).toHaveLength(1);
  });

  test("an uploads playlist that does not exist yet is an empty list", async () => {
    fake.respond = () => googleError(404, "playlistNotFound");
    expect(await getMyChannelVideos("token", "UU1")).toEqual({ videos: [] });
  });

  test.each([
    "playlistItems",
    "videos",
  ])("a failed %s request throws its problem", async (failing) => {
    fake.respond = routes({
      playlistItems: { items: [playlistItem("a")] },
      videos: { items: [] },
      [failing]: googleError(403, "quotaExceeded"),
    });
    expect(await problemOf(getMyChannelVideos("token", "UU1"))).toBe("quota");
  });
});

describe("uploadThumbnail", () => {
  test("posts the bytes with their type and returns the new URL", async () => {
    fake.respond = () =>
      jsonResponse({
        items: [
          {
            default: { url: "https://i/default.jpg" },
            high: { url: "https://i/high.jpg" },
          },
        ],
      });
    const blob = new Blob(["png bytes"], { type: "image/png" });

    expect(await uploadThumbnail("token", "abc_-1", blob)).toEqual({
      url: "https://i/high.jpg",
    });

    const [request] = fake.requests;
    expect(request?.method).toBe("POST");
    expect(request?.url.pathname).toBe("/upload/youtube/v3/thumbnails/set");
    expect(request?.url.searchParams.get("videoId")).toBe("abc_-1");
    expect(request?.url.searchParams.get("uploadType")).toBe("media");
    expect(request?.headers["content-type"]).toBe("image/png");
    expect(request?.headers.authorization).toBe("Bearer token");
    expect(new TextDecoder().decode(request?.body as Uint8Array)).toBe(
      "png bytes"
    );
  });

  test("a blob without a type is sent as JPEG; no URL back is an empty one", async () => {
    fake.respond = () => jsonResponse({});
    expect(await uploadThumbnail("token", "a", new Blob(["x"]))).toEqual({
      url: "",
    });
    expect(fake.requests[0]?.headers["content-type"]).toBe("image/jpeg");
  });

  test("a video id cannot add query parameters", async () => {
    fake.respond = () => jsonResponse({});
    await uploadThumbnail("token", "a&uploadType=resumable", new Blob(["x"]));
    const params = fake.requests[0]?.url.searchParams;
    expect(params?.get("videoId")).toBe("a&uploadType=resumable");
    expect(params?.getAll("uploadType")).toEqual(["media"]);
  });

  test("a plain 403 means the channel may not set custom thumbnails", async () => {
    fake.respond = () => googleError(403, "forbidden");
    expect(
      await problemOf(uploadThumbnail("token", "a", new Blob(["x"])))
    ).toBe("thumbnailsNotAllowed");
  });

  test("a refused image is imageInvalid", async () => {
    fake.respond = () => googleError(400, "invalidImage");
    expect(
      await problemOf(uploadThumbnail("token", "a", new Blob(["x"])))
    ).toBe("imageInvalid");
  });
});

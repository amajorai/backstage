import { afterEach, describe, expect, test } from "bun:test";
import { getMyChannelVideos, uploadThumbnail } from "@/lib/youtube-my-channel-api";
import { installFakeFetch, jsonResponse } from "@/test-support/fake-fetch";

const fake = installFakeFetch();

afterEach(() => {
  fake.reset();
});

const snippet = (title: string) => ({
  title,
  description: `About ${title}`,
  publishedAt: "2026-02-01T00:00:00Z",
  thumbnails: { maxres: { url: `https://i/${title}.jpg` } },
});

const playlistItem = (id: string, title = `Upload ${id}`) => ({
  snippet: { ...snippet(title), resourceId: { videoId: id } },
});

/** Answers channels, playlistItems and videos from the given bodies. */
const routes =
  (bodies: Record<string, unknown>) =>
  (request: { url: URL }) => {
    const body = bodies[request.url.pathname.split("/").pop() ?? ""];
    return body instanceof Response ? body : jsonResponse(body);
  };

const channel = {
  items: [{ contentDetails: { relatedPlaylists: { uploads: "UU123" } } }],
};

describe("getMyChannelVideos", () => {
  test("reads uploads in playlist order with full details", async () => {
    fake.respond = routes({
      channels: channel,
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

    const page = await getMyChannelVideos("token", "page2", 25);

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
    const [channels, playlist, videos] = fake.requests;
    expect(channels?.url.searchParams.get("mine")).toBe("true");
    expect(channels?.headers.authorization).toBe("Bearer token");
    expect(playlist?.url.searchParams.get("playlistId")).toBe("UU123");
    expect(playlist?.url.searchParams.get("pageToken")).toBe("page2");
    expect(playlist?.url.searchParams.get("maxResults")).toBe("25");
    expect(videos?.url.searchParams.get("id")).toBe("b,a");
  });

  test("an upload with no title is left out", async () => {
    fake.respond = routes({
      channels: channel,
      playlistItems: { items: [playlistItem("a", "")] },
      videos: { items: [] },
    });
    expect((await getMyChannelVideos("token")).videos).toEqual([]);
  });

  test("an empty uploads list stops after the playlist", async () => {
    fake.respond = routes({
      channels: channel,
      playlistItems: { items: [], nextPageToken: undefined },
    });
    expect(await getMyChannelVideos("token")).toEqual({
      videos: [],
      nextPageToken: undefined,
    });
    expect(fake.requests).toHaveLength(2);
  });

  test("a channel without uploads throws", async () => {
    fake.respond = routes({ channels: { items: [] } });
    await expect(getMyChannelVideos("token")).rejects.toThrow(
      "Could not find uploads playlist"
    );
  });

  test.each(["channels", "playlistItems", "videos"])(
    "a failed %s request throws the API message",
    async (failing) => {
      fake.respond = routes({
        channels: channel,
        playlistItems: { items: [playlistItem("a")] },
        videos: { items: [] },
        [failing]: jsonResponse({ error: { message: `${failing} denied` } }, 403),
      });
      await expect(getMyChannelVideos("token")).rejects.toThrow(
        `${failing} denied`
      );
    }
  );

  test("an error without a body throws the status", async () => {
    fake.respond = () => new Response("", { status: 401 });
    await expect(getMyChannelVideos("token")).rejects.toThrow(
      "YouTube API error 401"
    );
  });
});

describe("uploadThumbnail", () => {
  test("posts the bytes with their type and returns the new URL", async () => {
    fake.respond = () => jsonResponse({ items: [{ url: "https://i/new.jpg" }] });
    const blob = new Blob(["png bytes"], { type: "image/png" });

    expect(await uploadThumbnail("token", "abc_-1", blob)).toEqual({
      url: "https://i/new.jpg",
    });

    const [request] = fake.requests;
    expect(request?.method).toBe("POST");
    expect(request?.url.searchParams.get("videoId")).toBe("abc_-1");
    expect(request?.url.searchParams.get("uploadType")).toBe("media");
    expect(request?.headers["content-type"]).toBe("image/png");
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

  test("a rejected upload throws the API message", async () => {
    fake.respond = () =>
      jsonResponse({ error: { message: "custom thumbnails not allowed" } }, 403);
    await expect(
      uploadThumbnail("token", "a", new Blob(["x"]))
    ).rejects.toThrow("custom thumbnails not allowed");
  });
});

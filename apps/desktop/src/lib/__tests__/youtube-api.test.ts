import { afterEach, describe, expect, test } from "bun:test";
import {
  fetchTrendingVideos,
  formatCount,
  searchVideos,
  thumbnailUrlToDataUrl,
} from "@/lib/youtube-api";
import { bestThumbnail, parseIsoDuration } from "@/lib/youtube-parse";
import { installFakeFetch, jsonResponse } from "@/test-support/fake-fetch";
import { installFakeFileReader } from "@/test-support/fake-file-reader";

const fake = installFakeFetch();
installFakeFileReader();

afterEach(() => {
  fake.reset();
});

/** A video as the Data API sends it, long and watched unless told otherwise. */
const raw = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  snippet: {
    title: `Video ${id}`,
    channelTitle: "Channel",
    publishedAt: "2026-01-01T00:00:00Z",
    thumbnails: { high: { url: `https://i/${id}/hq.jpg` } },
  },
  statistics: { viewCount: "1500", likeCount: "20", commentCount: "3" },
  contentDetails: { duration: "PT10M" },
  ...extra,
});

/** Answers the Data API and the Shorts probe, which redirects unless listed. */
const youtube =
  (routes: Record<string, unknown>, shorts: string[] = []) =>
  (request: { url: URL }) => {
    const { url } = request;
    if (url.hostname === "www.youtube.com") {
      const id = url.pathname.split("/").pop() ?? "";
      const response = new Response(null);
      Object.defineProperty(response, "type", {
        value: shorts.includes(id) ? "opaque" : "opaqueredirect",
      });
      return response;
    }
    const body = routes[url.pathname.split("/").pop() ?? ""];
    return body instanceof Response ? body : jsonResponse(body);
  };

describe("parseIsoDuration", () => {
  test.each([
    ["PT30S", 30],
    ["PT4M33S", 273],
    ["PT1H2M10S", 3730],
    ["PT2H", 7200],
    ["P1DT2H3M4S", 93_784],
    ["P2D", 172_800],
    ["P0D", 0],
    ["PT1.5S", 1],
    ["", 0],
    ["4:33", 0],
  ])("%s is %d seconds", (iso, seconds) => {
    expect(parseIsoDuration(iso)).toBe(seconds);
  });
});

describe("bestThumbnail", () => {
  test("the largest one there is", () => {
    expect(
      bestThumbnail({ medium: { url: "m" }, maxres: { url: "x" } })
    ).toBe("x");
    expect(bestThumbnail({ medium: { url: "m" } })).toBe("m");
    expect(bestThumbnail({})).toBe("");
    expect(bestThumbnail(undefined)).toBe("");
  });
});

describe("formatCount", () => {
  test.each([
    [0, "0"],
    [999, "999"],
    [1000, "1.0K"],
    [1234, "1.2K"],
    [2_500_000, "2.5M"],
    [3_100_000_000, "3.1B"],
  ])("%d is %s", (n, text) => {
    expect(formatCount(n)).toBe(text);
  });

  test("a count that rounds up shows in the next unit (regression)", () => {
    expect(formatCount(999_999)).toBe("1.0M");
    expect(formatCount(999_960)).toBe("1.0M");
    expect(formatCount(999_949_999)).toBe("999.9M");
    expect(formatCount(999_999_999)).toBe("1.0B");
  });
});

describe("fetchTrendingVideos", () => {
  test("asks for the chart and keeps long, watched videos with a picture", async () => {
    fake.respond = youtube({
      videos: {
        items: [
          raw("long"),
          raw("day-long", { contentDetails: { duration: "P1DT1H" } }),
          raw("short-clip", { contentDetails: { duration: "PT45S" } }),
          raw("unwatched", { statistics: {} }),
          raw("no-picture", {
            snippet: { ...raw("x").snippet, thumbnails: {} },
          }),
        ],
        nextPageToken: "next",
      },
    });

    const page = await fetchTrendingVideos("key", "SG", 20, "tok", "10");

    expect(page.videos.map((v) => v.id)).toEqual(["long", "day-long"]);
    expect(page.nextPageToken).toBe("next");
    expect(page.videos[0]).toEqual({
      id: "long",
      title: "Video long",
      channelTitle: "Channel",
      thumbnailUrl: "https://i/long/hq.jpg",
      viewCount: 1500,
      likeCount: 20,
      commentCount: 3,
      publishedAt: "2026-01-01T00:00:00Z",
      durationSeconds: 600,
    });
    const params = fake.requests[0]?.url.searchParams;
    expect(params?.get("chart")).toBe("mostPopular");
    expect(params?.get("regionCode")).toBe("SG");
    expect(params?.get("maxResults")).toBe("20");
    expect(params?.get("pageToken")).toBe("tok");
    expect(params?.get("videoCategoryId")).toBe("10");
    expect(params?.get("key")).toBe("key");
  });

  test("drops Shorts, probing only videos of three minutes or less", async () => {
    fake.respond = youtube(
      {
        videos: {
          items: [
            raw("a", { contentDetails: { duration: "PT2M" } }),
            raw("b", { contentDetails: { duration: "PT2M30S" } }),
            raw("c", { contentDetails: { duration: "PT20M" } }),
          ],
        },
      },
      ["a"]
    );

    const page = await fetchTrendingVideos("key");

    expect(page.videos.map((v) => v.id)).toEqual(["b", "c"]);
    const probes = fake.requests.filter(
      (r) => r.url.hostname === "www.youtube.com"
    );
    expect(probes.map((r) => r.url.pathname)).toEqual([
      "/shorts/a",
      "/shorts/b",
    ]);
    expect(probes[0]?.init).toMatchObject({
      method: "HEAD",
      mode: "no-cors",
      redirect: "manual",
    });
  });

  test("a failed probe keeps the video", async () => {
    fake.respond = (request) => {
      if (request.url.hostname === "www.youtube.com") {
        throw new TypeError("offline");
      }
      return jsonResponse({
        items: [raw("a", { contentDetails: { duration: "PT2M" } })],
      });
    };
    const page = await fetchTrendingVideos("key");
    expect(page.videos.map((v) => v.id)).toEqual(["a"]);
  });

  test("an API error throws its message, or the status", async () => {
    fake.respond = () =>
      jsonResponse({ error: { message: "API key not valid" } }, 400);
    await expect(fetchTrendingVideos("bad")).rejects.toThrow(
      "API key not valid"
    );
    fake.respond = () => new Response("<html>", { status: 502 });
    await expect(fetchTrendingVideos("key")).rejects.toThrow(
      "YouTube API error 502"
    );
  });
});

describe("searchVideos", () => {
  const hit = (id: string) => ({
    id: { videoId: id },
    snippet: raw(id).snippet,
  });

  test("joins search hits with their statistics", async () => {
    fake.respond = youtube({
      search: { items: [hit("a"), hit("b"), hit("c")], nextPageToken: "p2" },
      videos: {
        items: [
          { id: "a", statistics: { viewCount: "9" }, contentDetails: { duration: "PT5M" } },
          { id: "b", statistics: { viewCount: "9" }, contentDetails: { duration: "PT30S" } },
        ],
      },
    });

    const page = await searchVideos("key", "cats & dogs", 10, "p1");

    expect(page.videos.map((v) => v.id)).toEqual(["a"]);
    expect(page.nextPageToken).toBe("p2");
    const [search, stats] = fake.requests;
    expect(search?.url.searchParams.get("q")).toBe("cats & dogs");
    expect(search?.url.searchParams.get("type")).toBe("video");
    expect(search?.url.searchParams.get("videoDuration")).toBe("medium");
    expect(search?.url.searchParams.get("pageToken")).toBe("p1");
    expect(stats?.url.searchParams.get("id")).toBe("a,b,c");
  });

  test("no hits makes no statistics request", async () => {
    fake.respond = youtube({ search: { items: [] } });
    expect(await searchVideos("key", "zzz")).toEqual({
      videos: [],
      nextPageToken: undefined,
    });
    expect(fake.requests).toHaveLength(1);
  });

  test("failed statistics leave nothing usable", async () => {
    fake.respond = youtube({
      search: { items: [hit("a")] },
      videos: new Response("", { status: 500 }),
    });
    expect((await searchVideos("key", "x")).videos).toEqual([]);
  });

  test("a failed search throws", async () => {
    fake.respond = () => jsonResponse({ error: { message: "quota" } }, 403);
    await expect(searchVideos("key", "x")).rejects.toThrow("quota");
  });
});

describe("thumbnailUrlToDataUrl", () => {
  test("reads the picture as a data URL", async () => {
    fake.respond = () =>
      new Response(new Blob(["jpg"], { type: "image/jpeg" }));
    expect(await thumbnailUrlToDataUrl("https://i/a.jpg")).toBe(
      `data:image/jpeg;base64,${btoa("jpg")}`
    );
  });

  test("an error status throws", async () => {
    fake.respond = () => new Response("", { status: 404 });
    await expect(thumbnailUrlToDataUrl("https://i/a.jpg")).rejects.toThrow(
      "Failed to fetch thumbnail: 404"
    );
  });
});

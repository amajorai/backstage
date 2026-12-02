import { afterEach, describe, expect, test } from "bun:test";
import {
  getChannelDailyMetrics,
  getVideoAnalytics,
} from "@/lib/youtube-analytics-api";
import { installFakeFetch, jsonResponse } from "@/test-support/fake-fetch";

const fake = installFakeFetch();

afterEach(() => {
  fake.reset();
});

describe("getVideoAnalytics", () => {
  test("asks for one video and maps the row", async () => {
    fake.respond = () =>
      jsonResponse({ rows: [["vid", 120, 300, 150, 4000, 0.045]] });

    const result = await getVideoAnalytics(
      "token",
      "UC1",
      "vid",
      "2026-01-01",
      "2026-01-31"
    );

    expect(result).toEqual({
      videoId: "vid",
      views: 120,
      estimatedMinutesWatched: 300,
      averageViewDuration: 150,
      impressions: 4000,
      impressionsCtr: 0.045,
    });
    const request = fake.requests[0];
    const params = request?.url.searchParams;
    expect(request?.url.pathname).toBe("/v2/reports");
    expect(request?.headers.authorization).toBe("Bearer token");
    expect(params?.get("ids")).toBe("channel==UC1");
    expect(params?.get("filters")).toBe("video==vid");
    expect(params?.get("dimensions")).toBe("video");
    expect(params?.get("startDate")).toBe("2026-01-01");
    expect(params?.get("endDate")).toBe("2026-01-31");
  });

  test("no rows (no views in the range) is all zeros", async () => {
    fake.respond = () => jsonResponse({});
    expect(
      await getVideoAnalytics("t", "UC1", "vid", "2026-01-01", "2026-01-02")
    ).toEqual({
      videoId: "vid",
      views: 0,
      estimatedMinutesWatched: 0,
      averageViewDuration: 0,
      impressions: 0,
      impressionsCtr: 0,
    });
  });

  test("an error throws the API message or the status", async () => {
    fake.respond = () =>
      jsonResponse({ error: { message: "Forbidden scope" } }, 403);
    await expect(
      getVideoAnalytics("t", "UC1", "v", "2026-01-01", "2026-01-02")
    ).rejects.toThrow("Forbidden scope");
    fake.respond = () => new Response("", { status: 500 });
    await expect(
      getVideoAnalytics("t", "UC1", "v", "2026-01-01", "2026-01-02")
    ).rejects.toThrow("YouTube Analytics API error 500");
  });
});

describe("getChannelDailyMetrics", () => {
  test("one entry per day, sorted by the API", async () => {
    fake.respond = () =>
      jsonResponse({
        rows: [
          ["2026-01-01", 10, 200, 0.05],
          ["2026-01-02", 12, 220, 0.054],
        ],
      });

    expect(
      await getChannelDailyMetrics("t", "UC1", "2026-01-01", "2026-01-02")
    ).toEqual([
      { day: "2026-01-01", views: 10, impressions: 200, impressionsCtr: 0.05 },
      { day: "2026-01-02", views: 12, impressions: 220, impressionsCtr: 0.054 },
    ]);
    const params = fake.requests[0]?.url.searchParams;
    expect(params?.get("dimensions")).toBe("day");
    expect(params?.get("sort")).toBe("day");
  });

  test("no rows is an empty list; an error throws", async () => {
    fake.respond = () => jsonResponse({});
    expect(await getChannelDailyMetrics("t", "UC1", "a", "b")).toEqual([]);
    fake.respond = () => jsonResponse({ error: { message: "nope" } }, 401);
    await expect(getChannelDailyMetrics("t", "UC1", "a", "b")).rejects.toThrow(
      "nope"
    );
  });
});

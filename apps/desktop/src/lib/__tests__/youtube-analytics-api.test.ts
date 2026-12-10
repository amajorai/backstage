import { afterEach, describe, expect, test } from "bun:test";
import { getVideoDailyViews, getVideoStats } from "@/lib/youtube-analytics-api";
import { YoutubeApiError } from "@/lib/youtube-api-error";
import { installFakeFetch, jsonResponse } from "@/test-support/fake-fetch";

const fake = installFakeFetch();

afterEach(() => {
  fake.reset();
});

const headers = (...names: string[]) => names.map((name) => ({ name }));

const STAT_HEADERS = headers(
  "views",
  "estimatedMinutesWatched",
  "averageViewDuration",
  "averageViewPercentage",
  "likes",
  "subscribersGained"
);

/** The error a call rejected with, or null when it resolved. */
const failureOf = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => null,
    (error: unknown) => error
  );

describe("getVideoStats", () => {
  test("asks the v2 reports API for the signed-in channel and one video", async () => {
    fake.respond = () =>
      jsonResponse({
        columnHeaders: STAT_HEADERS,
        rows: [[120, 300, 150, 42.5, 9, 3]],
      });

    const stats = await getVideoStats(
      "token",
      "vid1",
      "2026-11-13",
      "2026-12-10"
    );

    expect(stats).toEqual({
      views: 120,
      estimatedMinutesWatched: 300,
      averageViewDuration: 150,
      averageViewPercentage: 42.5,
      likes: 9,
      subscribersGained: 3,
    });
    const request = fake.requests[0];
    const params = request?.url.searchParams;
    expect(request?.url.origin).toBe("https://youtubeanalytics.googleapis.com");
    expect(request?.url.pathname).toBe("/v2/reports");
    expect(request?.method).toBe("GET");
    expect(request?.headers.authorization).toBe("Bearer token");
    expect(params?.get("ids")).toBe("channel==MINE");
    expect(params?.get("filters")).toBe("video==vid1");
    expect(params?.get("startDate")).toBe("2026-11-13");
    expect(params?.get("endDate")).toBe("2026-12-10");
    expect(params?.get("metrics")).toBe(
      "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,subscribersGained"
    );
    // A video dimension would make it a top-videos report.
    expect(params?.has("dimensions")).toBe(false);
  });

  test("never asks for impressions, which the API does not have", async () => {
    fake.respond = () => jsonResponse({ columnHeaders: STAT_HEADERS });
    await getVideoStats("t", "v", "2026-12-01", "2026-12-07");
    expect(fake.requests[0]?.url.searchParams.get("metrics")).not.toContain(
      "impressions"
    );
  });

  test("reads columns by name, whatever their order", async () => {
    fake.respond = () =>
      jsonResponse({
        columnHeaders: headers("likes", "views"),
        rows: [[7, 50]],
      });
    const stats = await getVideoStats("t", "v", "2026-12-01", "2026-12-07");
    expect(stats.views).toBe(50);
    expect(stats.likes).toBe(7);
    expect(stats.subscribersGained).toBe(0);
  });

  test("no rows (no views in the range) is all zeros", async () => {
    fake.respond = () => jsonResponse({ columnHeaders: STAT_HEADERS });
    expect(await getVideoStats("t", "v", "2026-12-01", "2026-12-02")).toEqual({
      views: 0,
      estimatedMinutesWatched: 0,
      averageViewDuration: 0,
      averageViewPercentage: 0,
      likes: 0,
      subscribersGained: 0,
    });
  });

  test("an API that is off becomes analyticsApiOff with its Console link", async () => {
    fake.respond = () =>
      jsonResponse(
        {
          error: {
            code: 403,
            status: "PERMISSION_DENIED",
            errors: [{ reason: "accessNotConfigured" }],
            details: [
              {
                reason: "SERVICE_DISABLED",
                metadata: {
                  service: "youtubeanalytics.googleapis.com",
                  activationUrl:
                    "https://console.developers.google.com/apis/api/youtubeanalytics.googleapis.com/overview?project=1",
                },
              },
            ],
          },
        },
        403
      );
    const error = await failureOf(
      getVideoStats("t", "v", "2026-12-01", "2026-12-02")
    );
    expect(error).toBeInstanceOf(YoutubeApiError);
    expect((error as YoutubeApiError).problem).toBe("analyticsApiOff");
    expect((error as YoutubeApiError).activationUrl).toContain(
      "youtubeanalytics.googleapis.com"
    );
  });

  test("a body that is not JSON is a plain problem with the status", async () => {
    fake.respond = () => new Response("not json", { status: 200 });
    const error = await failureOf(
      getVideoStats("t", "v", "2026-12-01", "2026-12-02")
    );
    expect((error as YoutubeApiError).problem).toBe("other");
    expect((error as YoutubeApiError).status).toBe(200);
  });

  test("no network is offline", async () => {
    fake.respond = () => {
      throw new TypeError("Failed to fetch");
    };
    const error = await failureOf(
      getVideoStats("t", "v", "2026-12-01", "2026-12-02")
    );
    expect((error as YoutubeApiError).problem).toBe("offline");
  });
});

describe("getVideoDailyViews", () => {
  test("one entry per day, by day, for one video", async () => {
    fake.respond = () =>
      jsonResponse({
        columnHeaders: headers("day", "views", "estimatedMinutesWatched"),
        rows: [
          ["2026-12-01", 10, 20],
          ["2026-12-02", 12, 22],
        ],
      });

    const days = await getVideoDailyViews(
      "token",
      "vid1",
      "2026-12-01",
      "2026-12-02"
    );

    expect(days).toEqual([
      { day: "2026-12-01", views: 10, estimatedMinutesWatched: 20 },
      { day: "2026-12-02", views: 12, estimatedMinutesWatched: 22 },
    ]);
    const params = fake.requests[0]?.url.searchParams;
    expect(params?.get("ids")).toBe("channel==MINE");
    expect(params?.get("dimensions")).toBe("day");
    expect(params?.get("sort")).toBe("day");
    expect(params?.get("filters")).toBe("video==vid1");
    expect(params?.get("metrics")).toBe("views,estimatedMinutesWatched");
    expect(params?.get("startDate")).toBe("2026-12-01");
    expect(params?.get("endDate")).toBe("2026-12-02");
  });

  test("no rows is an empty list", async () => {
    fake.respond = () =>
      jsonResponse({ columnHeaders: headers("day", "views") });
    expect(
      await getVideoDailyViews("t", "v", "2026-12-01", "2026-12-02")
    ).toEqual([]);
  });

  test("a missing scope is the scope problem", async () => {
    fake.respond = () =>
      jsonResponse(
        {
          error: { code: 403, errors: [{ reason: "insufficientPermissions" }] },
        },
        403
      );
    const error = await failureOf(
      getVideoDailyViews("t", "v", "2026-12-01", "2026-12-02")
    );
    expect((error as YoutubeApiError).problem).toBe("scope");
  });
});

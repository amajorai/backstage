import { afterAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import {
  fetchReleases,
  getLatestRelease,
  getMaxEntitledVersion,
  isVersionOutsideEntitlement,
  normaliseTag,
  releaseTagUrl,
  semverCompare,
  semverGt,
} from "@/lib/github-releases";
import { installFakeFetch, jsonResponse } from "@/test-support/fake-fetch";

const fake = installFakeFetch();

// The module keeps the list for an hour. Every test runs three hours after the
// one before, in the past, so the list a test reads is always fresh and none
// is still valid for a later file.
const HOUR = 3_600_000;
let clock = Date.UTC(2020, 0, 1);

beforeEach(() => {
  clock += 3 * HOUR;
  setSystemTime(new Date(clock));
  fake.reset();
});

afterAll(() => {
  setSystemTime();
});

const release = (
  tag: string,
  published: string,
  extra: Record<string, unknown> = {}
) => ({
  tag_name: tag,
  published_at: published,
  prerelease: false,
  draft: false,
  html_url: `https://github.com/r/${tag}`,
  body: `notes ${tag}`,
  ...extra,
});

const serve = (list: unknown[]) => {
  fake.respond = () => jsonResponse(list);
};

describe("semver", () => {
  test("normaliseTag and releaseTagUrl take a v or not", () => {
    expect(normaliseTag("v1.2.3")).toBe("1.2.3");
    expect(normaliseTag("1.2.3")).toBe("1.2.3");
    expect(releaseTagUrl("1.2.3")).toBe(releaseTagUrl("v1.2.3"));
    expect(releaseTagUrl("1.2.3")).toEndWith("/releases/tag/v1.2.3");
  });

  test("core numbers compare numerically", () => {
    expect(semverCompare("1.10.0", "1.9.9")).toBe(1);
    expect(semverCompare("v2.0.0", "10.0.0")).toBe(-1);
    expect(semverCompare("1.2.3", "v1.2.3")).toBe(0);
    expect(semverGt("1.2.4", "1.2.3")).toBe(true);
    expect(semverGt("1.2.3", "1.2.3")).toBe(false);
  });

  test("pre-release order follows semver section 11", () => {
    const ordered = [
      "1.0.0-alpha",
      "1.0.0-alpha.1",
      "1.0.0-alpha.beta",
      "1.0.0-beta",
      "1.0.0-beta.2",
      "1.0.0-beta.11",
      "1.0.0-rc.1",
      "1.0.0",
    ];
    for (let i = 0; i < ordered.length - 1; i++) {
      expect(semverCompare(ordered[i] ?? "", ordered[i + 1] ?? "")).toBe(-1);
      expect(semverCompare(ordered[i + 1] ?? "", ordered[i] ?? "")).toBe(1);
    }
  });

  test("a hyphen inside the pre-release is part of it (regression)", () => {
    expect(semverCompare("1.4.0-rc-2", "1.4.0-rc-1")).toBe(1);
    expect(semverCompare("1.4.0-beta-x.1", "1.4.0-beta-x.1")).toBe(0);
    expect(semverCompare("1.4.0-beta-x.1", "1.4.0-beta")).toBe(1);
  });
});

describe("fetchReleases", () => {
  test("drops drafts, pre-releases and tags that are not semver", async () => {
    serve([
      release("v1.2.0", "2024-01-01T00:00:00Z"),
      release("v1.3.0", "2024-02-01T00:00:00Z", { draft: true }),
      release("v1.4.0-beta.1", "2024-03-01T00:00:00Z", { prerelease: true }),
      release("release-2024-01", "2024-01-05T00:00:00Z"),
      { published_at: "2024-01-06T00:00:00Z" },
      release("1.1.0", "2023-12-01T00:00:00Z", { body: undefined }),
    ]);
    const list = await fetchReleases();
    expect(list.map((r) => r.tag_name)).toEqual(["v1.2.0", "1.1.0"]);
    expect(list[1]?.body).toBeNull();
    expect(fake.requests[0]?.url.searchParams.get("per_page")).toBe("100");
    expect(fake.requests[0]?.headers.accept).toBe(
      "application/vnd.github+json"
    );
  });

  test("is read once an hour", async () => {
    serve([release("v1.0.0", "2024-01-01T00:00:00Z")]);
    await fetchReleases();
    setSystemTime(new Date(clock + HOUR - 1));
    await fetchReleases();
    expect(fake.requests).toHaveLength(1);
    setSystemTime(new Date(clock + HOUR + 1));
    await fetchReleases();
    expect(fake.requests).toHaveLength(2);
  });

  test("an error status throws", async () => {
    fake.respond = () => jsonResponse({ message: "rate limited" }, 403);
    await expect(fetchReleases()).rejects.toThrow(
      "GitHub releases fetch failed: 403"
    );
  });
});

describe("entitlement", () => {
  const list = [
    release("v1.0.0", "2024-01-01T00:00:00Z"),
    release("v1.2.0", "2024-06-01T00:00:00Z"),
    release("v1.10.0", "2024-03-01T00:00:00Z"),
    release("v2.0.0-beta.1", "2024-04-01T00:00:00Z", { prerelease: true }),
    release("v2.0.0", "2025-01-01T00:00:00Z"),
  ];

  test("getMaxEntitledVersion is the highest stable version in the window", async () => {
    serve(list);
    expect(await getMaxEntitledVersion(new Date("2024-12-31"))).toBe("1.10.0");
  });

  test("getMaxEntitledVersion is null before the first release", async () => {
    serve(list);
    expect(await getMaxEntitledVersion(new Date("2023-01-01"))).toBeNull();
  });

  test("isVersionOutsideEntitlement compares the release date", async () => {
    serve(list);
    const until = new Date("2024-12-31");
    expect(await isVersionOutsideEntitlement("2.0.0", until)).toBe(true);
    expect(await isVersionOutsideEntitlement("v1.2.0", until)).toBe(false);
    // An unknown version (a local build) is never blocked.
    expect(await isVersionOutsideEntitlement("9.9.9", until)).toBe(false);
  });

  test("getLatestRelease picks by channel and window", async () => {
    serve(list);
    const stable = await getLatestRelease({ includePrerelease: false });
    expect(stable?.tag_name).toBe("v2.0.0");
    const beta = await getLatestRelease({
      includePrerelease: true,
      updatesUntil: new Date("2024-12-31"),
    });
    expect(beta?.tag_name).toBe("v2.0.0-beta.1");
    const none = await getLatestRelease({
      includePrerelease: true,
      updatesUntil: new Date("2023-01-01"),
    });
    expect(none).toBeNull();
  });
});

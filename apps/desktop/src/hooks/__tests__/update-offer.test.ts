import { describe, expect, test } from "bun:test";
import { betaOffer, toManualUpdate, windowOffer } from "@/hooks/update-offer";
import type { GitHubRelease } from "@/lib/github-releases";

const release = (
  tag: string,
  change: Partial<GitHubRelease> = {}
): GitHubRelease => ({
  tag_name: tag,
  published_at: "2026-11-01T00:00:00Z",
  prerelease: tag.includes("-"),
  draft: false,
  html_url: `https://github.com/amajorai/backstage/releases/tag/${tag}`,
  body: "Notes",
  ...change,
});

describe("toManualUpdate", () => {
  test("takes the version without its v, the page, notes and date", () => {
    expect(toManualUpdate(release("v1.6.0-beta.2"))).toEqual({
      version: "1.6.0-beta.2",
      url: "https://github.com/amajorai/backstage/releases/tag/v1.6.0-beta.2",
      body: "Notes",
      date: "2026-11-01T00:00:00Z",
      prerelease: true,
    });
  });

  test("a release without a page link points at its tag page", () => {
    const update = toManualUpdate(
      release("1.5.0", { html_url: "", body: null, published_at: "" })
    );
    expect(update).toEqual({
      version: "1.5.0",
      url: "https://github.com/amajorai/backstage/releases/tag/v1.5.0",
      body: undefined,
      date: undefined,
      prerelease: false,
    });
  });
});

describe("betaOffer", () => {
  test("offers a pre-release newer than the running version", () => {
    expect(betaOffer(release("v1.6.0-beta.1"), "1.5.0", null)?.version).toBe(
      "1.6.0-beta.1"
    );
  });

  test("never offers a stable release, which the silent updater installs", () => {
    expect(betaOffer(release("v1.7.0"), "1.5.0", null)).toBeNull();
  });

  test("no release, or one not newer than what runs, offers nothing", () => {
    expect(betaOffer(null, "1.5.0", null)).toBeNull();
    expect(betaOffer(release("v1.5.0-beta.3"), "1.5.0", null)).toBeNull();
    expect(
      betaOffer(release("v1.6.0-beta.1"), "1.6.0-beta.1", null)
    ).toBeNull();
  });

  test("a later beta of the running beta is offered", () => {
    expect(
      betaOffer(release("v1.6.0-beta.10"), "1.6.0-beta.9", null)?.version
    ).toBe("1.6.0-beta.10");
  });

  test("a beta older than the stable update found is not offered", () => {
    expect(betaOffer(release("v1.6.0-beta.1"), "1.5.0", "1.6.0")).toBeNull();
    expect(betaOffer(release("v1.6.0-beta.1"), "1.5.0", "1.6.0-beta.1")).toBe(
      null
    );
  });

  test("a beta newer than the stable update found is offered as well", () => {
    expect(betaOffer(release("v1.7.0-beta.1"), "1.5.0", "1.6.0")?.version).toBe(
      "1.7.0-beta.1"
    );
  });
});

describe("windowOffer", () => {
  test("offers the window's newest release when it is newer", () => {
    expect(windowOffer(release("v1.5.2"), "1.5.0")?.version).toBe("1.5.2");
    expect(windowOffer(release("v1.6.0-beta.1"), "1.5.0")?.prerelease).toBe(
      true
    );
  });

  test("offers nothing when it is not newer, or there is none", () => {
    expect(windowOffer(release("v1.5.0"), "1.5.0")).toBeNull();
    expect(windowOffer(release("v1.4.9"), "1.5.0")).toBeNull();
    expect(windowOffer(null, "1.5.0")).toBeNull();
  });
});

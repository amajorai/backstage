import { afterEach, expect, test } from "bun:test";
import {
  fetchLatestRelease,
  releaseDate,
  releaseVersion,
} from "./latest-release";
import { DOWNLOAD_ADDRESSES, releaseFiles } from "./release-files";

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("every download stays when GitHub refuses the question", async () => {
  const answers = [
    new Response("rate limit exceeded", { status: 403 }),
    Response.json({ pub_date: "2026-12-31T22:33:39Z", version: "2.0.26" }),
  ];
  globalThis.fetch = Object.assign(
    () => Promise.resolve(answers.shift() as Response),
    realFetch
  );
  const release = await fetchLatestRelease();
  expect(release?.tag_name).toBe("v2.0.26");
  expect(release?.published_at).toBe("2026-12-31T22:33:39Z");
  expect(releaseFiles(release).map((file) => file.address)).toEqual(
    DOWNLOAD_ADDRESSES
  );
});

test("releaseVersion drops the leading v and skips an empty tag", () => {
  expect(releaseVersion({ tag_name: "v2.0.9" })).toBe("2.0.9");
  expect(releaseVersion({ tag_name: "2.1.0" })).toBe("2.1.0");
  expect(releaseVersion({ tag_name: "" })).toBeUndefined();
  expect(releaseVersion(null)).toBeUndefined();
});

test("releaseDate reads the publication date and skips a bad one", () => {
  expect(releaseDate({ published_at: "2026-12-09T10:00:00Z" })).toEqual(
    new Date("2026-12-09T10:00:00Z")
  );
  expect(releaseDate({ published_at: "soon" })).toBeUndefined();
  expect(releaseDate({})).toBeUndefined();
  expect(releaseDate(null)).toBeUndefined();
});

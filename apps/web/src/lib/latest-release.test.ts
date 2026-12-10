import { expect, test } from "bun:test";
import { releaseDate, releaseVersion } from "./latest-release";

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

import { describe, expect, test } from "bun:test";
import { filterCommand } from "./command-filter";

describe("filterCommand", () => {
  test("matches everything for an empty query", () => {
    expect(filterCommand("go-trash", "")).toBe(1);
  });

  test("keeps YouTube results whatever the query", () => {
    expect(filterCommand("yt-video-abc", "zzz")).toBe(1);
  });

  test("needs every query word in the value or keywords", () => {
    const keywords = ["check", "update", "Check for Updates"];
    expect(filterCommand("check-updates", "check for updates", keywords)).toBe(
      1
    );
    expect(filterCommand("check-updates", "check theme", keywords)).toBe(0);
  });

  test("ignores case and extra spaces", () => {
    expect(filterCommand("theme-dark", "  DARK   theme ")).toBe(1);
  });
});

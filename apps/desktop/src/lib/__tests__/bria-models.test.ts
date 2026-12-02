import { describe, expect, test } from "bun:test";
import {
  briaDownloadPercent,
  usableBgRemovalProvider,
} from "@/lib/bria-models";

describe("BRIA availability", () => {
  test("a BRIA choice runs imgly on a build without BRIA", () => {
    expect(usableBgRemovalProvider("briaai", false)).toBe("imgly");
    expect(usableBgRemovalProvider("briaai2", false)).toBe("imgly");
    expect(usableBgRemovalProvider("imgly", false)).toBe("imgly");
  });

  test("every choice is kept on a build with BRIA", () => {
    expect(usableBgRemovalProvider("briaai", true)).toBe("briaai");
    expect(usableBgRemovalProvider("briaai2", true)).toBe("briaai2");
    expect(usableBgRemovalProvider("imgly", true)).toBe("imgly");
  });
});

describe("BRIA download percent", () => {
  test("is a whole percent of the bytes", () => {
    expect(briaDownloadPercent({ downloaded: 0, total: 200 })).toBe(0);
    expect(briaDownloadPercent({ downloaded: 1, total: 3 })).toBe(33);
    expect(briaDownloadPercent({ downloaded: 2, total: 3 })).toBe(67);
    expect(briaDownloadPercent({ downloaded: 200, total: 200 })).toBe(100);
  });

  test("is unknown before progress and when the server sends no size", () => {
    expect(briaDownloadPercent(null)).toBeNull();
    // Rust sends total 0 when the response has no Content-Length.
    expect(briaDownloadPercent({ downloaded: 5000, total: 0 })).toBeNull();
  });
});

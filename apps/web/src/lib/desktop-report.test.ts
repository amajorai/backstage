import { describe, expect, test } from "bun:test";

import { isDesktopReport, parseDesktopReport } from "./desktop-report";

const report = {
  appVersion: "2.0.18",
  errorId: "ab12cd34",
  kind: "error",
  message: "Error: could not save",
  occurredAt: "2026-12-16T08:00:00.000Z",
  os: "Windows 10.0.26300 x86_64",
  page: "gallery",
  source: "desktop",
  stack: "at save (http://tauri.localhost/assets/index-DhX1.js:1:20)",
  steps: ["page: home", "page: gallery"],
};

describe("parseDesktopReport", () => {
  test("keeps the fields it knows and drops the rest", () => {
    expect(
      parseDesktopReport({ ...report, email: "x", userId: "someone else" })
    ).toEqual({ ...report, log: undefined } as never);
  });

  test("keeps a crash of the app or of a window as it is", () => {
    for (const crash of [
      {
        message: "The app crashed: access violation (0xc0000005)",
        page: undefined,
        stack: "at ntdll.dll+0x1234\nthread main",
      },
      {
        message: "The page of the window main ended: crashed (0xc0000005)",
        page: "main",
        stack: undefined,
      },
    ]) {
      const sent = { ...report, ...crash, kind: "crash", steps: undefined };
      expect(parseDesktopReport(sent)).toEqual({
        ...sent,
        log: undefined,
      } as never);
    }
  });

  test("redacts every text again", () => {
    const secret = "sk-ant-api03-abcdefgh12345678";
    const parsed = parseDesktopReport({
      ...report,
      log: `info opened C:\\Users\\Jia\\a.png with ${secret}`,
      message: `me@example.com saw ${secret}`,
      stack: `at x (/Users/jia/app.js:1:2) ${secret}`,
      steps: [`opened /Users/jia/b.png ${secret}`],
    });
    const all = JSON.stringify(parsed);
    for (const gone of [secret, "Jia", "jia", "me@example.com"]) {
      expect(all).not.toContain(gone);
    }
    expect(parsed?.log).toContain("[path].png");
  });

  test("bounds the log to its end and the steps to the last ones", () => {
    const parsed = parseDesktopReport({
      ...report,
      log: `first\n${"line\n".repeat(20_000)}last`,
      steps: Array.from({ length: 50 }, (_, index) => `step ${index}`),
    });
    expect(parsed?.log?.length).toBeLessThanOrEqual(64_000);
    expect(parsed?.log?.endsWith("last")).toBe(true);
    expect(parsed?.steps).toHaveLength(30);
    expect(parsed?.steps?.at(-1)).toBe("step 49");
  });

  test("refuses anything that is not a desktop report", () => {
    expect(isDesktopReport({ ...report, source: undefined })).toBe(false);
    for (const body of [
      null,
      "text",
      { ...report, source: "web" },
      { ...report, kind: "other" },
      { ...report, errorId: "a b c d" },
      { ...report, appVersion: "<b>" },
      { ...report, message: "" },
    ]) {
      expect(parseDesktopReport(body)).toBeNull();
    }
  });
});

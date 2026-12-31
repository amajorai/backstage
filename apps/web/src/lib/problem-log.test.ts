import { describe, expect, spyOn, test } from "bun:test";

import {
  keepProblem,
  notKeptReason,
  parseWhen,
  problemFilter,
  toProblemLine,
} from "./problem-log";

describe("problem log", () => {
  test("a stored line has a real date, the account id and no empty fields", () => {
    expect(
      toProblemLine(
        {
          errorId: "ab12cd34",
          event: "client_error",
          level: "error",
          stack: undefined,
          time: "2026-12-16T08:00:00.000Z",
          userId: "user_1",
        },
        "line one"
      )
    ).toEqual({
      accountId: "user_1",
      at: new Date("2026-12-16T08:00:00.000Z"),
      errorId: "ab12cd34",
      event: "client_error",
      hasLog: true,
      level: "error",
      log: "line one",
    });
  });

  test("searches by either id, the account and the time", () => {
    const since = new Date("2026-12-15T00:00:00Z");
    expect(problemFilter({ account: "user_1", id: "ab12cd34", since })).toEqual(
      {
        $or: [{ errorId: "ab12cd34" }, { requestId: "ab12cd34" }],
        accountId: "user_1",
        at: { $gte: since },
      }
    );
    expect(problemFilter({})).toEqual({});
  });

  test("reads a time ago and a date", () => {
    const now = new Date("2026-12-16T12:00:00Z");
    expect(parseWhen("24h", now)).toEqual(new Date("2026-12-15T12:00:00Z"));
    expect(parseWhen("7d", now)).toEqual(new Date("2026-12-09T12:00:00Z"));
    expect(parseWhen("2026-12-01", now)).toEqual(new Date("2026-12-01"));
    expect(parseWhen("soon", now)).toBeNull();
  });

  test("a site without a database says so, in its answer and in its log", async () => {
    const before = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "";
    const warned: string[] = [];
    const warn = spyOn(console, "warn").mockImplementation((line: unknown) => {
      warned.push(String(line));
    });
    try {
      const reason = await keepProblem({
        errorId: "ab12cd34",
        event: "desktop_error",
        level: "error",
        time: "2026-12-31T08:00:00.000Z",
      });
      expect(reason).toBe("not_set_up");
      expect(warned).toHaveLength(1);
      expect(JSON.parse(warned[0] ?? "")).toMatchObject({
        errorId: "ab12cd34",
        event: "problem_log_not_kept",
        reason: "not_set_up",
      });
    } finally {
      warn.mockRestore();
      if (before !== undefined) {
        process.env.DATABASE_URL = before;
      }
    }
  });

  test("a refused sign-in is told apart from other database errors", () => {
    expect(notKeptReason({ code: 18 })).toBe("no_access");
    expect(notKeptReason({ code: 8000 })).toBe("no_access");
    expect(notKeptReason(new Error("socket closed"))).toBe("failed");
    expect(notKeptReason(undefined)).toBe("failed");
  });
});

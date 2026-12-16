import { describe, expect, test } from "bun:test";

import { parseWhen, problemFilter, toProblemLine } from "./problem-log";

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
});

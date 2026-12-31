import { afterAll, afterEach, expect, spyOn, test } from "bun:test";
import { keepProblem } from "./problem-log";
import type { LogRecord } from "./server-log";

const RECORD: LogRecord = {
  errorId: "ab12cd34",
  event: "desktop_error",
  level: "error",
  time: "2026-12-31T08:00:00.000Z",
};

let answer: Response | Error = Response.json({ kept: true });
const asked: { body: unknown; url: string }[] = [];
const warned: Record<string, unknown>[] = [];
const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
  Object.assign(
    (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
      asked.push({ body: JSON.parse(String(init?.body)), url: String(url) });
      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve(answer);
    },
    { preconnect: globalThis.fetch.preconnect }
  )
);
const warnSpy = spyOn(console, "warn").mockImplementation((line: unknown) => {
  warned.push(JSON.parse(String(line)));
});

afterEach(() => {
  asked.length = 0;
  warned.length = 0;
});
afterAll(() => {
  fetchSpy.mockRestore();
  warnSpy.mockRestore();
});

test("a line and its app log go to the account server", async () => {
  answer = Response.json({ kept: true });
  expect(await keepProblem(RECORD, "app log")).toBeUndefined();
  expect(asked).toHaveLength(1);
  expect(asked[0]?.url).toEndWith("/api/problems");
  expect(asked[0]?.body).toEqual({ log: "app log", record: RECORD });
  expect(warned).toHaveLength(0);
});

test("a line that is not kept says why, in the answer and in the log", async () => {
  const cases = [
    [Response.json({ kept: false, notKept: "full" }), "full"],
    [Response.json({ notKept: "busy" }, { status: 429 }), "busy"],
    [Response.json({ kept: false, notKept: "secret text" }), "failed"],
    [new Response("404 Not Found", { status: 404 }), "failed"],
    [new DOMException("too long", "TimeoutError"), "too_slow"],
    [new TypeError("fetch failed"), "failed"],
  ] as const;
  for (const [given, reason] of cases) {
    answer = given;
    expect(await keepProblem(RECORD)).toBe(reason);
    expect(warned.at(-1)).toMatchObject({ errorId: "ab12cd34", reason });
  }
});

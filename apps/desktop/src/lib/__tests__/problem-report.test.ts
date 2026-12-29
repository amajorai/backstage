import { describe, expect, test } from "bun:test";
import { createAppTrail } from "@/lib/app-trail";
import {
  createOwnReports,
  describedProblem,
  describeThrown,
  newErrorId,
  type ProblemReport,
  sendFailureText,
} from "@/lib/problem-report";

const NOW = new Date("2026-12-30T10:20:30.000Z");
const ERROR_ID = /^[0-9a-f]{8}$/;

function setUp(send?: () => Promise<unknown>) {
  const trail = createAppTrail(() => NOW);
  const sent: ProblemReport[] = [];
  let next = 0;
  const report = createOwnReports({
    newId: () => {
      next += 1;
      return `error-${next}`;
    },
    now: () => NOW,
    send: (problem) => {
      sent.push(problem);
      return send ? send() : Promise.resolve();
    },
    trail,
  });
  return { report, sent, trail };
}

describe("errors the app reports by itself", () => {
  test("carry the stack, the page and the last steps, and no log", () => {
    const { report, sent, trail } = setUp();
    trail.notePage("gallery");
    const id = report("error", new TypeError("x is undefined"));
    expect(id).toBe("error-1");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      errorId: "error-1",
      kind: "error",
      message: "TypeError: x is undefined",
      occurredAt: "2026-12-30T10:20:30.000Z",
      page: "gallery",
      steps: ["10:20:30 opened gallery"],
    });
    expect(sent[0]?.stack).toContain("TypeError");
    expect(sent[0]?.log).toBeUndefined();
  });

  test("go once, and keep the id they had", () => {
    const { report, sent } = setUp();
    const error = new Error("again");
    expect(report("error", error)).toBe("error-1");
    expect(report("rejection", error)).toBe("error-1");
    expect(sent).toHaveLength(1);
  });

  test("stop after twenty different ones", () => {
    const { report, sent } = setUp();
    for (let index = 0; index < 30; index += 1) {
      expect(report("error", `failure ${index}`)).not.toBeNull();
    }
    expect(sent).toHaveLength(20);
  });

  test("leave out what is not a fault of the app", () => {
    const { report, sent } = setUp();
    const aborted = new DOMException("The user stopped it", "AbortError");
    expect(report("rejection", aborted)).toBeNull();
    expect(report("error", "Script error.")).toBeNull();
    expect(
      report("error", "ResizeObserver loop completed with undelivered data")
    ).toBeNull();
    expect(sent).toEqual([]);
  });

  test("never throw when sending fails", async () => {
    const { report } = setUp(() => Promise.reject("telemetry:network"));
    expect(report("error", new Error("offline"))).toBe("error-1");
    await Promise.resolve();
    const broken = setUp(() => {
      throw new Error("no way out");
    });
    expect(broken.report("error", new Error("offline"))).toBeNull();
  });
});

describe("describeThrown", () => {
  test("takes out secrets and paths", () => {
    const { message, stack } = describeThrown(
      new Error(
        "Cannot open C:\\Users\\sam\\clip.mp4, token=not-a-real-token-0123"
      )
    );
    for (const secret of ["sam", "not-a-real-token-0123"]) {
      expect(message).not.toContain(secret);
      expect(stack).not.toContain(secret);
    }
  });

  test("does not copy an unknown object", () => {
    expect(describeThrown({ words: "my notes" })).toEqual({
      message: "A thrown object",
    });
    expect(describeThrown(undefined).message).toBe("A thrown undefined");
    expect(describeThrown({ message: "from a plugin" }).message).toBe(
      "from a plugin"
    );
  });
});

describe("a problem the user describes", () => {
  test("carries their words, redacted, and the log only when attached", () => {
    const trail = createAppTrail(() => NOW);
    const report = describedProblem(
      { text: " It froze, write to sam@example.com " },
      trail,
      NOW
    );
    expect(report.kind).toBe("problem");
    expect(report.message).toBe("It froze, write to [email]");
    expect(report.log).toBeUndefined();
    expect(report.errorId).toMatch(ERROR_ID);
    expect(
      describedProblem({ errorId: "abcd1234", log: "a line", text: "" }, trail)
    ).toMatchObject({
      errorId: "abcd1234",
      log: "a line",
      message: "No description was written.",
    });
  });

  test("fits what the site reads, and keeps the end of the log", () => {
    const log = `${'"\\'.repeat(30_000)}the end`;
    const report = describedProblem({ log, text: "Long" });
    expect(JSON.stringify(report).length).toBeLessThanOrEqual(90_000);
    expect(report.log?.endsWith("the end")).toBe(true);
  });
});

test("an error id is short and new each time", () => {
  expect(newErrorId()).toMatch(ERROR_ID);
  expect(newErrorId()).not.toBe(newErrorId());
});

test("a report that did not arrive says what to do", () => {
  expect(sendFailureText("telemetry:rate_limited")).toContain("Wait a minute");
  expect(sendFailureText("telemetry:network")).toContain("connection");
  expect(sendFailureText(new Error("unavailable"))).toContain("cannot send");
});

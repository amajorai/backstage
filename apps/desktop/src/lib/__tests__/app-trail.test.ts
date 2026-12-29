import { describe, expect, test } from "bun:test";
import { cleanText, createAppTrail } from "@/lib/app-trail";

const MAX_TEXT = 1000;
const AT = "2026-12-30T10:20:30.000Z";
const trail = () => createAppTrail(() => new Date(AT));

describe("the app trail", () => {
  test("keeps log lines with their fields and errors", () => {
    const { log, noteLog } = trail();
    noteLog("info", "[Export] Started", { frames: 90 });
    noteLog("error", "[Export] Failed", { err: new Error("no encoder") });
    const [first, second] = log().split("\n");
    expect(first).toBe(`${AT} info [Export] Started {"frames":90}`);
    expect(second).toContain("no encoder");
  });

  test("keeps no debug lines", () => {
    const { log, noteLog, steps } = trail();
    noteLog("debug", "[Export] Frame 1");
    expect(log()).toBe("");
    expect(steps()).toEqual([]);
  });

  test("never keeps a secret, an address or a path", () => {
    const { log, noteLog, steps } = trail();
    noteLog("warn", "Cannot open C:\\Users\\sam\\clip.mp4", {
      from: "sam@example.com",
      path: "/Users/sam/Movies/clip.mov",
      token: "not-a-real-token-0123",
    });
    const kept = `${log()}\n${steps().join("\n")}`;
    for (const secret of ["sam", "not-a-real-token-0123", "clip"]) {
      expect(kept).not.toContain(secret);
    }
  });

  test("survives fields that cannot be written", () => {
    const { log, noteLog } = trail();
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    noteLog("info", "Loop", loop);
    expect(log()).toContain("Loop");
  });

  test("remembers the page and the last thirty steps", () => {
    const { noteLog, notePage, page, steps } = trail();
    notePage("gallery");
    notePage("gallery");
    expect(steps()).toEqual(["10:20:30 opened gallery"]);
    notePage("video");
    expect(page()).toBe("video");
    for (let index = 0; index < 40; index += 1) {
      noteLog("info", `step ${index} ${"x".repeat(300)}`);
    }
    expect(steps()).toHaveLength(30);
    expect(steps().every((step) => step.length <= 200)).toBe(true);
    expect(steps().at(-1)).toContain("step 39");
  });

  test("gives the end of the log in whole lines", () => {
    const { log, noteLog } = trail();
    for (let index = 0; index < 600; index += 1) {
      noteLog("info", `line ${index}`);
    }
    const lines = log().split("\n");
    expect(lines).toHaveLength(500);
    expect(lines.at(-1)).toBe(`${AT} info line 599`);
    const short = log(100).split("\n");
    expect(short).toHaveLength(2);
    expect(short[0]?.startsWith(AT)).toBe(true);
  });
});

test("an error of JSON.parse loses the text it quotes", () => {
  expect(
    cleanText(
      `Unexpected token 'h', "hello my notes" is not valid JSON`,
      MAX_TEXT
    )
  ).toBe("Unexpected token 'h', [text] is not valid JSON");
  expect(
    cleanText(`JSON Parse error: Unexpected identifier "hello"`, MAX_TEXT)
  ).toBe("JSON Parse error: Unexpected identifier [text]");
});

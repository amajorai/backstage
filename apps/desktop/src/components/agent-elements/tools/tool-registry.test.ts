import { describe, expect, test } from "bun:test";
import { toolRegistry } from "./tool-registry";

const done = (input: object, output?: unknown) => ({
  state: "output-available",
  input,
  output,
});
const running = (input: object) => ({ state: "input-available", input });

function meta(type: string) {
  const entry = toolRegistry[type];
  if (!entry) {
    throw new Error(`missing ${type}`);
  }
  return entry;
}

describe("toolRegistry", () => {
  test("titles follow the pending and finished state", () => {
    expect(meta("tool-Read").title(running({}))).toBe("Reading");
    expect(meta("tool-Read").title(done({}))).toBe("Read");
    expect(meta("tool-Bash").title({ state: "output-error" })).toBe(
      "Ran command"
    );
    expect(meta("tool-Task").title(running({ subagent_type: "Plan" }))).toBe(
      "Running Plan"
    );
    expect(meta("tool-Agent").title(done({}))).toBe("Agent completed");
  });

  test("subtitles truncate long text with an ellipsis", () => {
    const description = "d".repeat(60);
    expect(meta("tool-Task").subtitle?.(done({ description }))).toBe(
      `${"d".repeat(47)}...`
    );
    expect(meta("tool-WebSearch").subtitle?.(done({ query: "short" }))).toBe(
      "short"
    );
  });

  test("file tools show the file name and edit shows diff stats", () => {
    expect(
      meta("tool-Write").subtitle?.(done({ file_path: "/a/b/new.ts" }))
    ).toBe("new.ts");
    expect(meta("tool-Edit").title(done({ file_path: "/a/b/c.ts" }))).toBe(
      "c.ts"
    );
    expect(
      meta("tool-Edit").subtitle?.(
        done({ old_string: "a\nb", new_string: "a\nc\nd" })
      )
    ).toBe("+2 -1");
    expect(meta("tool-Edit").subtitle?.(running({ old_string: "a" }))).toBe("");
  });

  test("command subtitles join continued lines and shorten home paths", () => {
    expect(
      meta("tool-Bash").subtitle?.(
        done({ command: "ls\\\n  /Users/me/repo/src/lib/a.ts" })
      )
    ).toBe("ls src/lib/a.ts");
    expect(
      meta("tool-BashOutput").subtitle?.(done({ command: "ls" }, " out "))
    ).toBe("out");
  });
});

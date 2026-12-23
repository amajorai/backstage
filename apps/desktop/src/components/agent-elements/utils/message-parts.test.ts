import { describe, expect, test } from "bun:test";
import type { UIMessage } from "ai";
import {
  collectNestedTools,
  formatTimestamp,
  getLastAssistantHasContent,
  getLastUserMessageId,
  getTextFromParts,
  groupMessagesIntoTurns,
  isV5ToolPart,
  normalizeMessages,
} from "./message-parts";

function message(
  id: string,
  role: UIMessage["role"],
  parts: unknown[] = []
): UIMessage {
  return { id, role, parts } as UIMessage;
}

const text = (value: string) => ({ type: "text" as const, text: value });

describe("normalizeMessages", () => {
  test("turns a content-only message into one text part", () => {
    const raw = {
      id: "1",
      role: "user",
      content: "hi",
    } as unknown as UIMessage;
    expect(normalizeMessages([raw])[0]?.parts).toEqual([text("hi")]);
  });

  test("returns the same array when nothing changes", () => {
    const list = [message("1", "user", [text("hi")])];
    expect(normalizeMessages(list)).toBe(list);
  });
});

describe("message lookups", () => {
  const list = [
    message("u1", "user", [text("a")]),
    message("a1", "assistant", [text("  ")]),
  ];

  test("finds the last user message id", () => {
    expect(getLastUserMessageId(list)).toBe("u1");
    expect(getLastUserMessageId([])).toBeNull();
  });

  test("treats whitespace-only assistant text as no content", () => {
    expect(getLastAssistantHasContent(list)).toBe(false);
    const withTool = [
      ...list,
      message("a2", "assistant", [{ type: "tool-Bash" }]),
    ];
    expect(getLastAssistantHasContent(withTool)).toBe(true);
  });
});

describe("parts", () => {
  test("recognizes v5 tool parts", () => {
    expect(isV5ToolPart({ type: "dynamic-tool" })).toBe(true);
    expect(isV5ToolPart({ type: "tool-Edit" })).toBe(true);
    expect(isV5ToolPart(text("x"))).toBe(false);
  });

  test("joins only the text parts", () => {
    expect(
      getTextFromParts([text("a"), { type: "tool-X" }, text("b")], "\n")
    ).toBe("a\nb");
  });
});

describe("groupMessagesIntoTurns", () => {
  test("starts a turn at each user message", () => {
    const turns = groupMessagesIntoTurns([
      message("a0", "assistant"),
      message("u1", "user"),
      message("a1", "assistant"),
      message("a2", "assistant"),
    ]);
    expect(
      turns.map((t) => [t.userMsg?.id, t.assistantMsgs.map((m) => m.id)])
    ).toEqual([
      [undefined, ["a0"]],
      ["u1", ["a1", "a2"]],
    ]);
  });
});

describe("collectNestedTools", () => {
  test("groups subagent tool calls under their Task or Agent call", () => {
    const parts = [
      { type: "tool-Task", toolCallId: "t1" },
      { type: "tool-Bash", toolCallId: "t1:1" },
      { type: "tool-TaskOutput", toolCallId: "t1:2" },
      { type: "tool-Agent", toolCallId: "t2" },
      { type: "tool-Read", toolCallId: "t2:1" },
      { type: "tool-Read", toolCallId: "other:1" },
    ];
    const { byParent, nestedIds } = collectNestedTools(parts);
    expect(byParent.get("t1")?.map((p) => p.toolCallId)).toEqual(["t1:1"]);
    expect(byParent.get("t2")?.map((p) => p.toolCallId)).toEqual(["t2:1"]);
    expect([...nestedIds]).toEqual(["t1:1", "t2:1"]);
  });
});

describe("formatTimestamp", () => {
  const now = new Date("2026-12-01T15:00:00Z");

  test("shows the time for today", () => {
    const sent = new Date("2026-12-01T09:05:00Z");
    expect(formatTimestamp(sent, "UTC", now)).toBe("9:05 AM");
    expect(formatTimestamp(sent, "Asia/Singapore", now)).toBe("5:05 PM");
  });

  test("shows the date for other days", () => {
    const sent = new Date("2026-11-03T09:05:00Z");
    expect(formatTimestamp(sent, "UTC", now)).toBe("Nov 3");
  });

  test("the zone decides which day it is", () => {
    const sent = new Date("2026-11-30T20:00:00Z");
    expect(formatTimestamp(sent, "UTC", now)).toBe("Nov 30");
    expect(formatTimestamp(sent, "Asia/Singapore", now)).toBe("4:00 AM");
  });
});

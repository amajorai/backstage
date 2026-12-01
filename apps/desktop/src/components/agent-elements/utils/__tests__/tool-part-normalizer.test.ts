import { describe, expect, test } from "bun:test";
import {
  normalizeAssistantToolParts,
  normalizeToolPart,
} from "../tool-part-normalizer";

describe("normalizeToolPart", () => {
  test("JSON object and array text in input, output and result is parsed", () => {
    const part = {
      type: "tool-search",
      input: ' {"query":"cats"} ',
      output: "[1,2]",
      result: '{"ok":true}',
      state: "output-available",
    };
    expect(normalizeToolPart(part)).toEqual({
      type: "tool-search",
      input: { query: "cats" },
      output: [1, 2],
      result: { ok: true },
      state: "output-available",
    });
  });

  test("plain text, JSON scalars and broken JSON stay as they are", () => {
    const part = {
      type: "tool-echo",
      input: "hello",
      output: "42",
      result: "{ not json",
    };
    expect(normalizeToolPart(part)).toBe(part);
  });

  test("blank text and values that are already objects are kept", () => {
    const input = { query: "x" };
    const part = { type: "tool-a", input, output: "   " };
    const normalized = normalizeToolPart(part);
    expect(normalized).toBe(part);
  });

  test("only the changed field is replaced; the part itself is not mutated", () => {
    const part = { type: "tool-a", input: '{"a":1}', output: "done" };
    const normalized = normalizeToolPart(part) as typeof part;
    expect(normalized).not.toBe(part);
    expect(normalized.output).toBe("done");
    expect(part.input).toBe('{"a":1}');
  });

  test("parts that are not tool parts are returned untouched", () => {
    const text = { type: "text", text: '{"a":1}', input: '{"a":1}' };
    expect(normalizeToolPart(text)).toBe(text);
    expect(normalizeToolPart(null)).toBeNull();
    expect(normalizeToolPart("tool-x")).toBe("tool-x");
    const untyped = { input: "{}" };
    expect(normalizeToolPart(untyped)).toBe(untyped);
  });
});

describe("normalizeAssistantToolParts", () => {
  test("returns the same array when nothing changed", () => {
    const parts = [{ type: "text", text: "hi" }, { type: "tool-a", input: {} }];
    expect(normalizeAssistantToolParts(parts)).toBe(parts);
  });

  test("returns a new array with the changed parts replaced", () => {
    const text = { type: "text", text: "hi" };
    const parts = [text, { type: "tool-a", input: '{"q":1}' }];
    const normalized = normalizeAssistantToolParts(parts);
    expect(normalized).not.toBe(parts);
    expect(normalized[0]).toBe(text);
    expect(normalized[1]).toEqual({ type: "tool-a", input: { q: 1 } });
  });
});

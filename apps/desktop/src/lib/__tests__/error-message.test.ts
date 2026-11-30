import { describe, expect, test } from "bun:test";
import { messageOf } from "@/lib/error-message";

describe("messageOf", () => {
  test("uses the message of an Error", () => {
    expect(messageOf(new TypeError("bad input"))).toBe("bad input");
  });

  test("passes a thrown string through", () => {
    expect(messageOf("disk full")).toBe("disk full");
  });

  test("turns any other value into text", () => {
    expect(messageOf(42)).toBe("42");
    expect(messageOf(null)).toBe("null");
    expect(messageOf({ toString: () => "custom" })).toBe("custom");
  });
});

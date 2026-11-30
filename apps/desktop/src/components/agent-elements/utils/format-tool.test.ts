import { describe, expect, test } from "bun:test";
import { getToolStatus, isAwaitingOutput } from "./format-tool";

describe("isAwaitingOutput", () => {
  test("is true until the part has output or an error", () => {
    expect(isAwaitingOutput({ state: "input-streaming" })).toBe(true);
    expect(isAwaitingOutput({ state: "input-available" })).toBe(true);
    expect(isAwaitingOutput({})).toBe(true);
    expect(isAwaitingOutput({ state: "output-available" })).toBe(false);
    expect(isAwaitingOutput({ state: "output-error" })).toBe(false);
  });
});

describe("getToolStatus", () => {
  test("a waiting part is pending while streaming and interrupted after", () => {
    const part = { state: "input-available" };
    expect(getToolStatus(part, "streaming").isPending).toBe(true);
    expect(getToolStatus(part, "ready").isInterrupted).toBe(true);
    expect(getToolStatus(part).isInterrupted).toBe(false);
  });

  test("an output with success false counts as an error", () => {
    const status = getToolStatus({
      state: "output-available",
      output: { success: false },
    });
    expect(status.isError).toBe(true);
    expect(status.isSuccess).toBe(false);
  });
});

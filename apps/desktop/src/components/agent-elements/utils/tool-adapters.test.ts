import { describe, expect, test } from "bun:test";
import { mapToolPartToStep, toolNameFromPart } from "./tool-adapters";

describe("mapToolPartToStep", () => {
  test("maps a finished v5 part to a complete step", () => {
    const { step, stepState } = mapToolPartToStep(
      {
        toolCallId: "call-1",
        state: "output-available",
        input: { command: "ls -la" },
        output: { stdout: "ok", exitCode: 0 },
      },
      "Bash",
      "bash"
    );
    expect(stepState).toBe("complete");
    expect(step.id).toBe("call-1");
    expect(step.bashCommand).toBe("ls -la");
    expect(step.bashOutput).toBe("ok");
    expect(step.bashSuccess).toBe(true);
  });

  test("falls back to legacy args, part id and the fallback id", () => {
    const fromId = mapToolPartToStep(
      { id: "part-7", state: "input-streaming", args: { query: "cats" } },
      "WebSearch",
      "search"
    );
    expect(fromId.step.id).toBe("part-7");
    expect(fromId.step.searchQuery).toBe("cats");
    expect(fromId.stepState).toBe("animating");

    const fallback = mapToolPartToStep({}, "Thinking", "thinking");
    expect(fallback.step.id).toBe("thinking");
    expect(fallback.stepState).toBe("animating");
  });

  test("streams no output until the part has a result", () => {
    const { step } = mapToolPartToStep(
      { state: "input-available", input: { command: "pwd" }, output: "x" },
      "Bash",
      "bash"
    );
    expect(step.bashOutput).toBeUndefined();
  });
});

describe("toolNameFromPart", () => {
  test("strips the tool- prefix or uses the fallback", () => {
    expect(toolNameFromPart({ type: "tool-Write" }, "Edit")).toBe("Write");
    expect(toolNameFromPart({}, "Edit")).toBe("Edit");
    expect(toolNameFromPart({ type: "tool-" }, "WebSearch")).toBe("WebSearch");
  });
});

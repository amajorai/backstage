import { beforeEach, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { answerToolCall } = await import("@/lib/agent-tools/channel");

let answers: unknown[] = [];

beforeEach(() => {
  answers = [];
  fake.commands.set("agent_tool_result", (args) => {
    answers.push(args);
    return null;
  });
});

// Rust waits for the answer of a call, so a call that cannot run needs one too.
test("a call to a tool this build does not have is answered once, as failed", async () => {
  await answerToolCall({
    arguments: {},
    callId: "call-1",
    toolName: "no_such_tool",
  });
  expect(answers).toHaveLength(1);
  expect(answers[0]).toMatchObject({
    callId: "call-1",
    outcome: { isError: true },
  });
});

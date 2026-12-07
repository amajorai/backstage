import { describe, expect, test } from "bun:test";
import { MockLanguageModelV3 } from "ai/test";
import type { ToolManifestEntry } from "@/lib/agent-tools/manifest";
import { fail, ok, type ToolOutcome } from "@/lib/agent-tools/types";
import {
  BACKSTAGE_AGENT_INSTRUCTIONS,
  runBackstageAgentTurn,
  toModelMessages,
  toModelOutput,
} from "../backstage-agent";

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

const toolCallStep = (toolName: string, input: Record<string, unknown>) => ({
  content: [
    {
      type: "tool-call" as const,
      toolCallId: `call-${toolName}`,
      toolName,
      input: JSON.stringify(input),
    },
  ],
  finishReason: { unified: "tool-calls" as const, raw: "tool_calls" },
  usage,
  warnings: [],
});

const textStep = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: "stop" },
  usage,
  warnings: [],
});

type LanguageModelV3CallOptions = Parameters<
  MockLanguageModelV3["doGenerate"]
>[0];

const ADD_TEXT_TOOL: ToolManifestEntry = {
  name: "backstage_add_text_layer",
  title: "Add text layer",
  description: "Adds a text layer to the open project.",
  executor: "webview",
  risk: "write",
  timeoutMs: 10_000,
  inputSchema: {
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
    additionalProperties: false,
  },
};

/** A fake model that answers each call with the next scripted step. */
const scriptedModel = (
  steps: ReturnType<typeof textStep | typeof toolCallStep>[]
) => {
  const calls: LanguageModelV3CallOptions[] = [];
  let index = 0;
  const model = new MockLanguageModelV3({
    doGenerate: (options) => {
      calls.push(options);
      const step = steps[Math.min(index, steps.length - 1)];
      index += 1;
      return Promise.resolve(step);
    },
  });
  return { model, calls };
};

/** The tool results the model was shown on a later call. */
const toolResultsIn = (options: LanguageModelV3CallOptions) =>
  options.prompt.flatMap((message) =>
    message.role === "tool"
      ? message.content.filter((part) => part.type === "tool-result")
      : []
  );

describe("Backstage agent tool loop", () => {
  test("runs the tool the model asks for and shows the model its result", async () => {
    const { model, calls } = scriptedModel([
      toolCallStep("backstage_add_text_layer", { text: "Hello" }),
      textStep("Added a text layer that says Hello."),
    ]);
    const ran: { name: string; args: Record<string, unknown> }[] = [];
    const reply = await runBackstageAgentTurn({
      model,
      history: [{ role: "user", content: "Add a Hello text" }],
      tools: [ADD_TEXT_TOOL],
      runTool: (name, args) => {
        ran.push({ name, args });
        return Promise.resolve(ok({ layerId: "layer-7" }));
      },
    });

    expect(ran).toEqual([
      { name: "backstage_add_text_layer", args: { text: "Hello" } },
    ]);
    expect(reply.text).toBe("Added a text layer that says Hello.");
    expect(reply.toolCalls).toEqual(["backstage_add_text_layer"]);

    expect(calls).toHaveLength(2);
    const offered = calls[0].tools ?? [];
    expect(offered.map((entry) => entry.name)).toEqual([
      "backstage_add_text_layer",
    ]);
    const shown = JSON.stringify(toolResultsIn(calls[1]));
    expect(shown).toContain("layer-7");
  });

  test("a refused tool reaches the model as an error, and the loop goes on", async () => {
    const { model, calls } = scriptedModel([
      toolCallStep("backstage_add_text_layer", { text: "x" }),
      textStep("You refused that, so I left the project as it was."),
    ]);
    const reply = await runBackstageAgentTurn({
      model,
      history: [{ role: "user", content: "Add x" }],
      tools: [ADD_TEXT_TOOL],
      runTool: () =>
        Promise.resolve(
          fail("The user refused backstage_add_text_layer in Backstage.")
        ),
    });
    expect(reply.text).toContain("refused");
    const results = toolResultsIn(calls[1]);
    expect(results).toHaveLength(1);
    expect(results[0].output).toEqual({
      type: "error-text",
      value: "The user refused backstage_add_text_layer in Backstage.",
    });
  });

  test("stops after the step limit even if the model keeps calling tools", async () => {
    const { model, calls } = scriptedModel([
      toolCallStep("backstage_add_text_layer", { text: "again" }),
    ]);
    let runs = 0;
    await runBackstageAgentTurn({
      model,
      history: [{ role: "user", content: "loop" }],
      tools: [ADD_TEXT_TOOL],
      maxSteps: 3,
      runTool: () => {
        runs += 1;
        return Promise.resolve(ok());
      },
    });
    expect(calls).toHaveLength(3);
    expect(runs).toBe(3);
  });

  test("sends the instructions and the whole conversation", async () => {
    const { model, calls } = scriptedModel([textStep("Hi")]);
    await runBackstageAgentTurn({
      model,
      history: [
        { role: "user", content: "first" },
        { role: "assistant", content: "answer" },
        { role: "user", content: "second" },
      ],
      tools: [],
      runTool: () => Promise.resolve(ok()),
    });
    const prompt = calls[0].prompt;
    expect(prompt[0]).toEqual({
      role: "system",
      content: BACKSTAGE_AGENT_INSTRUCTIONS,
    });
    expect(prompt.slice(1).map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
    ]);
    expect(JSON.stringify(prompt.at(-1))).toContain("second");
  });
});

describe("tool result conversion", () => {
  test("text and images become content parts the model can read", () => {
    const outcome: ToolOutcome = {
      isError: false,
      content: [
        { type: "image", data: "aGVsbG8=", mimeType: "image/png" },
        { type: "text", text: '{"success":true}' },
      ],
    };
    expect(toModelOutput(outcome)).toEqual({
      type: "content",
      value: [
        { type: "image-data", data: "aGVsbG8=", mediaType: "image/png" },
        { type: "text", text: '{"success":true}' },
      ],
    });
  });

  test("an error without text still tells the model it failed", () => {
    expect(toModelOutput({ isError: true, content: [] })).toEqual({
      type: "error-text",
      value: "The tool failed.",
    });
  });

  test("empty turns are not sent", () => {
    expect(
      toModelMessages([
        { role: "user", content: "  " },
        { role: "assistant", content: "ok" },
      ])
    ).toEqual([{ role: "assistant", content: "ok" }]);
  });
});

// The Backstage agent: an AI SDK tool loop on any API key provider, for users
// whose provider has no agent CLI. It sees the same tools the ACP agents get
// (the manifests in `src-tauri/tools/`) and runs every call through
// `runTool`, which in the app is Rust's in-app dispatch: argument checks,
// the user's tool policy and the permission prompts all apply there. Nothing
// here decides permissions.

import {
  jsonSchema,
  type LanguageModel,
  type ModelMessage,
  stepCountIs,
  ToolLoopAgent,
  type ToolSet,
  tool,
} from "ai";
import type { ToolManifestEntry } from "@/lib/agent-tools/manifest";
import type { ToolOutcome } from "@/lib/agent-tools/types";

export const BACKSTAGE_AGENT_INSTRUCTIONS =
  "You are the Backstage agent, the assistant inside Backstage, a desktop app for thumbnails, images, screen recordings and video editing. " +
  "You can control the app for the user through the available tools: open and create projects, add or change layers, edit clips, start recordings, and more. " +
  "When the user asks you to do something in the app, take the action with the tools rather than only describing it. " +
  "If a tool is refused, tell the user and do not retry it right away. Keep replies concise.";

export const DEFAULT_MAX_STEPS = 12;

export type ToolRunner = (
  name: string,
  args: Record<string, unknown>
) => Promise<ToolOutcome>;

export interface ChatTurn {
  content: string;
  role: "user" | "assistant";
}

type ToolResultOutput =
  | { type: "error-text"; value: string }
  | {
      type: "content";
      value: Array<
        | { type: "text"; text: string }
        | { type: "image-data"; data: string; mediaType: string }
      >;
    };

/** What the model is shown for a tool result: text and images, or the error text. */
export const toModelOutput = (outcome: ToolOutcome): ToolResultOutput => {
  if (outcome.isError) {
    const text = outcome.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    return { type: "error-text", value: text || "The tool failed." };
  }
  return {
    type: "content",
    value: outcome.content.map((part) =>
      part.type === "text"
        ? { type: "text" as const, text: part.text }
        : {
            type: "image-data" as const,
            data: part.data,
            mediaType: part.mimeType,
          }
    ),
  };
};

const isOutcome = (value: unknown): value is ToolOutcome =>
  typeof value === "object" &&
  value !== null &&
  Array.isArray((value as ToolOutcome).content) &&
  typeof (value as ToolOutcome).isError === "boolean";

/** One AI SDK tool per manifest entry, each executed by `runTool`. */
export const buildBackstageTools = (
  entries: readonly ToolManifestEntry[],
  runTool: ToolRunner
): ToolSet => {
  const tools: ToolSet = {};
  for (const entry of entries) {
    tools[entry.name] = tool({
      description: `${entry.title}. ${entry.description}`,
      inputSchema: jsonSchema<Record<string, unknown>>(entry.inputSchema),
      execute: (input) => runTool(entry.name, input ?? {}),
      toModelOutput: ({ output }) =>
        isOutcome(output)
          ? toModelOutput(output)
          : { type: "error-text", value: "The tool returned nothing." },
    });
  }
  return tools;
};

export const toModelMessages = (turns: readonly ChatTurn[]): ModelMessage[] =>
  turns
    .filter((turn) => turn.content.trim().length > 0)
    .map((turn) => ({ role: turn.role, content: turn.content }));

export interface BackstageAgentTurn {
  abortSignal?: AbortSignal;
  /** The conversation so far, ending with the user's new message. */
  history: readonly ChatTurn[];
  maxSteps?: number;
  model: LanguageModel;
  runTool: ToolRunner;
  tools: readonly ToolManifestEntry[];
}

export interface BackstageAgentReply {
  text: string;
  /** Tool names in the order the model called them. */
  toolCalls: string[];
}

export const runBackstageAgentTurn = async (
  turn: BackstageAgentTurn
): Promise<BackstageAgentReply> => {
  const agent = new ToolLoopAgent({
    model: turn.model,
    instructions: BACKSTAGE_AGENT_INSTRUCTIONS,
    tools: buildBackstageTools(turn.tools, turn.runTool),
    stopWhen: stepCountIs(turn.maxSteps ?? DEFAULT_MAX_STEPS),
  });
  const result = await agent.generate({
    messages: toModelMessages(turn.history),
    abortSignal: turn.abortSignal,
  });
  return {
    text: result.text,
    toolCalls: result.steps.flatMap((step) =>
      step.toolCalls.map((call) => call.toolName)
    ),
  };
};

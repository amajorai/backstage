import type { UIMessage } from "ai";
import { formatInTimeZone, isSameDayInTimeZone } from "@/lib/time-zone";
import type { ToolPart } from "../types";

/** One user message and the assistant messages that answer it. */
export interface MessageTurn {
  assistantMsgs: UIMessage[];
  userMsg?: UIMessage;
}

const TIME: Intl.DateTimeFormatOptions = {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
};
const DATE: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isTextPart(
  part: unknown
): part is { type: "text"; text: string } {
  return (
    isRecord(part) && part.type === "text" && typeof part.text === "string"
  );
}

export function isErrorPart(
  part: unknown
): part is { type: "error"; title?: string; message: string } {
  return (
    isRecord(part) && part.type === "error" && typeof part.message === "string"
  );
}

/** AI SDK v5 tool part: "dynamic-tool" or "tool-<Name>". */
export function isV5ToolPart(part: unknown): part is ToolPart {
  if (!isRecord(part)) {
    return false;
  }
  const partType = part.type;
  return (
    partType === "dynamic-tool" ||
    (typeof partType === "string" && partType.startsWith("tool-"))
  );
}

/** Task (and its newer name Agent) runs a subagent whose tool calls nest under it. */
export function isSubagentPart(part: ToolPart): boolean {
  return part.type === "tool-Task" || part.type === "tool-Agent";
}

export function getTextFromParts(parts: unknown[], joiner: string): string {
  return parts
    .filter(isTextPart)
    .map((part) => part.text)
    .join(joiner);
}

/** Gives messages that only carry `content` or `text` a single text part. */
export function normalizeMessages(messages: UIMessage[]): UIMessage[] {
  let changed = false;
  const normalized = messages.map((message) => {
    if (Array.isArray(message.parts) && message.parts.length > 0) {
      return message;
    }
    const raw = message as { content?: string; text?: string };
    const content = raw.content ?? raw.text;
    if (typeof content !== "string" || !content) {
      return message;
    }
    changed = true;
    return {
      ...message,
      parts: [{ type: "text", text: content }],
    } as UIMessage;
  });
  return changed ? normalized : messages;
}

function findLastByRole(messages: UIMessage[], role: UIMessage["role"]) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === role) {
      return messages[i];
    }
  }
  return undefined;
}

/** Whether the latest assistant message shows text or a tool call yet. */
export function getLastAssistantHasContent(messages: UIMessage[]): boolean {
  const parts = findLastByRole(messages, "assistant")?.parts ?? [];
  return parts.some((part) =>
    isTextPart(part) ? part.text.trim().length > 0 : isV5ToolPart(part)
  );
}

export function getLastUserMessageId(messages: UIMessage[]): string | null {
  return findLastByRole(messages, "user")?.id ?? null;
}

/** Time of day for today's messages, otherwise "Mon D". */
export function formatTimestamp(
  date: Date,
  timeZone: string,
  now = new Date()
): string {
  const today = isSameDayInTimeZone(date, now, timeZone);
  return formatInTimeZone(date, timeZone, today ? TIME : DATE, "en-US");
}

/** Groups flat messages into turns (user message + following assistant messages). */
export function groupMessagesIntoTurns(messages: UIMessage[]): MessageTurn[] {
  const turns: MessageTurn[] = [];
  let current: MessageTurn | null = null;

  for (const msg of messages) {
    if (msg.role === "user") {
      if (current) {
        turns.push(current);
      }
      current = { userMsg: msg, assistantMsgs: [] };
    } else if (msg.role === "assistant") {
      if (!current) {
        current = { assistantMsgs: [] };
      }
      current.assistantMsgs.push(msg);
    }
  }
  if (current) {
    turns.push(current);
  }
  return turns;
}

/**
 * Tool calls made inside a subagent carry the ids "<parentId>:<n>". Returns
 * them grouped by the parent subagent call, plus the set of nested ids so
 * they are not rendered a second time at the top level.
 */
export function collectNestedTools(parts: unknown[]) {
  const toolParts = parts.filter(isV5ToolPart);
  const subagentIds = new Set(
    toolParts
      .filter((p) => isSubagentPart(p) && typeof p.toolCallId === "string")
      .map((p) => p.toolCallId)
  );
  const byParent = new Map<string, ToolPart[]>();
  const nestedIds = new Set<string>();

  for (const part of toolParts) {
    if (part.type === "tool-TaskOutput") {
      continue;
    }
    if (!part.toolCallId?.includes(":")) {
      continue;
    }
    const parentId = part.toolCallId.split(":")[0];
    if (!subagentIds.has(parentId)) {
      continue;
    }
    byParent.set(parentId, [...(byParent.get(parentId) ?? []), part]);
    nestedIds.add(part.toolCallId);
  }
  return { byParent, nestedIds };
}

import type { UIMessage } from "ai";
import type React from "react";
import { useMemo } from "react";
import { ErrorMessage } from "../error-message";
import { Markdown } from "../markdown";
import type { ToolRendererMap, ToolRendererProps } from "../types";
import {
  collectNestedTools,
  getTextFromParts,
  isErrorPart,
  isSubagentPart,
  isTextPart,
  isV5ToolPart,
} from "../utils/message-parts";
import { normalizeAssistantToolParts } from "../utils/tool-part-normalizer";
import { type CopyHighlight, MessageToolbar } from "./message-toolbar";

/** How assistant parts render; the same for every message of a list. */
export type AssistantPartOptions = {
  suppressQuestionTool: boolean;
  ToolRenderer: React.ComponentType<ToolRendererProps>;
  toolRenderers?: ToolRendererMap;
};

/** Text, error and tool parts of one assistant message. */
function AssistantMessage({
  msg,
  chatStatus,
  options,
}: {
  msg: UIMessage;
  chatStatus: "streaming" | undefined;
  options: AssistantPartOptions;
}) {
  const { suppressQuestionTool, ToolRenderer, toolRenderers } = options;
  const parts = useMemo(
    () => normalizeAssistantToolParts(msg.parts ?? []) as unknown[],
    [msg.parts]
  );

  const elements = useMemo(() => {
    const nested = collectNestedTools(parts);
    const renderPart = (part: unknown, i: number): React.ReactNode => {
      if (isTextPart(part)) {
        return part.text ? (
          <div
            className="group/assistant-text text-[14px]"
            key={`${msg.id}-text-${i}`}
          >
            <Markdown
              className="leading-relaxed [&_p]:leading-relaxed"
              content={part.text}
            />
          </div>
        ) : null;
      }
      if (isErrorPart(part)) {
        return (
          <ErrorMessage
            key={`${msg.id}-error-${i}`}
            message={part.message}
            title={part.title}
          />
        );
      }
      if (!isV5ToolPart(part) || part.type === "tool-TaskOutput") return null;
      if (suppressQuestionTool && part.type === "tool-Question") return null;
      const { toolCallId } = part;
      if (toolCallId && nested.nestedIds.has(toolCallId)) return null;
      return (
        <ToolRenderer
          chatStatus={chatStatus}
          key={toolCallId ?? `${msg.id}-tool-${i}`}
          nestedTools={
            isSubagentPart(part) && toolCallId
              ? (nested.byParent.get(toolCallId) ?? [])
              : undefined
          }
          part={part}
          toolRenderers={toolRenderers}
        />
      );
    };
    return parts.map(renderPart).filter((node) => node !== null);
  }, [
    parts,
    msg.id,
    chatStatus,
    suppressQuestionTool,
    ToolRenderer,
    toolRenderers,
  ]);

  return (
    <div
      className={
        elements.length > 1
          ? "group/assistant-turn flex flex-col gap-3"
          : "group/assistant-turn"
      }
    >
      {elements}
    </div>
  );
}

/** The assistant messages of one turn plus the turn's copy toolbar. */
export function AssistantTurn({
  messages,
  turnKey,
  isLastTurn,
  isStreaming,
  showCopyToolbar,
  highlight,
  options,
}: {
  messages: UIMessage[];
  turnKey: string;
  isLastTurn: boolean;
  isStreaming: boolean;
  showCopyToolbar: boolean;
  highlight: CopyHighlight;
  options: AssistantPartOptions;
}) {
  const text = getTextFromParts(
    messages.flatMap((msg) => msg.parts ?? []),
    "\n\n"
  );
  const copyKey = `assistant-${turnKey}-all`;
  // Only reserve toolbar height when there is something to show in it,
  // otherwise empty 48px rows open large gaps between assistant turns. A
  // toolbar that was just used stays until the next pointer press.
  const showToolbar =
    (showCopyToolbar && Boolean(text.trim()) && !(isStreaming && isLastTurn)) ||
    highlight.activeKey === copyKey;

  return (
    <div className="group/assistant-turn">
      <div className="flex flex-col gap-3">
        {messages.map((msg, i) => (
          <AssistantMessage
            chatStatus={
              isStreaming && isLastTurn && i === messages.length - 1
                ? "streaming"
                : undefined
            }
            key={msg.id}
            msg={msg}
            options={options}
          />
        ))}
      </div>
      {showToolbar && (
        <MessageToolbar
          copyKey={copyKey}
          highlight={highlight}
          text={showCopyToolbar ? text : ""}
          variant="assistant"
        />
      )}
    </div>
  );
}

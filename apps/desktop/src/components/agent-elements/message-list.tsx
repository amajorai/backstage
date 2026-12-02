import type { ChatStatus, UIMessage } from "ai";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  type AssistantPartOptions,
  AssistantTurn,
} from "./message-list/assistant-turn";
import { useCopyHighlight } from "./message-list/message-toolbar";
import { useMessageListScroll } from "./message-list/use-message-list-scroll";
import { type UserMessageOptions, UserTurn } from "./message-list/user-turn";
import { SpiralLoader } from "./spiral-loader";
import { ToolRenderer as DefaultToolRenderer } from "./tools/tool-renderer";
import { ToolRowBase } from "./tools/tool-row-base";
import type { ChatClassNames, ChatSlots, ToolRendererMap } from "./types";
import { UserMessage } from "./user-message";
import { cn } from "./utils/cn";
import {
  getLastAssistantHasContent,
  getLastUserMessageId,
  groupMessagesIntoTurns,
  normalizeMessages,
} from "./utils/message-parts";

export type MessageListProps = {
  messages: UIMessage[];
  status: ChatStatus;
  className?: string;
  showCopyToolbar?: boolean;
  suppressQuestionTool?: boolean;
  /**
   * Where to position the scroll container on initial mount.
   * - "bottom" (default): classic chat behavior, pinned to the latest message.
   * - "top": start from the top of the conversation, useful for static demos
   *   or read-only transcripts where the user should read top-to-bottom.
   */
  initialScrollBehavior?: "bottom" | "top";
  /**
   * When true (default) clicking an attached image in a user message opens
   * the fullscreen lightbox preview. Set to false to disable previews.
   */
  enableImagePreview?: boolean;
  slots?: Partial<Pick<ChatSlots, "UserMessage" | "ToolRenderer">>;
  classNames?: Partial<Pick<ChatClassNames, "userMessage">>;
  toolRenderers?: ToolRendererMap;
};

/**
 * Keeps empty space under the conversation from the first new assistant
 * message until the user sends again, so a reply starts high on screen.
 */
function useAssistantBreathingSpace(
  lastMessage: UIMessage | undefined,
  showPlanning: boolean
) {
  const lastMessageId = lastMessage?.id ?? null;
  const lastMessageRole = lastMessage?.role ?? null;
  const lastMessageIdRef = useRef(lastMessageId);
  const activeRef = useRef(false);
  const isNewAssistantMessage =
    lastMessageRole === "assistant" &&
    Boolean(lastMessageId) &&
    lastMessageId !== lastMessageIdRef.current;

  useEffect(() => {
    if (
      lastMessageRole === "assistant" &&
      lastMessageId &&
      lastMessageId !== lastMessageIdRef.current
    ) {
      activeRef.current = true;
    }
    if (lastMessageRole === "user") activeRef.current = false;
    lastMessageIdRef.current = lastMessageId;
  }, [lastMessageId, lastMessageRole]);

  return showPlanning || activeRef.current || isNewAssistantMessage;
}

export const MessageList = memo(function MessageList({
  messages,
  status,
  className,
  showCopyToolbar = true,
  suppressQuestionTool = false,
  initialScrollBehavior = "bottom",
  enableImagePreview = true,
  slots,
  classNames,
  toolRenderers,
}: MessageListProps) {
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => setIsMounted(true), []);
  const highlight = useCopyHighlight();
  const isStreaming = status === "streaming" || status === "submitted";

  const normalizedMessages = useMemo(
    () => normalizeMessages(messages),
    [messages]
  );
  const turns = useMemo(
    () => groupMessagesIntoTurns(normalizedMessages),
    [normalizedMessages]
  );
  const lastMessage = normalizedMessages[normalizedMessages.length - 1];
  const lastUserMessageId = useMemo(
    () => getLastUserMessageId(normalizedMessages),
    [normalizedMessages]
  );
  const showPlanning = useMemo(() => {
    if (!lastMessage) return false;
    const lastTurn = turns[turns.length - 1];
    const hasAssistant = Boolean(lastTurn && lastTurn.assistantMsgs.length > 0);
    if (lastMessage.role === "user" && !hasAssistant) return true;
    return isStreaming && !getLastAssistantHasContent(normalizedMessages);
  }, [isStreaming, lastMessage, normalizedMessages, turns]);
  const showBreathingSpace = useAssistantBreathingSpace(
    lastMessage,
    showPlanning
  );
  const { containerRefCallback, contentWrapperRef, handleScroll } =
    useMessageListScroll({
      initialScrollBehavior,
      lastUserMessageId,
      showPlanning,
    });

  const userOptions: UserMessageOptions = {
    UserMessage: slots?.UserMessage || UserMessage,
    className: classNames?.userMessage,
    enableImagePreview,
  };
  const assistantOptions = useMemo<AssistantPartOptions>(
    () => ({
      suppressQuestionTool,
      ToolRenderer: slots?.ToolRenderer || DefaultToolRenderer,
      toolRenderers,
    }),
    [suppressQuestionTool, slots?.ToolRenderer, toolRenderers]
  );

  return (
    <div
      className={cn(
        "an-message-list min-h-0 flex-1 overflow-y-auto",
        className
      )}
      onScroll={handleScroll}
      ref={containerRefCallback}
    >
      <div className="mx-auto max-w-an px-4 py-6" ref={contentWrapperRef}>
        <div className="space-y-2">
          {turns.map((turn, turnIndex) => {
            const isLastTurn = turnIndex === turns.length - 1;
            const turnKey = turn.userMsg?.id ?? `turn-${turnIndex}`;
            const showPlanningRow = isLastTurn && showPlanning;

            return (
              <div className="relative space-y-2" key={turnKey}>
                {turn.userMsg && (
                  <UserTurn
                    highlight={highlight}
                    message={turn.userMsg}
                    options={userOptions}
                    showCopyToolbar={showCopyToolbar}
                    showTimestamp={isMounted}
                  />
                )}
                {turn.assistantMsgs.length > 0 && !showPlanningRow && (
                  <AssistantTurn
                    highlight={highlight}
                    isLastTurn={isLastTurn}
                    isStreaming={isStreaming}
                    messages={turn.assistantMsgs}
                    options={assistantOptions}
                    showCopyToolbar={showCopyToolbar}
                    turnKey={turnKey}
                  />
                )}
                {showPlanningRow && (
                  <ToolRowBase
                    completeLabel="Done"
                    icon={<SpiralLoader size={12} />}
                    isAnimating={true}
                    shimmerLabel="Processing..."
                  />
                )}
              </div>
            );
          })}
        </div>
        {showBreathingSpace && (
          <div
            aria-hidden="true"
            className="mx-auto min-h-[max(140px,24vh)] w-full max-w-an"
          />
        )}
      </div>
    </div>
  );
});

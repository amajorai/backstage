import type { UIMessage } from "ai";
import { useTimeZone } from "@/hooks/use-time-zone";
import type { ChatSlots } from "../types";
import { formatTimestamp, getTextFromParts } from "../utils/message-parts";
import { type CopyHighlight, MessageToolbar } from "./message-toolbar";

/** The user message component and the props MessageList passes to it. */
export interface UserMessageOptions {
  UserMessage: ChatSlots["UserMessage"];
  className?: string;
  enableImagePreview: boolean;
}

/** A user message with its timestamp and copy toolbar. */
export function UserTurn({
  message,
  options,
  showCopyToolbar,
  showTimestamp,
  highlight,
}: {
  message: UIMessage;
  options: UserMessageOptions;
  showCopyToolbar: boolean;
  /** False until mounted, so server and client render the same markup. */
  showTimestamp: boolean;
  highlight: CopyHighlight;
}) {
  const timeZone = useTimeZone();
  const parts = message.parts ?? [];
  const text = getTextFromParts(parts, "");
  if (!text && parts.length === 0) {
    return null;
  }

  const createdAt = (message as { createdAt?: Date | string }).createdAt;
  const timestamp =
    showTimestamp && createdAt
      ? formatTimestamp(new Date(createdAt), timeZone)
      : undefined;
  // Render the toolbar only when it has content, otherwise a 28px empty row
  // inflates the gap to the assistant reply.
  const showToolbar = (showCopyToolbar && Boolean(text)) || Boolean(timestamp);
  const { UserMessage, className, enableImagePreview } = options;

  return (
    <div className="group/user-message">
      <UserMessage
        className={className}
        enableImagePreview={enableImagePreview}
        message={message}
      />
      {showToolbar && (
        <MessageToolbar
          copyKey={`user-${message.id}`}
          highlight={highlight}
          text={showCopyToolbar ? text : ""}
          timestamp={timestamp}
          variant="user"
        />
      )}
    </div>
  );
}

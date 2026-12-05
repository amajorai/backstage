"use client";

import type { ChatStatus } from "ai";
import { memo, useCallback } from "react";
import { isComposing } from "@/lib/shortcut-match";
import { AttachmentButton } from "./input/attachment-button";
import { AttachmentList } from "./input/attachment-list";
import { hasInfoBar, InfoBar, type InfoBarConfig } from "./input/info-bar";
import {
  type TypingAnimationConfig,
  useInputTyping,
} from "./input/input-typing";
import { QuestionBar } from "./input/question-bar";
import { SendButton } from "./input/send-button";
import {
  type InputSuggestions,
  resolveSuggestions,
  type SuggestionItem,
  Suggestions,
} from "./input/suggestions";
import { useChatInput } from "./input/use-chat-input";
import type { AttachedFile, AttachedImage, QuestionBarConfig } from "./types";
import { cn } from "./utils/cn";

export type InputBarProps = {
  onSend: (message: { role: "user"; content: string }) => void;
  status: ChatStatus;
  onStop: () => void;
  placeholder?: string;
  className?: string;

  // Attachment support
  onAttach?: () => void;
  attachedImages?: AttachedImage[];
  attachedFiles?: AttachedFile[];
  onRemoveImage?: (id: string) => void;
  onRemoveFile?: (id: string) => void;
  onPaste?: (e: React.ClipboardEvent) => void;
  isDragOver?: boolean;
  /**
   * When true (default) clicking a staged image attachment opens a
   * fullscreen lightbox preview. Set to false to render thumbnails as
   * plain non-interactive previews.
   */
  enableImagePreview?: boolean;

  // Controlled mode
  value?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  suggestions?: InputSuggestions;

  typingAnimation?: TypingAnimationConfig;
  infoBar?: InfoBarConfig;
  questionBar?: QuestionBarConfig;

  /** Content rendered on the left of the toolbar, next to the attachment button. */
  leftActions?: React.ReactNode;
  /** Content rendered on the right of the toolbar, before the send button. */
  rightActions?: React.ReactNode;
};

export const InputBar = memo(function InputBar({
  onSend,
  status,
  onStop,
  placeholder = "Send a message...",
  className,
  onAttach,
  attachedImages = [],
  attachedFiles = [],
  onRemoveImage,
  onRemoveFile,
  onPaste,
  isDragOver,
  enableImagePreview = true,
  value,
  onChange,
  disabled,
  autoFocus,
  suggestions,
  typingAnimation,
  infoBar,
  questionBar,
  leftActions,
  rightActions,
}: InputBarProps) {
  const { input, setInput, textareaRef, focusAtEnd } = useChatInput({
    value,
    onChange,
    autoFocus,
  });
  const typing = useInputTyping(typingAnimation);
  const isStreaming = status === "streaming" || status === "submitted";
  const hasInput = input.trim().length > 0;
  const showInfoBar = hasInfoBar(infoBar);
  const infoBarAtBottom = infoBar?.position === "bottom";
  const infoBarNode =
    showInfoBar && infoBar ? <InfoBar config={infoBar} /> : null;
  const suggestionConfig = resolveSuggestions(suggestions);

  const handleSubmit = useCallback(() => {
    const trimmed = input.trim();
    if (!trimmed || isStreaming || disabled) return;
    onSend({ role: "user", content: trimmed });
    setInput("");
  }, [input, isStreaming, disabled, onSend, setInput]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // An IME (Chinese, Japanese, Korean) uses Enter to confirm a candidate
    if (isComposing(e)) {
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleContainerClick = (e: React.MouseEvent) => {
    if (
      e.target === e.currentTarget ||
      !(e.target as HTMLElement).closest("button, textarea")
    ) {
      textareaRef.current?.focus();
    }
  };

  const handleSendClick = () => {
    if (isStreaming) onStop();
    else if (hasInput) handleSubmit();
  };

  const handleSuggestionSelect = (item: SuggestionItem) => {
    if (disabled || isStreaming) return;
    setInput(item.value ?? item.label);
    focusAtEnd();
  };

  let sendState: "idle" | "typing" | "streaming" = "idle";
  if (isStreaming) sendState = "streaming";
  else if (hasInput && !disabled) sendState = "typing";

  return (
    <div className={cn("shrink-0 px-3 pb-3", className)}>
      <div className="mx-auto max-w-an">
        <div
          className={cn(
            "flex flex-col gap-0",
            showInfoBar
              ? "rounded-an-input-border-radius bg-an-background-tertiary"
              : null
          )}
        >
          {infoBarAtBottom ? null : infoBarNode}
          <QuestionBar
            config={questionBar}
            roundedTop={!showInfoBar || infoBarAtBottom}
          />
          <div
            className={cn(
              "relative cursor-text rounded-an-input-border-radius bg-an-input-background shadow-2xs ring-1 ring-foreground/10",
              isDragOver && "ring-2 ring-an-primary-color"
            )}
            onClick={handleContainerClick}
          >
            <AttachmentList
              enableImagePreview={enableImagePreview}
              files={attachedFiles}
              images={attachedImages}
              onRemoveFile={onRemoveFile}
              onRemoveImage={onRemoveImage}
            />

            {typing.image && (
              <div className="flex flex-wrap gap-2 px-3 pt-3">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-md">
                  <img
                    alt=""
                    className="h-full w-full object-cover"
                    src={typing.image}
                  />
                </div>
              </div>
            )}

            <div className="min-h-[44px] pt-3 pr-3 pb-0 pl-3.5">
              {typing.isTyping ? (
                <div className="w-full text-[14px] text-an-foreground-muted leading-[1.6]">
                  <span>{typing.displayedText}</span>
                  <span className="ml-px inline-block h-[1em] w-[2px] animate-an-blink bg-an-foreground align-text-bottom" />
                </div>
              ) : (
                <>
                  <textarea
                    className={cn(
                      "peer w-full resize-none border-0 bg-transparent text-[14px] text-an-foreground leading-[1.6] outline-none placeholder:text-an-input-placeholder-color",
                      "overflow-hidden",
                      disabled && "cursor-not-allowed opacity-50"
                    )}
                    disabled={disabled}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    onPaste={onPaste}
                    placeholder={placeholder}
                    ref={textareaRef}
                    rows={1}
                    value={input}
                  />
                  <div className="pointer-events-none absolute inset-0 z-20 rounded-an-input-border-radius opacity-0 outline-2 outline-an-input-focus-outline transition-opacity duration-75 ease-in-out peer-focus:opacity-100 peer-focus-visible:opacity-100" />
                </>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 px-2 pt-1 pb-2">
              <div className="flex min-w-0 items-center gap-1">
                {onAttach && <AttachmentButton onClick={onAttach} />}
                {leftActions}
              </div>
              <div className="flex items-center gap-1">
                {rightActions}
                <div className="cursor-pointer" onClick={handleSendClick}>
                  <SendButton state={sendState} />
                </div>
              </div>
            </div>
          </div>
          <Suggestions
            className={cn("mt-4 px-3", suggestionConfig.className)}
            disabled={disabled || isStreaming}
            itemClassName={suggestionConfig.itemClassName}
            items={suggestionConfig.items}
            onSelect={handleSuggestionSelect}
          />
          {infoBarAtBottom ? infoBarNode : null}
        </div>
      </div>
    </div>
  );
});

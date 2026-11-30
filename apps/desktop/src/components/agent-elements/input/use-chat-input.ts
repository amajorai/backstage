import { useCallback, useEffect, useRef, useState } from "react";

const MAX_TEXTAREA_HEIGHT = 120;

type AutosizeTarget = {
  readonly scrollHeight: number;
  style: { height: string; overflowX: string; overflowY: string };
};

/** Grows a textarea with its content up to maxHeight, then lets it scroll. */
export function fitTextareaHeight(
  el: AutosizeTarget,
  maxHeight = MAX_TEXTAREA_HEIGHT
): void {
  el.style.height = "0";
  el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  el.style.overflowY = el.scrollHeight > maxHeight ? "auto" : "hidden";
  el.style.overflowX = "hidden";
}

/**
 * Draft text of the input bar: controlled when `value` is given, local
 * otherwise. Owns the textarea ref, keeps its height fitted to the text and
 * focuses it on mount when `autoFocus` is set.
 */
export function useChatInput({
  value,
  onChange,
  autoFocus,
}: {
  value?: string;
  onChange?: (value: string) => void;
  autoFocus?: boolean;
}) {
  const [localValue, setLocalValue] = useState("");
  const isControlled = value !== undefined;
  const input = isControlled ? value : localValue;
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const setInput = useCallback(
    (next: string) => {
      if (isControlled) onChange?.(next);
      else setLocalValue(next);
    },
    [isControlled, onChange]
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: refit whenever the text changes
  useEffect(() => {
    if (textareaRef.current) fitTextareaHeight(textareaRef.current);
  }, [input]);

  useEffect(() => {
    if (autoFocus) textareaRef.current?.focus();
  }, [autoFocus]);

  /** Focuses the textarea with the caret after the text, on the next frame. */
  const focusAtEnd = useCallback(() => {
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }, []);

  return { input, setInput, textareaRef, focusAtEnd };
}

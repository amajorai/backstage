import { useEffect, useRef } from "react";
import { useEditorTabId } from "@/stores/editor-store-context";
import { isEditorTabFocused } from "@/stores/use-tabs-store";

const TYPING_TAGS = new Set(["INPUT", "TEXTAREA"]);

/** Keys for the canvas: not while typing, and only in the image in front. */
export function useCanvasKeys(onKey: (e: KeyboardEvent) => void): void {
  const tabId = useEditorTabId();
  const latest = useRef(onKey);
  useEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isTyping = TYPING_TAGS.has((e.target as HTMLElement).tagName);
      if (isEditorTabFocused(tabId) && !isTyping) {
        latest.current(e);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tabId]);
}

import { isLayerOpen } from "@/lib/open-layer";
import {
  isEditableTarget,
  matchesShortcut,
  type Shortcut,
} from "@/lib/shortcut-match";
import { isEditorTabFocused } from "@/stores/use-tabs-store";

/**
 * Presses that came while a layer was open. The layer handles its key first
 * and may be gone when the shortcuts get it: the Escape that closes a dialog
 * must not clear the selection behind it too. Shared by all listeners, since
 * a render between the two phases replaces them.
 */
const forLayer = new WeakSet<Event>();

/**
 * Listens for window key presses and runs every matching shortcut (each one
 * prevents the browser default). A press is left alone, for whatever it
 * belongs to, while
 * - the user types in a text field,
 * - a dialog, menu or another layer is open, or
 * - `tabId` is not the tab in front, such as the other half of a split view.
 *
 * Returns the function that stops listening.
 */
export function listenForShortcuts(
  shortcuts: Shortcut[],
  tabId: string | null
): () => void {
  const notePress = (e: KeyboardEvent) => {
    if (
      shortcuts.some((shortcut) => matchesShortcut(e, shortcut)) &&
      isLayerOpen()
    ) {
      forLayer.add(e);
    }
  };
  const handleKeyDown = (e: KeyboardEvent) => {
    const inFront = tabId === null || isEditorTabFocused(tabId);
    if (!inFront || isEditableTarget(e.target) || forLayer.has(e)) {
      return;
    }
    for (const shortcut of shortcuts) {
      if (matchesShortcut(e, shortcut)) {
        e.preventDefault();
        shortcut.run();
      }
    }
  };
  window.addEventListener("keydown", notePress, true);
  window.addEventListener("keydown", handleKeyDown);
  return () => {
    window.removeEventListener("keydown", notePress, true);
    window.removeEventListener("keydown", handleKeyDown);
  };
}

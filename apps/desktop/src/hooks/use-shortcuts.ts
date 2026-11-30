import { useEffect } from "react";
import {
  isEditableTarget,
  matchesShortcut,
  type Shortcut,
} from "@/lib/shortcut-match";

/**
 * Listens for window key presses and runs every matching shortcut (each one
 * prevents the browser default). With `ignoreEditable`, presses inside text
 * fields are left alone.
 */
export function useShortcuts(
  shortcuts: Shortcut[],
  { ignoreEditable = false }: { ignoreEditable?: boolean } = {}
) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (ignoreEditable && isEditableTarget(e.target)) {
        return;
      }
      for (const shortcut of shortcuts) {
        if (matchesShortcut(e, shortcut)) {
          e.preventDefault();
          shortcut.run();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [shortcuts, ignoreEditable]);
}

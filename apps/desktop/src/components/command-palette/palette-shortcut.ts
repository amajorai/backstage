import { useEffect } from "react";

interface CommandPaletteShortcutProps {
  onOpenChange: (open: boolean) => void;
  open: boolean;
}

/**
 * Ctrl/Cmd+K opens and closes the command palette. On its own, so the keys
 * work from the first screen on while the palette's code loads later.
 */
export function CommandPaletteShortcut({
  onOpenChange,
  open,
}: CommandPaletteShortcutProps) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [open, onOpenChange]);
  return null;
}

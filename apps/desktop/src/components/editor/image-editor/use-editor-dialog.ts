// Which dialog or picker of the image editor is open; one at a time.
import { useState } from "react";

export type EditorDialog =
  | "bg-removal"
  | "carousel"
  | "color-background"
  | "confirm-close"
  | "gallery"
  | "icon"
  | "logo"
  | "quick-ai-edit";

export function useEditorDialog() {
  const [dialog, setDialog] = useState<EditorDialog | null>(null);
  return {
    close: () => setDialog(null),
    /** The props that tell a dialog whether it is open. */
    control: (name: EditorDialog) => ({
      onOpenChange: (isOpen: boolean) =>
        setDialog((current) => {
          if (isOpen) {
            return name;
          }
          return current === name ? null : current;
        }),
      open: dialog === name,
    }),
    open: setDialog as (name: EditorDialog) => void,
  };
}

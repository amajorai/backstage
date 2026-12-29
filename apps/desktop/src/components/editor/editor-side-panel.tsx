import type { ReactNode } from "react";
import { ResizablePanel } from "@/components/ui/resizable-panel";

/**
 * The right column of the image editor (layers and properties). It is the
 * first to give way in a narrow window: it shrinks to its minimum before the
 * canvas and its footer get narrower than their basis. An editor without room
 * for both (a narrow pane of a split) shows the canvas only.
 */
export function EditorSidePanel({ children }: { children: ReactNode }) {
  return (
    <ResizablePanel
      className="@max-[26rem]/editor:hidden min-w-[200px] shrink-[1000]"
      defaultWidth={340}
      maxWidth={500}
      minWidth={200}
      side="right"
    >
      {children}
    </ResizablePanel>
  );
}

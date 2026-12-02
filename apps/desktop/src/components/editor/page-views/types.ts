import type { MutableRefObject } from "react";
import type { Page } from "@/stores/use-editor-store";

/** The pages and page commands every multi-page view receives. */
export interface PageListProps {
  pages: Page[];
  activePageIndex: number;
  canvasWidth: number;
  canvasHeight: number;
  setActivePage: (index: number) => void;
  addPage: () => void;
  duplicatePage: (index: number) => void;
  removePage: (index: number) => void;
}

/** What the live, editable canvas of the active page needs. */
export interface ActiveCanvasProps {
  exportRef: MutableRefObject<(() => string) | null>;
  startPendingGuideRef: MutableRefObject<((type: "h" | "v") => void) | null>;
  showGrid: boolean;
  isDark: boolean;
}

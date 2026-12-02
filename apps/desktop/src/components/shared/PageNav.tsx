import { Button } from "@repo/ui/button";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import type { ViewMode } from "@/App";
import { ViewModeButtons } from "@/components/toolbar/view-mode-buttons";
import * as sounds from "@/lib/sounds";

interface PageNavProps {
  onBack: () => void;
  /** Grid view mode buttons, shown when the page has a grid. */
  viewMode?: { value: ViewMode; onChange: (mode: ViewMode) => void };
  /** More controls after the view mode buttons, behind a divider. */
  children?: ReactNode;
}

const Divider = () => <div className="mx-1 h-4 w-px bg-border" />;

/** Left end of a page toolbar: back to the gallery, then the grid view modes. */
export function PageNav({ onBack, viewMode, children }: PageNavProps) {
  return (
    <div className="flex items-center gap-1">
      <Button
        aria-label="Back to Gallery"
        onClick={() => {
          sounds.click();
          onBack();
        }}
        size="icon-sm"
        variant="ghost"
      >
        <ArrowLeft className="size-4" />
      </Button>
      {viewMode && (
        <>
          <Divider />
          <ViewModeButtons
            onViewModeChange={viewMode.onChange}
            viewMode={viewMode.value}
          />
        </>
      )}
      {children && (
        <>
          <Divider />
          {children}
        </>
      )}
    </div>
  );
}

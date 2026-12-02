import { Button } from "@repo/ui/button";
import {
  Grid2X2,
  Grid3X3,
  LayoutGrid,
  RectangleHorizontal,
} from "lucide-react";
import type { ViewMode } from "@/App";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";

// Order: 5 (most dense) → 4 → 3 (least dense) → row
const VIEW_MODES: ViewMode[] = ["5", "4", "3", "row"];

const viewModeIcons: Record<ViewMode, React.ReactNode> = {
  "3": <LayoutGrid className="size-4" />,
  "4": <Grid2X2 className="size-3.5" />,
  "5": <Grid3X3 className="size-4" />,
  // One large preview per row. It used a list icon and was called "List
  // view", which promised a table of names it never showed.
  row: <RectangleHorizontal className="size-4" />,
};

const viewModeTitles: Record<ViewMode, string> = {
  "3": "3 columns",
  "4": "4 columns",
  "5": "5 columns",
  row: "1 column",
};

interface ViewModeButtonsProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
}

export function ViewModeButtons({
  viewMode,
  onViewModeChange,
}: ViewModeButtonsProps) {
  return (
    <div className="flex gap-1">
      {VIEW_MODES.map((mode) => (
        <Button
          aria-label={viewModeTitles[mode]}
          aria-pressed={viewMode === mode}
          className={cn(
            viewMode === mode &&
              "bg-muted-foreground/15 hover:bg-muted-foreground/20"
          )}
          key={mode}
          onClick={() => {
            sounds.click();
            onViewModeChange(mode);
          }}
          size="icon-sm"
          title={viewModeTitles[mode]}
          variant="ghost"
        >
          {viewModeIcons[mode]}
        </Button>
      ))}
    </div>
  );
}

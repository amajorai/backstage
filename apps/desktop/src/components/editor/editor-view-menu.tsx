import { buttonVariants } from "@repo/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerRadioGroup,
  DropDrawerRadioItem,
  DropDrawerSeparator,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import {
  ChevronDown,
  Grid2X2,
  type LucideIcon,
  Maximize,
  Minus,
  Plus,
  Rows2,
  Scaling,
  Square,
  TableOfContents,
  ZoomIn,
} from "lucide-react";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";

export type EditorViewMode = "single" | "vertical" | "horizontal" | "artboard";

export const VIEW_MODES: {
  mode: EditorViewMode;
  icon: LucideIcon;
  label: string;
}[] = [
  { mode: "single", icon: Square, label: "Single page" },
  { mode: "vertical", icon: Rows2, label: "Vertical scroll" },
  {
    mode: "horizontal",
    icon: TableOfContents,
    label: "Slides (with thumbnails)",
  },
  { mode: "artboard", icon: Grid2X2, label: "Artboard canvas" },
];

interface EditorViewMenuProps {
  canvasSize: { width: number; height: number };
  /** An icon in place of the zoom, for the narrowest footer. */
  iconOnly: boolean;
  onChangeCanvasSize: () => void;
  onViewModeChange: (mode: EditorViewMode) => void;
  onZoomFit: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  viewMode: EditorViewMode;
  zoom: number;
}

/**
 * The zoom and page view controls of the footer in one menu, for an editor
 * that is too narrow to show them all as buttons.
 */
export function EditorViewMenu({
  canvasSize,
  iconOnly,
  onChangeCanvasSize,
  onViewModeChange,
  onZoomFit,
  onZoomIn,
  onZoomOut,
  viewMode,
  zoom,
}: EditorViewMenuProps) {
  const zoomItems = [
    { icon: Plus, label: "Zoom in", onSelect: onZoomIn, stay: true },
    { icon: Minus, label: "Zoom out", onSelect: onZoomOut, stay: true },
    { icon: Maximize, label: "Zoom to fit", onSelect: onZoomFit, stay: false },
  ];

  return (
    <DropDrawer>
      <DropDrawerTrigger
        aria-label={`Zoom and view, ${Math.round(zoom * 100)}%`}
        className={cn(
          buttonVariants({
            variant: "ghost",
            size: iconOnly ? "icon-sm" : "sm",
          }),
          "text-xs tabular-nums"
        )}
      >
        {iconOnly ? (
          <ZoomIn className="size-4" />
        ) : (
          <>
            {Math.round(zoom * 100)}%
            <ChevronDown className="size-3 opacity-50" />
          </>
        )}
      </DropDrawerTrigger>
      <DropDrawerContent align="center" className="w-56" side="top">
        {zoomItems.map(({ icon: Icon, label, onSelect, stay }) => (
          <DropDrawerItem
            closeOnClick={!stay}
            key={label}
            onClick={() => {
              playClick();
              onSelect();
            }}
          >
            <Icon />
            {label}
          </DropDrawerItem>
        ))}
        <DropDrawerSeparator />
        <DropDrawerRadioGroup
          onValueChange={(mode) => {
            playClick();
            onViewModeChange(mode as EditorViewMode);
          }}
          value={viewMode}
        >
          {VIEW_MODES.map(({ mode, icon: Icon, label }) => (
            <DropDrawerRadioItem key={mode} value={mode}>
              <Icon />
              {label}
            </DropDrawerRadioItem>
          ))}
        </DropDrawerRadioGroup>
        <DropDrawerSeparator />
        <DropDrawerItem
          onClick={() => {
            playClick();
            onChangeCanvasSize();
          }}
        >
          <Scaling />
          Canvas size
          <span className="ml-auto whitespace-nowrap text-muted-foreground text-xs">
            {`${canvasSize.width} × ${canvasSize.height}`}
          </span>
        </DropDrawerItem>
      </DropDrawerContent>
    </DropDrawer>
  );
}

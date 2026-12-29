import { Button } from "@repo/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import { Minus, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { CanvasSizeDialog } from "@/components/editor/CanvasSizeDialog";
import { editorFooterFit } from "@/components/editor/editor-footer-fit";
import { EditorSaveMenu } from "@/components/editor/editor-save-menu";
import {
  EditorViewMenu,
  type EditorViewMode,
  VIEW_MODES,
} from "@/components/editor/editor-view-menu";
import { useElementFit } from "@/hooks/use-element-fit";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface EditorFooterProps {
  canvasSize: { width: number; height: number };
  onCanvasSizeChange: (size: { width: number; height: number }) => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
  onExport: () => void;
  onSave: () => void;
  onSaveAsNew: () => void;
  isSaving: boolean;
  hasUnsavedChanges: boolean;
  editorViewMode: EditorViewMode;
  onEditorViewModeChange: (mode: EditorViewMode) => void;
}

const PILL = "bs-island bs-island-pill flex h-11 shrink-0 items-center";

/** The page view buttons: one page, a scroll, slides or an artboard. */
function ViewModeSwitch({
  onChange,
  viewMode,
}: {
  onChange: (mode: EditorViewMode) => void;
  viewMode: EditorViewMode;
}) {
  return (
    <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-(--bs-glass-active) p-0.5">
      {VIEW_MODES.map(({ mode, icon: Icon, label }) => {
        const isActive = viewMode === mode;
        return (
          <Tooltip key={mode}>
            <TooltipTrigger
              aria-label={label}
              aria-pressed={isActive}
              className={cn(
                "flex cursor-pointer items-center justify-center rounded px-1.5 py-1",
                isActive
                  ? "bg-[oklch(0.685_0.169_237.323)] text-white"
                  : "text-muted-foreground"
              )}
              onClick={() => {
                sounds.click();
                onChange(mode);
              }}
              type="button"
            >
              <Icon className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent>
              {label}
              {isActive ? " (active)" : ""}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

function ZoomButtons({
  onZoomFit,
  onZoomIn,
  onZoomOut,
  zoom,
}: Pick<EditorFooterProps, "onZoomFit" | "onZoomIn" | "onZoomOut" | "zoom">) {
  return (
    <>
      <Button
        aria-label="Zoom Out"
        onClick={() => {
          sounds.click();
          onZoomOut();
        }}
        size="icon-sm"
        variant="ghost"
      >
        <Minus className="size-3" />
      </Button>
      <Button
        className="min-w-12 text-xs"
        onClick={() => {
          sounds.click();
          onZoomFit();
        }}
        size="sm"
        variant="ghost"
      >
        {Math.round(zoom * 100)}%
      </Button>
      <Button
        aria-label="Zoom In"
        onClick={() => {
          sounds.click();
          onZoomIn();
        }}
        size="icon-sm"
        variant="ghost"
      >
        <Plus className="size-3" />
      </Button>
    </>
  );
}

/**
 * Canvas size, page view, zoom, Export and Save under the canvas. The row
 * never wraps: what does not fit moves into the menus (see editorFooterFit),
 * and as a last step the canvas size is cut short, never Save.
 */
export function EditorFooter({
  canvasSize,
  onCanvasSizeChange,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomFit,
  onExport,
  onSave,
  onSaveAsNew,
  isSaving,
  hasUnsavedChanges,
  editorViewMode,
  onEditorViewModeChange,
}: EditorFooterProps) {
  const [showCanvasSizeDialog, setShowCanvasSizeDialog] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const fit = useElementFit(rowRef, editorFooterFit, 844);
  const showButtons = fit === "full";
  const showExport = showButtons || fit === "compact";
  const isMini = fit === "mini";
  const isShort = fit === "tiny" || isMini;

  return (
    <div
      className="flex shrink-0 items-center justify-between gap-2"
      data-fit={fit}
      ref={rowRef}
    >
      {!isShort && (
        <div className={cn(PILL, "min-w-0 shrink gap-3 px-3")}>
          <Tooltip>
            <TooltipTrigger
              className="min-w-0 cursor-pointer truncate text-muted-foreground text-xs hover:text-foreground"
              onClick={() => {
                sounds.click();
                setShowCanvasSizeDialog(true);
              }}
              type="button"
            >
              {`${canvasSize.width} × ${canvasSize.height}`}
            </TooltipTrigger>
            <TooltipContent>Change Canvas Size</TooltipContent>
          </Tooltip>
          {showButtons && (
            <ViewModeSwitch
              onChange={onEditorViewModeChange}
              viewMode={editorViewMode}
            />
          )}
        </div>
      )}

      <CanvasSizeDialog
        currentSize={canvasSize}
        onApply={onCanvasSizeChange}
        onOpenChange={setShowCanvasSizeDialog}
        open={showCanvasSizeDialog}
      />

      <div className={cn(PILL, "gap-0.5 px-1.5")}>
        {showButtons ? (
          <ZoomButtons
            onZoomFit={onZoomFit}
            onZoomIn={onZoomIn}
            onZoomOut={onZoomOut}
            zoom={zoom}
          />
        ) : (
          <EditorViewMenu
            canvasSize={canvasSize}
            iconOnly={isMini}
            onChangeCanvasSize={() => setShowCanvasSizeDialog(true)}
            onViewModeChange={onEditorViewModeChange}
            onZoomFit={onZoomFit}
            onZoomIn={onZoomIn}
            onZoomOut={onZoomOut}
            viewMode={editorViewMode}
            zoom={zoom}
          />
        )}
      </div>

      <div className={cn(PILL, "gap-2 px-1.5")}>
        {showExport && (
          <Button
            onClick={() => {
              sounds.download();
              onExport();
            }}
            size="sm"
            variant="ghost"
          >
            Export
          </Button>
        )}
        <EditorSaveMenu
          hasUnsavedChanges={hasUnsavedChanges}
          isSaving={isSaving}
          onExport={onExport}
          onSave={onSave}
          onSaveAsNew={onSaveAsNew}
          showExport={!showExport}
          spinnerOnly={isShort}
        />
      </div>
    </div>
  );
}

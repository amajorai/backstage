import { buttonVariants } from "@repo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@repo/ui/dropdown-menu";
import { ChevronDown, Grid2X2, Ruler } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { TitleBar } from "@/components/TitleBar";
import { isComposing } from "@/lib/shortcut-match";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/editor-store-context";
import { ProjectModeSwitch } from "./project-mode-switch";
import { ToolOptionsBar } from "./ToolOptionsBar";

// field-sizing: content fits the name input to its text. WebKit before
// Safari 26.2 (older macOS) lacks it, so a hidden span measures there instead.
const FITS_CONTENT =
  typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");

interface EditorHeaderProps {
  projectName: string;
  hasUnsavedChanges: boolean;
  onClose: () => void;
  onShowConfirmClose: () => void;
  onNameChange: (name: string) => void;
  onOpenSettings: () => void;
  /** Opens the project on the timeline (the Image | Timeline switch). */
  onOpenTimeline?: () => Promise<unknown>;
}

export function EditorHeader({
  projectName,
  onNameChange,
  onOpenSettings,
  onOpenTimeline,
}: EditorHeaderProps) {
  const [isEditingName, setIsEditingName] = useState(false);
  const [editValue, setEditValue] = useState(projectName);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const { showRulers, showGrid, toggleRulers, toggleGrid } = useEditorStore();

  // Without field-sizing the input takes the hidden span's width. It runs
  // after every render: the span's text follows editValue, and the input is
  // on screen only while the name is edited.
  useLayoutEffect(() => {
    if (!FITS_CONTENT && nameInputRef.current && measureRef.current) {
      nameInputRef.current.style.width = `${measureRef.current.scrollWidth}px`;
    }
  });

  return (
    <TitleBar
      actions={
        onOpenTimeline ? (
          <ProjectModeSwitch mode="image" onSwitch={onOpenTimeline} />
        ) : undefined
      }
      center={<ToolOptionsBar />}
      showIcon={false}
      title={
        <div className="flex items-center gap-3">
          {/* hidden span to measure text width without field-sizing */}
          {!FITS_CONTENT && (
            <span
              aria-hidden
              className="pointer-events-none invisible absolute whitespace-pre font-medium text-sm"
              ref={measureRef}
            >
              {editValue || " "}
            </span>
          )}

          {isEditingName ? (
            <input
              autoFocus
              className="field-sizing-content min-w-1 border-none bg-transparent font-medium text-sm outline-none"
              onBlur={() => {
                onNameChange(editValue);
                setIsEditingName(false);
              }}
              onChange={(e) => setEditValue(e.target.value)}
              onKeyDown={(e) => {
                if (isComposing(e)) {
                  return;
                }
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
                if (e.key === "Escape") {
                  setIsEditingName(false);
                }
              }}
              ref={nameInputRef}
              value={editValue}
            />
          ) : (
            <button
              className="min-w-0 cursor-text truncate text-left font-medium text-muted-foreground text-sm hover:text-foreground"
              onClick={() => {
                setEditValue(projectName);
                setIsEditingName(true);
              }}
              title="Rename"
              type="button"
            >
              {projectName}
            </button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "h-8 gap-1 px-2 text-muted-foreground hover:text-foreground"
              )}
            >
              View <ChevronDown className="size-3 opacity-50" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-44">
              <DropdownMenuItem
                onClick={() => {
                  playClick();
                  toggleRulers();
                }}
              >
                <Ruler className="mr-2 size-4" />
                Rulers
                <div className="ml-auto flex items-center gap-2">
                  {showRulers && <span className="text-xs opacity-60">✓</span>}
                  <span className="ml-auto text-muted-foreground text-xs tracking-widest opacity-60">
                    ⇧R
                  </span>
                </div>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  playClick();
                  toggleGrid();
                }}
              >
                <Grid2X2 className="mr-2 size-4" />
                Grid
                <div className="ml-auto flex items-center gap-2">
                  {showGrid && <span className="text-xs opacity-60">✓</span>}
                  <span className="ml-auto text-muted-foreground text-xs tracking-widest opacity-60">
                    ⇧G
                  </span>
                </div>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "h-8 px-2 text-muted-foreground hover:text-foreground"
            )}
            onClick={() => {
              playClick();
              onOpenSettings();
            }}
            type="button"
          >
            Settings
          </button>
        </div>
      }
    />
  );
}

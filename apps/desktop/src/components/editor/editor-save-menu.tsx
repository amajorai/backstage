import { buttonVariants } from "@repo/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { ChevronDown, Copy, Download, Loader2, Save } from "lucide-react";
import {
  click as playClick,
  download as playDownload,
  success as playSuccess,
} from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface EditorSaveMenuProps {
  hasUnsavedChanges: boolean;
  isSaving: boolean;
  onExport: () => void;
  onSave: () => void;
  onSaveAsNew: () => void;
  /** Export is in this menu, for a footer without room for its button. */
  showExport: boolean;
  /** While it saves, only the spinner shows: "Saving..." is wider than Save. */
  spinnerOnly: boolean;
}

/** The Save button of the image editor and its menu. */
export function EditorSaveMenu({
  hasUnsavedChanges,
  isSaving,
  onExport,
  onSave,
  onSaveAsNew,
  showExport,
  spinnerOnly,
}: EditorSaveMenuProps) {
  return (
    <div className="relative shrink-0">
      <DropDrawer>
        <DropDrawerTrigger
          className={cn(buttonVariants({ size: "sm" }), "gap-2")}
          disabled={isSaving}
          onClick={() => playClick()}
        >
          {isSaving ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              <span className={cn(spinnerOnly && "sr-only")}>Saving...</span>
            </>
          ) : (
            <>
              Save
              <ChevronDown className="size-3" />
            </>
          )}
        </DropDrawerTrigger>
        <DropDrawerContent align="end" className="w-48" side="top">
          <DropDrawerItem
            onClick={() => {
              playSuccess();
              onSave();
            }}
          >
            <Save />
            Save
          </DropDrawerItem>
          <DropDrawerItem
            onClick={() => {
              playSuccess();
              onSaveAsNew();
            }}
          >
            <Copy />
            Save as New
          </DropDrawerItem>
          {showExport && (
            <DropDrawerItem
              onClick={() => {
                playDownload();
                onExport();
              }}
            >
              <Download />
              Export
            </DropDrawerItem>
          )}
        </DropDrawerContent>
      </DropDrawer>
      {hasUnsavedChanges && !isSaving && (
        <span className="pointer-events-none absolute -top-1 -left-1 flex size-3">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-orange-400 opacity-75" />
          <span className="relative inline-flex size-3 rounded-full bg-orange-500" />
        </span>
      )}
    </div>
  );
}

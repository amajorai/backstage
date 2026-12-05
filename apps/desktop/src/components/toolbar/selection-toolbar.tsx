import { Button } from "@repo/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import {
  Archive,
  Copy,
  Download,
  FolderOpen,
  Loader2,
  PaintBucket,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import * as sounds from "@/lib/sounds";

interface SelectionToolbarProps {
  selectedCount: number;
  isDuplicating: boolean;
  onClearSelection: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onRemoveBackground: () => void;
  onAddColorBackground: () => void;
  onAutoRename: () => void;
  onExport?: () => void;
  onMoveToFolder?: () => void;
  onArchive?: () => void;
}

// The bar needs about 1160px to show every label. Below that the labels
// collapse to icons (the tooltip then names the action) so nothing is pushed
// off the edge of a smaller window. `@[73rem]` is a container query on the
// toolbar itself, so it also adapts when the assistant panel is open.
const LABEL = "hidden @[73rem]:inline";
const ICON = "size-4 @[73rem]:mr-2";

interface ActionProps {
  label: string;
  hint?: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
  children?: ReactNode;
}

function Action({
  label,
  hint,
  icon,
  onClick,
  disabled,
  destructive,
  children,
}: ActionProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          aria-label={label}
          className={
            destructive ? "text-destructive hover:text-destructive" : undefined
          }
          disabled={disabled}
          onClick={onClick}
          size="sm"
          variant="ghost"
        >
          {icon}
          <span className={LABEL}>{children ?? label}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <span>
          {label}
          {hint && <span className="ml-2 opacity-60">{hint}</span>}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}

export function SelectionToolbar({
  selectedCount,
  isDuplicating,
  onClearSelection,
  onDuplicate,
  onDelete,
  onRemoveBackground,
  onAddColorBackground,
  onAutoRename,
  onExport,
  onMoveToFolder,
  onArchive,
}: SelectionToolbarProps) {
  return (
    <div className="@container bs-island bs-island-pill flex h-11 min-w-0 flex-1 items-center justify-center @[73rem]:gap-4 gap-1 px-3">
      <div className="flex shrink-0 items-center gap-2">
        <Button
          aria-label="Clear selection"
          onClick={() => {
            sounds.click();
            onClearSelection();
          }}
          size="icon-sm"
          title="Clear selection"
          variant="ghost"
        >
          <X className="size-4" />
        </Button>
        <span className="whitespace-nowrap font-medium text-sm tabular-nums">
          {selectedCount} selected
        </span>
      </div>
      <div className="@[73rem]:mx-0 mx-1 w-2 shrink-0" />
      <Action
        disabled={isDuplicating}
        hint="Ctrl+D"
        icon={
          isDuplicating ? (
            <Loader2 className={`${ICON} animate-spin`} />
          ) : (
            <Copy className={ICON} />
          )
        }
        label="Duplicate"
        onClick={() => {
          sounds.click();
          onDuplicate();
        }}
      >
        {isDuplicating ? "Duplicating..." : "Duplicate"}
      </Action>
      <Action
        hint="Names them with AI"
        icon={<Sparkles className={ICON} />}
        label="Auto Rename"
        onClick={() => {
          sounds.click();
          onAutoRename();
        }}
      />
      <Action
        destructive
        hint="Delete"
        icon={<Trash2 className={ICON} />}
        label="Move to Trash"
        onClick={() => {
          sounds.delete_();
          onDelete();
        }}
      >
        Delete
      </Action>
      <Action
        hint="Ctrl+B"
        icon={<Wand2 className={ICON} />}
        label="Remove Background"
        onClick={() => {
          sounds.click();
          onRemoveBackground();
        }}
      >
        Remove BG
      </Action>
      <Action
        hint="Solid color behind the subject"
        icon={<PaintBucket className={ICON} />}
        label="Add Color Background"
        onClick={() => {
          sounds.click();
          onAddColorBackground();
        }}
      >
        Add Color BG
      </Action>
      {onMoveToFolder && (
        <Action
          icon={<FolderOpen className={ICON} />}
          label="Move to Folder"
          onClick={() => {
            sounds.click();
            onMoveToFolder();
          }}
        />
      )}
      {onExport && (
        <Action
          icon={<Download className={ICON} />}
          label="Export"
          onClick={() => {
            sounds.download();
            onExport();
          }}
        />
      )}
      {onArchive && (
        <Action
          icon={<Archive className={ICON} />}
          label="Archive"
          onClick={() => {
            sounds.click();
            onArchive();
          }}
        />
      )}
    </div>
  );
}

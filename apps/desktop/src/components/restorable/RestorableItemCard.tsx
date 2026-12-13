import { Button } from "@repo/ui/button";
import { RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { SelectionCheckbox } from "@/components/gallery/SelectionCheckbox";
import type {
  RestorableItem,
  RestorableMode,
} from "@/components/restorable/restorable-mode";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface RestorableItemCardProps<T extends RestorableItem> {
  mode: RestorableMode<T>;
  item: T;
  isSelected: boolean;
  isSelectionMode: boolean;
  onClick: (item: T) => void;
  onRestore: (item: T) => void;
  /** Adds a Delete button next to Restore. */
  onDelete?: (item: T) => void;
}

/** Loads a stored preview image; `undefined` while it is loading. */
function usePreview(id: string, load: (id: string) => Promise<string | null>) {
  const [preview, setPreview] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let mounted = true;
    setPreview(undefined);
    load(id).then((url) => {
      if (mounted) {
        setPreview(url);
      }
    });
    return () => {
      mounted = false;
    };
  }, [id, load]);
  return preview;
}

/** A card in the Archive or Trash grid: preview, name, subtitle and hover actions. */
export function RestorableItemCard<T extends RestorableItem>({
  mode,
  item,
  isSelected,
  isSelectionMode,
  onClick,
  onRestore,
  onDelete,
}: RestorableItemCardProps<T>) {
  const preview = usePreview(item.id, mode.loadPreview);
  const Icon = mode.icon;

  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-lg border bg-card transition-all",
        isSelected ? "border-primary ring-2 ring-primary" : "border-border"
      )}
      onClick={() => onClick(item)}
      {...{ [mode.idAttribute]: item.id }}
    >
      <div className="relative aspect-video w-full bg-muted">
        {preview === undefined && (
          <SkeletonBox height="100%" radius={0} width="100%" />
        )}
        {preview && (
          <img
            alt={item.name}
            className="h-full w-full object-cover"
            src={preview}
          />
        )}
        {preview === null && (
          <div className="flex h-full items-center justify-center">
            <Icon className="size-8 text-muted-foreground/30" />
          </div>
        )}
        <SelectionCheckbox
          isSelected={isSelected}
          isSelectionMode={isSelectionMode}
        />
      </div>
      <div className="p-2">
        <p className="truncate font-medium text-sm">{item.name}</p>
        <p className="mt-0.5 text-muted-foreground text-xs">
          {mode.subtitle(item)}
        </p>
      </div>
      {!isSelectionMode && (
        <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1 bg-gradient-to-t from-background/90 to-transparent p-2 pt-6 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100">
          <Button
            onClick={(e) => {
              e.stopPropagation();
              sounds.click();
              onRestore(item);
            }}
            size="sm"
            variant="secondary"
          >
            <RotateCcw className="mr-1 size-3" />
            Restore
          </Button>
          {onDelete && (
            <Button
              className="text-destructive"
              onClick={(e) => {
                e.stopPropagation();
                sounds.delete_();
                onDelete(item);
              }}
              size="sm"
              variant="ghost"
            >
              <Trash2 className="mr-1 size-3" />
              Delete
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The card's layout with neutral text, measured into the page's loading skeleton. */
export function RestorableItemCardSample() {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="aspect-video w-full bg-muted" skullet-block="" />
      <div className="p-2">
        <p className="truncate font-medium text-sm">Sample item name</p>
        <p className="mt-0.5 text-muted-foreground text-xs">Sample subtitle</p>
      </div>
    </div>
  );
}

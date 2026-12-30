// Choosing a character set and which of its images are sent along.
import { Button } from "@repo/ui/button";
import { Label } from "@repo/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { Users } from "lucide-react";
import { CharacterSetList } from "@/components/gemini/character-set-list";
import type { CharacterSet } from "@/hooks/use-character-set";
import { useGalleryStore } from "@/stores/use-gallery-store";

export function CharacterSetSection({
  characterSet,
}: {
  characterSet: CharacterSet;
}) {
  const {
    folderId,
    folders,
    images,
    selectAll,
    selectedIds,
    selectNone,
    setFolderId,
    toggle,
  } = characterSet;
  const loadPreviewForId = useGalleryStore((s) => s.loadPreviewForId);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <Users className="size-3 text-muted-foreground" />
        <Label className="text-xs">Character Set</Label>
      </div>
      {folders.length === 0 ? (
        <p className="text-[10px] text-muted-foreground">
          No character set folders. Right-click a folder → Mark as Character
          Set.
        </p>
      ) : (
        <Select
          onValueChange={(v) => setFolderId(v === "none" ? null : v)}
          value={folderId ?? "none"}
        >
          <SelectTrigger className="h-7 text-xs">
            <SelectValue>
              {folders.find((f) => f.id === folderId)?.name ?? "None"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">None</SelectItem>
            {folders.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {f.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {folderId && images.length > 0 && (
        <div className="flex flex-col gap-1 rounded-md border border-border bg-muted/20 p-2">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-2">
              <p className="text-[10px] text-muted-foreground">
                Select images to include
              </p>
              <span className="text-[10px] text-muted-foreground">
                {selectedIds.size}/{images.length}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button
                className="h-6 px-2 text-[10px]"
                disabled={selectedIds.size === images.length}
                onClick={selectAll}
                size="xs"
                type="button"
                variant="ghost"
              >
                Select all
              </Button>
              <Button
                className="h-6 px-2 text-[10px]"
                disabled={selectedIds.size === 0}
                onClick={selectNone}
                size="xs"
                type="button"
                variant="ghost"
              >
                Deselect all
              </Button>
            </div>
          </div>
          <CharacterSetList
            images={images}
            loadPreview={loadPreviewForId}
            onToggle={toggle}
            selectedIds={selectedIds}
          />
        </div>
      )}
    </div>
  );
}

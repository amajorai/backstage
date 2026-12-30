// Choosing projects of the gallery that are sent along.
import { Input } from "@repo/ui/input";
import { Label } from "@repo/ui/label";
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ProjectThumbnailCheckbox } from "@/components/gemini/project-thumbnail-checkbox";
import { useGalleryStore } from "@/stores/use-gallery-store";

interface GalleryInputSectionProps {
  isLoading: (id: string) => boolean;
  onToggle: (id: string, selected: boolean) => void;
  selectedIds: ReadonlySet<string>;
}

export function GalleryInputSection({
  isLoading,
  onToggle,
  selectedIds,
}: GalleryInputSectionProps) {
  const thumbnails = useGalleryStore((s) => s.thumbnails);
  const loadPreviewForId = useGalleryStore((s) => s.loadPreviewForId);
  const previewCache = useGalleryStore((s) => s.previewCache);
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const matches = useMemo(() => {
    const q = query.toLowerCase();
    return q.trim()
      ? thumbnails.filter((t) => t.name.toLowerCase().includes(q))
      : thumbnails;
  }, [thumbnails, query]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Label className="text-xs">Input Projects</Label>
        {selectedIds.size > 0 && (
          <span className="text-[10px] text-muted-foreground">
            {selectedIds.size} selected
          </span>
        )}
      </div>
      {thumbnails.length === 0 ? (
        <p className="text-[10px] text-muted-foreground">
          No projects in gallery.
        </p>
      ) : (
        <div className="flex flex-col gap-1 rounded-md border border-border">
          <div className="border-border border-b px-2 py-1.5">
            <div className="relative">
              <Search className="absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-6 pl-6 text-xs"
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search projects..."
                value={searchInput}
              />
            </div>
          </div>
          <div className="max-h-40 overflow-y-auto p-1">
            {matches.length === 0 ? (
              <div className="flex h-16 items-center justify-center text-[10px] text-muted-foreground">
                No projects match your search
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1">
                {matches.map((thumb) => (
                  <ProjectThumbnailCheckbox
                    id={thumb.id}
                    isLoading={isLoading(thumb.id)}
                    isSelected={selectedIds.has(thumb.id)}
                    key={thumb.id}
                    loadPreview={loadPreviewForId}
                    name={thumb.name}
                    onToggle={onToggle}
                    previewUrl={previewCache.get(thumb.id) ?? thumb.previewUrl}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

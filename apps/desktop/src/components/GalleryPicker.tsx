import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { FolderOpen, Image, Loader2, Search } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import { ModalBackdrop } from "@/components/shared/ModalBackdrop";
import { withClickSound } from "@/lib/click-sound";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useFolderStore } from "@/stores/use-folder-store";
import { useGalleryStore } from "@/stores/use-gallery-store";

interface GalleryPickerProps {
  onSelect: (dataUrl: string, name: string) => void;
  onClose: () => void;
}

// Individual thumbnail item that loads its own preview
function PickerThumbnail({
  id,
  name,
  previewUrl: initialPreviewUrl,
  onSelect,
}: {
  id: string;
  name: string;
  previewUrl?: string;
  onSelect: (dataUrl: string, name: string) => void;
}) {
  const loadPreviewForId = useGalleryStore((s) => s.loadPreviewForId);
  const loadFullImageForId = useGalleryStore((s) => s.loadFullImageForId);
  const cachedPreviewUrl = useGalleryStore((s) => s.previewCache.get(id));

  const [previewUrl, setPreviewUrl] = useState<string | null>(
    initialPreviewUrl || cachedPreviewUrl || null
  );
  const [isLoading, setIsLoading] = useState(!previewUrl);
  const [isSelecting, setIsSelecting] = useState(false);

  useEffect(() => {
    if (previewUrl) {
      setIsLoading(false);
      return;
    }

    if (cachedPreviewUrl) {
      setPreviewUrl(cachedPreviewUrl);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    loadPreviewForId(id).then((url) => {
      if (!cancelled) {
        setPreviewUrl(url);
        setIsLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [id, previewUrl, cachedPreviewUrl, loadPreviewForId]);

  const handleClick = useCallback(async () => {
    sounds.select();
    setIsSelecting(true);
    try {
      const fullUrl = await loadFullImageForId(id);
      if (fullUrl) {
        onSelect(fullUrl, name);
      }
    } finally {
      setIsSelecting(false);
    }
  }, [id, name, loadFullImageForId, onSelect]);

  let body: ReactNode;
  if (isSelecting) {
    body = (
      <div className="flex h-full w-full items-center justify-center bg-muted">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  } else if (isLoading) {
    body = <SkeletonBox height="100%" radius={0} width="100%" />;
  } else if (previewUrl) {
    body = (
      <img alt={name} className="h-full w-full object-cover" src={previewUrl} />
    );
  } else {
    body = (
      <div className="flex h-full w-full items-center justify-center bg-muted">
        <Image className="size-6 text-muted-foreground" />
      </div>
    );
  }

  return (
    <Button
      className="relative aspect-video h-auto overflow-hidden rounded-lg p-0"
      disabled={isSelecting}
      onClick={handleClick}
      variant="ghost"
    >
      {body}
    </Button>
  );
}

type FolderFilterButtonProps = {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
  withIcon?: boolean;
};

function FolderFilterButton({
  label,
  count,
  active,
  onClick,
  withIcon,
}: FolderFilterButtonProps) {
  return (
    <button
      className={cn(
        "flex in-drawer:min-h-12 in-drawer:shrink-0 items-center rounded-md in-drawer:px-3 px-2 py-1.5 text-left text-sm transition-colors",
        withIcon ? "gap-1.5" : "gap-2",
        active
          ? "bg-accent font-medium text-accent-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
      onClick={withClickSound(onClick)}
      type="button"
    >
      {withIcon && <FolderOpen className="size-3.5 shrink-0" />}
      <span className="in-drawer:max-w-40 truncate">{label}</span>
      <span className="ml-auto text-xs opacity-60">{count}</span>
    </button>
  );
}

export function GalleryPicker({ onSelect, onClose }: GalleryPickerProps) {
  const thumbnails = useGalleryStore((s) => s.thumbnails);
  const folders = useFolderStore((s) => s.folders);
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);

  // Debounce search input by 300ms
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of thumbnails) {
      if (t.folderId) counts[t.folderId] = (counts[t.folderId] ?? 0) + 1;
    }
    return counts;
  }, [thumbnails]);

  const filteredThumbnails = useMemo(() => {
    let filtered = thumbnails;
    if (selectedFolderId !== null) {
      filtered = filtered.filter((t) => t.folderId === selectedFolderId);
    }
    if (!searchQuery.trim()) return filtered;
    const q = searchQuery.toLowerCase();
    return filtered.filter((t) => t.name.toLowerCase().includes(q));
  }, [thumbnails, searchQuery, selectedFolderId]);

  const closeWithSound = withClickSound(onClose);

  if (thumbnails.length === 0) {
    return (
      <ModalBackdrop
        className="w-100 p-6 text-center"
        onClose={onClose}
        title="Add Image from Gallery"
        tone="dim"
      >
        <Image className="mx-auto size-12 text-muted-foreground opacity-50" />
        <p className="mt-4 text-muted-foreground">No images in gallery</p>
        <Button className="mt-4" onClick={closeWithSound} variant="ghost">
          Close
        </Button>
      </ModalBackdrop>
    );
  }

  return (
    <ModalBackdrop
      className="flex max-h-[80vh] w-170 flex-col overflow-hidden"
      onClose={onClose}
      title="Add Image from Gallery"
      tone="dim"
    >
      <div className="in-drawer:hidden border-border border-b px-5 py-4">
        <h3 className="font-semibold">Add Image from Gallery</h3>
      </div>

      {/* Search bar */}
      <div className="border-border not-in-drawer:border-b not-in-drawer:px-4 py-2">
        <div className="relative">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="in-drawer:h-12 pl-9"
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search images..."
            value={searchInput}
          />
        </div>
      </div>

      {/* Body: optional folder sidebar + grid. In a phone's drawer the folders
          are a row above the grid, and the drawer does the scrolling. */}
      <div className="flex flex-1 in-drawer:flex-none in-drawer:flex-col overflow-hidden">
        {folders.length > 0 && (
          <div className="flex in-drawer:w-full w-36 shrink-0 in-drawer:flex-row flex-col gap-0.5 overflow-y-auto border-border not-in-drawer:border-r p-2 in-drawer:px-0">
            <FolderFilterButton
              active={selectedFolderId === null}
              count={thumbnails.length}
              label="All"
              onClick={() => setSelectedFolderId(null)}
            />
            {folders.map((folder) => (
              <FolderFilterButton
                active={selectedFolderId === folder.id}
                count={folderCounts[folder.id] ?? 0}
                key={folder.id}
                label={folder.name}
                onClick={() =>
                  setSelectedFolderId(
                    selectedFolderId === folder.id ? null : folder.id
                  )
                }
                withIcon
              />
            ))}
          </div>
        )}

        {/* Scrollable grid */}
        <div className="flex-1 in-drawer:flex-none not-in-drawer:overflow-y-auto p-4 in-drawer:px-0 in-drawer:py-2">
          {filteredThumbnails.length === 0 ? (
            <div className="flex h-32 items-center justify-center text-muted-foreground text-sm">
              {searchQuery.trim()
                ? "No images match your search"
                : "No images in this folder"}
            </div>
          ) : (
            <div className="grid grid-cols-3 in-drawer:grid-cols-2 gap-2">
              {filteredThumbnails.map((thumb) => (
                <PickerThumbnail
                  id={thumb.id}
                  key={thumb.id}
                  name={thumb.name}
                  onSelect={onSelect}
                  previewUrl={thumb.previewUrl}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex justify-end border-border not-in-drawer:border-t not-in-drawer:px-5 not-in-drawer:py-4 in-drawer:[&_button]:min-h-12">
        <Button onClick={closeWithSound} variant="ghost">
          Cancel
        </Button>
      </div>
    </ModalBackdrop>
  );
}

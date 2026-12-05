import { Zap } from "lucide-react";
import type { RefObject } from "react";
import { useSemanticSearch } from "@/components/gallery/use-semantic-search";
import { HistorySearchField } from "@/components/shared/HistorySearchField";
import { TooltipButton } from "@/components/shared/TooltipButton";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";

/**
 * The gallery search in the bottom toolbar: name search with saved searches,
 * or semantic search (when enabled in Settings) with the toggle beside it.
 */
export function GallerySearchBar({
  inputRef,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const searchQuery = useGalleryUIStore((s) => s.searchQuery);
  const setSearchQuery = useGalleryUIStore((s) => s.setSearchQuery);
  const filteredCount = useGalleryUIStore((s) => s.filteredCount);
  const searchMode = useGalleryUIStore((s) => s.searchMode);
  const setSearchMode = useGalleryUIStore((s) => s.setSearchMode);
  const isSemanticSearching = useGalleryUIStore((s) => s.isSemanticSearching);
  const semanticEnabled = useAppSettingsStore((s) => s.semanticSearchEnabled);
  useSemanticSearch();

  const semantic = searchMode === "semantic";

  return (
    <div className="bs-island bs-island-pill flex h-11 min-w-0 items-center justify-center gap-1 px-1.5">
      <HistorySearchField
        busy={isSemanticSearching}
        className="h-9 min-w-0 max-w-full shrink rounded-full bg-transparent focus-within:ring-0"
        count={searchMode === "text" ? filteredCount : 0}
        escapeClears
        history="gallery"
        inputRef={inputRef}
        onChange={setSearchQuery}
        pillCount
        placeholder={
          semanticEnabled && semantic
            ? "Describe what you're looking for"
            : "Search projects"
        }
        value={searchQuery}
      />
      {semanticEnabled && (
        <TooltipButton
          className={semantic ? "text-primary" : "text-muted-foreground"}
          onClick={() => setSearchMode(semantic ? "text" : "semantic")}
          size="icon-sm"
          tooltip={
            semantic ? "Switch to text search" : "Switch to semantic search"
          }
          type="button"
          variant="ghost"
        >
          <Zap className="size-4" />
        </TooltipButton>
      )}
    </div>
  );
}

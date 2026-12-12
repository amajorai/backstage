import {
  GalleryThumbnails,
  Plus,
  RefreshCw,
  Search,
  Settings,
  WifiOff,
  X,
} from "lucide-react";
import { EmptyState } from "@/components/gallery/EmptyState";
import type { GalleryCreateActions } from "@/components/gallery/gallery-context-menu-content";
import { SemanticSearchPending } from "@/components/gallery/semantic-search-pending";
import { AddMenu } from "@/components/toolbar/add-menu";
import { isSemanticSearchOn } from "@/lib/semantic-search-on";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useEmbeddingStore } from "@/stores/use-embedding-store";
import type { Folder } from "@/stores/use-folder-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";
import { openSettings } from "@/stores/use-settings-dialog-store";

interface GalleryEmptyStateProps {
  /** A search is active (it matched nothing). */
  searching: boolean;
  /** The folder being filtered on, if any. */
  folder: Folder | null;
  create: GalleryCreateActions;
  /** Column class of the real grid, so a pending search draws the same columns. */
  gridClassName: string;
}

/** What a semantic search that found nothing says, while indexing or not. */
function noMatchDescription(
  indexing: { current: number; total: number } | null
): string {
  if (indexing) {
    return `Still indexing your projects (${indexing.current} of ${indexing.total}). More may match when it finishes.`;
  }
  return "Try describing it another way";
}

const openAiSettings = {
  icon: <Settings className="size-4" />,
  label: "Open Settings",
  onClick: () => openSettings("ai"),
};

/** What the gallery grid shows when it has no projects to show. */
export function GalleryEmptyState({
  searching,
  folder,
  create,
  gridClassName,
}: GalleryEmptyStateProps) {
  const setSearchQuery = useGalleryUIStore((s) => s.setSearchQuery);
  const semantic = useGalleryUIStore((s) => s.searchMode === "semantic");
  const pending = useGalleryUIStore((s) => s.isSemanticSearching);
  const semanticError = useGalleryUIStore((s) => s.semanticError);
  const retrySearch = useGalleryUIStore((s) => s.retrySemanticSearch);
  const semanticOn = useAppSettingsStore(isSemanticSearchOn);
  const indexing = useEmbeddingStore((s) =>
    s.isEmbedding ? s.progress : null
  );
  const nothingIndexed = useEmbeddingStore(
    (s) => !s.isEmbedding && s.embeddedIds.size === 0
  );
  const bySemantic = searching && semantic && semanticOn;

  if (bySemantic && pending) {
    return <SemanticSearchPending gridClassName={gridClassName} />;
  }
  if (bySemantic && semanticError?.offline) {
    // Only a search that runs on an AI provider is marked offline: one on
    // this device keeps its own error below.
    return (
      <EmptyState
        action={{
          icon: <RefreshCw className="size-4" />,
          label: "Try again",
          onClick: retrySearch,
        }}
        description="You are offline. Search by description needs your AI provider."
        descriptionClassName="mx-auto max-w-sm"
        icon={<WifiOff className="size-10" />}
        title="Search could not run"
      />
    );
  }
  if (bySemantic && semanticError) {
    return (
      <EmptyState
        action={openAiSettings}
        description={semanticError.message}
        descriptionClassName="mx-auto max-w-sm"
        icon={<Search className="size-10" />}
        title="Search could not run"
      />
    );
  }
  if (bySemantic && nothingIndexed) {
    return (
      <EmptyState
        action={openAiSettings}
        description="Search can only find indexed projects. Settings > AI shows the index and any problems."
        descriptionClassName="mx-auto max-w-sm"
        icon={<Search className="size-10" />}
        title="No projects are indexed yet"
      />
    );
  }
  if (searching) {
    return (
      <EmptyState
        action={{
          icon: <X className="size-4" />,
          label: "Clear Search",
          onClick: () => setSearchQuery(""),
        }}
        description={
          bySemantic
            ? noMatchDescription(indexing)
            : "Try a different search term"
        }
        icon={<Search className="size-10" />}
        title="No results found"
      />
    );
  }
  return (
    <EmptyState
      action={
        <AddMenu
          onAddVideoClick={create.onUploadVideo}
          onNewFolderClick={create.onNewFolder}
          onNewProjectClick={create.onNewProject}
          triggerClassName="gap-2"
          triggerContent={
            <>
              <Plus className="size-4" />
              Create
            </>
          }
        />
      }
      description={
        folder
          ? `No projects in "${folder.name}" yet`
          : "Start by adding images or extracting frames from videos"
      }
      icon={<GalleryThumbnails className="size-10 fill-muted-foreground" />}
      title={folder ? `"${folder.name}" is empty` : "No projects yet"}
    />
  );
}

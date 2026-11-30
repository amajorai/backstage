import { GalleryThumbnails, Plus, Search, X } from "lucide-react";
import { EmptyState } from "@/components/gallery/EmptyState";
import type { GalleryCreateActions } from "@/components/gallery/GalleryContextMenuContent";
import { AddMenu } from "@/components/toolbar/add-menu";
import type { Folder } from "@/stores/use-folder-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";

interface GalleryEmptyStateProps {
  /** A search is active (it matched nothing). */
  searching: boolean;
  /** The folder being filtered on, if any. */
  folder: Folder | null;
  create: GalleryCreateActions;
}

/** What the gallery grid shows when it has no projects to show. */
export function GalleryEmptyState({
  searching,
  folder,
  create,
}: GalleryEmptyStateProps) {
  const setSearchQuery = useGalleryUIStore((s) => s.setSearchQuery);

  if (searching) {
    return (
      <EmptyState
        action={{
          icon: <X className="size-4" />,
          label: "Clear Search",
          onClick: () => setSearchQuery(""),
        }}
        description="Try a different search term"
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

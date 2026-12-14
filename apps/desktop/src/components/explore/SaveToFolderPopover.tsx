import {
  Credenza,
  CredenzaContent,
  CredenzaTrigger,
} from "@repo/ui/credenza";
import { Check, Folder, Heart, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { OverlayButton } from "@/components/explore/VideoCardFrame";
import { countLabel } from "@/lib/count-label";
import { isComposing } from "@/lib/shortcut-match";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type { YoutubeVideo } from "@/lib/youtube-api";
import { useYtCollectionsStore } from "@/stores/use-yt-collections-store";
import { useYtFavouritesStore } from "@/stores/use-yt-favourites-store";

/**
 * The heart on an Explore video card: saves the video and opens a picker to
 * file it into saved-video folders, create a folder or remove it from saved.
 */
export function SaveToFolderPopover({
  video,
  isFavourite,
}: {
  video: YoutubeVideo;
  isFavourite: boolean;
}) {
  const collections = useYtCollectionsStore((s) => s.collections);
  const folderIds = useYtCollectionsStore((s) => s.membership.get(video.id));
  const [newName, setNewName] = useState("");
  const folderCount = folderIds?.size ?? 0;

  // Saving defaults to "no folder": opening the picker (or hearting) saves the
  // video, then the user may optionally file it into folders.
  const ensureSaved = () => {
    if (!isFavourite) {
      useYtFavouritesStore.getState().addFavourite(video);
    }
  };

  /** Plays the click sound and makes sure the video is saved before `run`. */
  const savedThen = (run: () => unknown) => {
    sounds.click();
    ensureSaved();
    return run();
  };

  const createFolder = async () => {
    const name = newName.trim();
    if (!name) {
      return;
    }
    await savedThen(async () => {
      const store = useYtCollectionsStore.getState();
      const created = await store.createCollection(name);
      if (created) {
        await store.addVideoToCollection(video.id, created.id);
      }
    });
    setNewName("");
  };

  const removeSaved = () => {
    sounds.click();
    const { removeVideoFromCollection } = useYtCollectionsStore.getState();
    for (const collectionId of [...(folderIds ?? [])]) {
      removeVideoFromCollection(video.id, collectionId);
    }
    useYtFavouritesStore.getState().removeFavourite(video.id);
  };

  return (
    <Credenza variant="popover">
      <CredenzaTrigger asChild>
        <OverlayButton
          className={cn(isFavourite && "bg-red-500/90 hover:bg-red-600/90")}
          onClick={() => savedThen(() => undefined)}
          title={isFavourite ? "Saved, edit folders" : "Save"}
        >
          <Heart className={cn("size-3.5", isFavourite && "fill-current")} />
        </OverlayButton>
      </CredenzaTrigger>
      <CredenzaContent align="start" className="w-60 gap-2 p-2" side="bottom" title="Save to folder">
        <div className="px-1 pt-1">
          <p className="font-medium text-sm in-drawer:hidden">Save to folder</p>
          <p className="text-muted-foreground text-xs">
            {folderCount > 0
              ? `In ${countLabel(folderCount, "folder")}`
              : "No folder"}
          </p>
        </div>

        <div className="scrollbar-none flex max-h-48 flex-col gap-0.5 overflow-y-auto">
          {collections.length === 0 ? (
            <p className="px-2 py-1.5 text-muted-foreground text-xs">
              No folders yet. Create one below.
            </p>
          ) : (
            collections.map((col) => (
              <button
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                key={col.id}
                onClick={() =>
                  savedThen(() =>
                    useYtCollectionsStore
                      .getState()
                      .toggleVideoInCollection(video.id, col.id)
                  )
                }
                type="button"
              >
                <Folder
                  className="size-3.5 shrink-0"
                  style={col.color ? { color: col.color } : undefined}
                />
                <span className="flex-1 truncate">{col.name}</span>
                {folderIds?.has(col.id) && (
                  <Check className="size-3.5 shrink-0 text-primary" />
                )}
              </button>
            ))
          )}
        </div>

        <div className="flex items-center gap-1 border-border/50 border-t pt-2">
          <input
            className="h-7 flex-1 rounded-md border border-border bg-background px-2 text-sm outline-none focus:ring-1 focus:ring-primary/30"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !isComposing(e)) {
                createFolder();
              }
            }}
            placeholder="New folder"
            value={newName}
          />
          <button
            aria-label="Create folder"
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={createFolder}
            type="button"
          >
            <Plus className="size-4" />
          </button>
        </div>

        {isFavourite && (
          <button
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-destructive text-sm hover:bg-destructive/10"
            onClick={removeSaved}
            type="button"
          >
            <Trash2 className="size-3.5" />
            Remove from saved
          </button>
        )}
      </CredenzaContent>
    </Credenza>
  );
}

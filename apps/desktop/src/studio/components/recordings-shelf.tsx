// The recordings row at the top of the gallery: screen recordings and
// imported videos with a poster frame, the duration and a video badge.
// Open, rename and delete (after a confirm) from the card or its menu.

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@repo/ui/alert-dialog";
import { Button } from "@repo/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@repo/ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/dialog";
import { Input } from "@repo/ui/input";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  Clapperboard,
  FileVideo,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { sileo } from "sileo";
import { CollapsibleSection } from "@/components/collapsible-section";
import { messageOf } from "@/lib/error-message";
import { isComposing } from "@/lib/shortcut-match";
import {
  click as playClick,
  delete_ as playDelete,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import { useTabsStore } from "@/stores/use-tabs-store";
import { CaptureToolbarButton } from "@/studio/capture-bridge/CaptureToolbarEntry";
import {
  fileInDir,
  formatRecordingDuration,
  type RecordingItem,
  visibleRecordings,
} from "@/studio/lib/recording-library";
import { openRecorder } from "@/studio/stores/studio-ui-store";
import { importVideoFromDisk, openRecordingTab } from "@/studio/studio-actions";

interface RecordingCardProps {
  item: RecordingItem;
  onRename: (item: RecordingItem) => void;
  onDelete: (item: RecordingItem) => void;
}

const posterSrc = (item: RecordingItem): string | null =>
  item.posterPath
    ? convertFileSrc(fileInDir(item.projectDir, item.posterPath))
    : null;

const RecordingCard = ({ item, onRename, onDelete }: RecordingCardProps) => {
  const [posterFailed, setPosterFailed] = useState(false);
  const src = posterFailed ? null : posterSrc(item);
  const open = (): void => {
    playClick();
    openRecordingTab(item);
  };
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <li className="w-52 shrink-0">
          <button
            aria-label={`Open ${item.name} in the video editor`}
            className="group flex w-full flex-col gap-1.5 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            data-recording-id={item.id}
            onClick={open}
            type="button"
          >
            <span className="relative block aspect-video w-full overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/10">
              {src ? (
                // biome-ignore lint/performance/noImgElement: the desktop app is Vite and Tauri, it has no next/image
                // biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event, not something the user does
                <img
                  alt=""
                  className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                  draggable={false}
                  height={117}
                  onError={() => setPosterFailed(true)}
                  src={src}
                  width={208}
                />
              ) : (
                <span className="flex size-full items-center justify-center text-muted-foreground">
                  <Clapperboard aria-hidden="true" className="size-6" />
                </span>
              )}
              <span className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 font-medium text-[11px] text-white">
                <Clapperboard aria-hidden="true" className="size-3" />
                {item.kind === "imported" ? "Video" : "Recording"}
              </span>
              <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/60 px-1.5 py-0.5 font-medium text-[11px] text-white tabular-nums">
                {formatRecordingDuration(item.durationMs)}
              </span>
              <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/20 group-hover:opacity-100">
                <Play
                  aria-hidden="true"
                  className="size-7 fill-white text-white"
                />
              </span>
            </span>
            <span className="truncate px-0.5 font-medium text-sm">
              {item.name}
            </span>
          </button>
        </li>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onClick={open}>
          <Play className="mr-2 size-4" />
          Open in Video Editor
        </ContextMenuItem>
        <ContextMenuItem
          onClick={() => {
            playClick();
            onRename(item);
          }}
        >
          <Pencil className="mr-2 size-4" />
          Rename
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          className="text-destructive"
          onClick={() => {
            playClick();
            onDelete(item);
          }}
        >
          <Trash2 className="mr-2 size-4" />
          Delete
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
};

interface RecordingsShelfProps {
  /** The gallery search; recordings whose name does not match are hidden. */
  query?: string;
  className?: string;
}

export const RecordingsShelf = ({
  query = "",
  className,
}: RecordingsShelfProps) => {
  const items = useRecordingsStore((state) => state.items);
  const [renaming, setRenaming] = useState<RecordingItem | null>(null);
  const [newName, setNewName] = useState("");
  const [deleting, setDeleting] = useState<RecordingItem | null>(null);
  const visible = visibleRecordings(items, query);

  if (visible.length === 0) {
    return null;
  }

  const confirmRename = async (): Promise<void> => {
    const target = renaming;
    const name = newName.trim();
    setRenaming(null);
    if (!(target && name)) {
      return;
    }
    try {
      await useRecordingsStore.getState().rename(target.id, name);
      useTabsStore.getState().updateVideoTabName(target.id, name);
      playSuccess();
    } catch (error) {
      playError();
      sileo.error({
        title: "The recording could not be renamed",
        description: messageOf(error),
      });
    }
  };

  const confirmDelete = async (): Promise<void> => {
    const target = deleting;
    setDeleting(null);
    if (!target) {
      return;
    }
    try {
      useTabsStore.getState().closeVideoTabs(target.id);
      await useRecordingsStore.getState().deleteForever(target.id);
      playDelete();
      sileo.success({ title: `Deleted "${target.name}"` });
    } catch (error) {
      playError();
      sileo.error({
        title: "The recording could not be deleted",
        description: messageOf(error),
      });
    }
  };

  return (
    <>
      <CollapsibleSection
        actions={
          <>
            <Button
              onClick={() => {
                playClick();
                importVideoFromDisk().catch(() => undefined);
              }}
              size="xs"
              variant="ghost"
            >
              <FileVideo />
              Import
            </Button>
            <Button
              className="text-red-600 dark:text-red-400"
              onClick={() => {
                playClick();
                openRecorder();
              }}
              size="xs"
              variant="ghost"
            >
              <Plus />
              Record
            </Button>
            <CaptureToolbarButton />
          </>
        }
        className={cn("px-5 pt-3 pb-1", className)}
        count={visible.length}
        id="home-recordings"
        title="Recordings"
      >
        <ul className="scrollbar-none -mx-1 flex gap-3 overflow-x-auto px-1 pt-2 pb-2">
          {visible.map((item) => (
            <RecordingCard
              item={item}
              key={item.id}
              onDelete={setDeleting}
              onRename={(target) => {
                setNewName(target.name);
                setRenaming(target);
              }}
            />
          ))}
        </ul>
      </CollapsibleSection>

      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setRenaming(null);
          }
        }}
        open={renaming !== null}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename recording</DialogTitle>
          </DialogHeader>
          <Input
            aria-label="Recording name"
            autoFocus
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                newName.trim() &&
                !isComposing(event)
              ) {
                confirmRename().catch(() => undefined);
              }
            }}
            value={newName}
          />
          <DialogFooter>
            <Button onClick={() => setRenaming(null)} variant="ghost">
              Cancel
            </Button>
            <Button
              disabled={!newName.trim()}
              onClick={() => {
                confirmRename().catch(() => undefined);
              }}
            >
              Rename
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) {
            setDeleting(null);
          }
        }}
        open={deleting !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this recording?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting
                ? `"${deleting.name}" and its project folder are deleted from this computer. Exported videos are kept. This cannot be undone.`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => playClick()}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                confirmDelete().catch(() => undefined);
              }}
              variant="destructive"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

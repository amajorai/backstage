// The thumbnail of a reference video: measure YouTube's picture of it, pick
// a picture, or forget what was found.

import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerSeparator,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { Spinner } from "@repo/ui/spinner";
import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "@yusufceng1z/ding-react";
import { FileImage, ImageIcon, ScanSearch, Trash2 } from "lucide-react";
import { runPresetTask } from "@/components/presets/run-preset-task";
import { click as playClick, success as playSuccess } from "@/lib/sounds";
import { createDialogGuard } from "@/studio/lib/dialog-guard";
import {
  linkVideoId,
  measureReferenceThumbnail,
  removeThumbnail,
  useThumbnailStore,
} from "@/studio/references/thumbnail-actions";
import { PICTURE_EXTENSIONS } from "@/studio/references/thumbnail-picture";
import type { VideoReference } from "@/studio/references/types";

const claimPicker = createDialogGuard();

/** Without `choose` it is YouTube's picture; it gives null when closed. */
const measure = (
  collectionId: string,
  referenceId: string,
  choose?: () => Promise<string | null>
): Promise<boolean> =>
  runPresetTask(async () => {
    const path = choose ? await choose() : undefined;
    if (path === null) {
      return;
    }
    const { subjectLooked } = await measureReferenceThumbnail({
      collectionId,
      referenceId,
      subject: true,
      path,
    });
    playSuccess();
    toast.success("Thumbnail measured", {
      description: subjectLooked
        ? undefined
        : "The person or thing in front could not be looked for. The first time needs the internet.",
    });
  }, "The thumbnail could not be measured");

const choosePicture = async (title: string): Promise<string | null> => {
  const release = claimPicker();
  if (!release) {
    return null;
  }
  try {
    return await open({
      multiple: false,
      directory: false,
      title: `Choose the thumbnail of "${title}"`,
      filters: [{ name: "Pictures", extensions: PICTURE_EXTENSIONS }],
    });
  } finally {
    release();
  }
};

interface ThumbnailMenuProps {
  collectionId: string;
  reference: VideoReference;
  locked: boolean;
}

export const ThumbnailMenu = ({
  collectionId,
  reference,
  locked,
}: ThumbnailMenuProps) => {
  const { id, title, thumbnail } = reference;
  const measuring = useThumbnailStore((state) => state.measuring.has(id));
  return (
    <DropDrawer>
      <DropDrawerTrigger
        aria-label={
          measuring
            ? `Measuring the thumbnail of "${title}"`
            : `Thumbnail of "${title}"`
        }
        className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.07] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50"
        disabled={locked || measuring}
        onClick={() => playClick()}
        title="Thumbnail"
      >
        {measuring ? (
          <Spinner className="size-4" />
        ) : (
          <ImageIcon className="size-4" />
        )}
      </DropDrawerTrigger>
      <DropDrawerContent align="end">
        {linkVideoId(reference) ? (
          <DropDrawerItem
            onClick={() => {
              playClick();
              measure(collectionId, id).catch(() => undefined);
            }}
          >
            <ScanSearch />
            Measure the YouTube thumbnail
          </DropDrawerItem>
        ) : null}
        <DropDrawerItem
          onClick={() => {
            playClick();
            measure(collectionId, id, () => choosePicture(title)).catch(
              () => undefined
            );
          }}
        >
          <FileImage />
          Choose a thumbnail picture
        </DropDrawerItem>
        {thumbnail ? (
          <>
            <DropDrawerSeparator />
            <DropDrawerItem
              onClick={() => {
                playClick();
                runPresetTask(
                  () => removeThumbnail(collectionId, id),
                  "The thumbnail could not be removed"
                ).catch(() => undefined);
              }}
              variant="destructive"
            >
              <Trash2 />
              Forget the thumbnail
            </DropDrawerItem>
          </>
        ) : null}
      </DropDrawerContent>
    </DropDrawer>
  );
};

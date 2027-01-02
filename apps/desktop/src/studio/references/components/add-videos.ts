// Adding videos from the page: the file dialog or a drop, and what the user
// is told about it.

import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "@yusufceng1z/ding-react";
import { runPresetTask } from "@/components/presets/run-preset-task";
import { countLabel } from "@/lib/count-label";
import { error as playError, success as playSuccess } from "@/lib/sounds";
import { createDialogGuard } from "@/studio/lib/dialog-guard";
import { IMPORT_VIDEO_EXTENSIONS } from "@/studio/lib/import-video";
import {
  addDroppedVideos,
  addReferenceFiles,
} from "@/studio/references/reference-actions";

const FAILURE = "The videos could not be added";

const claimPicker = createDialogGuard();

const report = (added: number, skipped: number): void => {
  if (added > 0) {
    playSuccess();
    toast.success(`Added ${countLabel(added, "video")}`, {
      description:
        skipped > 0
          ? `${countLabel(skipped, "video")} ${skipped === 1 ? "was" : "were"} in this collection already.`
          : undefined,
    });
    return;
  }
  if (skipped > 0) {
    toast.info(
      skipped === 1
        ? "This video is in the collection already"
        : "These videos are in the collection already"
    );
  }
};

/** Asks for video files. Without a collection they start a new one. */
export const pickVideos = async (
  collectionId: string | null
): Promise<void> => {
  const release = claimPicker();
  if (!release) {
    return;
  }
  try {
    await runPresetTask(async () => {
      const picked = await open({
        multiple: true,
        directory: false,
        title: "Add videos you like",
        filters: [{ name: "Videos", extensions: IMPORT_VIDEO_EXTENSIONS }],
      });
      if (!picked || picked.length === 0) {
        return;
      }
      const { added, skipped } = await addReferenceFiles({
        collectionId,
        files: picked.map((path) => ({ path })),
      });
      report(added.length, skipped);
    }, FAILURE);
  } finally {
    release();
  }
};

/** Adds dropped video files. Without a collection they start a new one. */
export const dropVideos = async (
  collectionId: string | null,
  files: readonly File[]
): Promise<void> => {
  await runPresetTask(async () => {
    const { added, skipped, problems } = await addDroppedVideos({
      collectionId,
      files,
    });
    report(added.length, skipped);
    if (problems.length > 0) {
      playError();
      toast.error(
        problems.length === 1
          ? "A video could not be added"
          : `${problems.length} videos could not be added`,
        { description: problems.join(" ") }
      );
    }
  }, FAILURE);
};

// What the app does with studio projects: open one in a video tab, take a
// finished recording into the library, import a video file. Shared by the
// gallery, the menus, the command palette and `StudioHost`.

import { sileo } from "sileo";
import { messageOf } from "@/lib/error-message";
import { logger } from "@/lib/logger";
import * as sounds from "@/lib/sounds";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import { useTabsStore } from "@/stores/use-tabs-store";
import { createDialogGuard } from "@/studio/lib/dialog-guard";
import type { ImportOutcome } from "@/studio/lib/import-video";
import type { RecordingItem } from "@/studio/lib/recording-library";
import { useStudioUiStore } from "@/studio/stores/studio-ui-store";
import type { StudioProject } from "@/studio/types";

/** Opens (or focuses) the video tab of a library recording. */
export const openRecordingTab = (
  item: Pick<RecordingItem, "id" | "projectDir" | "name">,
  options?: { background?: boolean }
): void => {
  useTabsStore
    .getState()
    .openVideoTab(
      { projectId: item.id, projectDir: item.projectDir, name: item.name },
      options
    );
};

/**
 * A recording was stopped and its project written: list it in the library
 * and open it in a new video tab, like Cap does.
 */
export const takeFinishedProject = async (
  projectDir: string,
  project: StudioProject
): Promise<void> => {
  // The tab opens at once; the poster is saved in the background.
  openRecordingTab({ id: project.id, projectDir, name: project.name });
  try {
    await useRecordingsStore.getState().addProject(projectDir, project);
  } catch (error) {
    logger.error(
      { err: error, projectDir },
      "[Studio] Could not list the recording"
    );
  }
};

type ImportModule = typeof import("@/studio/lib/import-video");
type ImportedVideo = Awaited<ReturnType<ImportModule["pickAndImportVideo"]>>;

/**
 * Runs one import with the shared feedback: the "Importing" toast, then the
 * success toast and the video tab, or a clear error. Video tools missing
 * opens the record dialog, which walks the user through the one-time
 * download.
 */
const runImport = async (
  module: ImportModule,
  task: (onStart: (name: string) => void) => Promise<ImportedVideo>
): Promise<ImportOutcome> => {
  try {
    const imported = await task((name) => {
      sileo.info({
        title: "Importing video",
        description: `${name} is being prepared for the editor.`,
      });
    });
    if (!imported) {
      return "cancelled";
    }
    await takeFinishedProject(imported.projectDir, imported.project);
    sounds.success();
    sileo.success({
      title: "Video imported",
      description: imported.project.name,
    });
    return "imported";
  } catch (error) {
    if (error instanceof module.VideoToolsMissingError) {
      sileo.info({
        title: "Set up the video tools first",
        description:
          "Backstage needs its video tools to import a file. Finish the setup, then import again.",
      });
      useStudioUiStore.getState().openRecorder();
      return "tools-missing";
    }
    logger.error({ err: error }, "[Studio] Import failed");
    sounds.error();
    sileo.error({
      title: "The video could not be imported",
      description: messageOf(error),
    });
    return "failed";
  }
};

/** One "Import video" file dialog at a time. */
const importPicker = createDialogGuard();

/**
 * "Import video": pick a file, import it and open it in a video tab. A
 * second click while the file dialog is up does nothing; once a file is
 * picked, another import can start next to it.
 */
export const importVideoFromDisk = async (): Promise<void> => {
  const closePicker = importPicker();
  if (!closePicker) {
    return;
  }
  try {
    const module = await import("@/studio/lib/import-video");
    await runImport(module, (onStart) =>
      module.pickAndImportVideo((name) => {
        closePicker();
        onStart(name);
      })
    );
  } finally {
    closePicker();
  }
};

/**
 * Video files dropped on the gallery: each one is imported in turn and
 * opens in its own video tab.
 */
export const importDroppedVideos = async (
  files: readonly File[]
): Promise<void> => {
  const module = await import("@/studio/lib/import-video");
  await module.importInTurn(files, (file) =>
    runImport(module, (onStart) => {
      onStart(module.projectNameFromPath(file.name));
      return module.importDroppedVideo(file);
    })
  );
};

// What the app does with studio projects: open one in a video tab, take a
// finished recording into the library, import a video file. Shared by the
// gallery, the menus, the command palette and `StudioHost`.

import { sileo } from "sileo";
import { logger } from "@/lib/logger";
import * as sounds from "@/lib/sounds";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import { useTabsStore } from "@/stores/use-tabs-store";
import type { RecordingItem } from "@/studio/lib/recording-library";
import { useStudioUiStore } from "@/studio/stores/studio-ui-store";
import type { StudioProject } from "@/studio/types";

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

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

/** Puts a recording in the trash and closes its tabs. */
export const trashRecording = async (item: RecordingItem): Promise<void> => {
  useTabsStore.getState().closeVideoTabs(item.id);
  await useRecordingsStore.getState().moveToTrash(item.id);
  sounds.delete_();
  sileo.info({ title: `Moved "${item.name}" to the trash` });
};

type ImportModule = typeof import("@/studio/lib/import-video");
type ImportedVideo = Awaited<ReturnType<ImportModule["pickAndImportVideo"]>>;

/**
 * Runs one import with the shared feedback: a busy flag, the success toast
 * and the video tab, or a clear error. Video tools missing opens the record
 * dialog, which walks the user through the one-time download.
 */
const runImport = async (
  task: (
    module: ImportModule,
    onStart: (name: string) => void
  ) => Promise<ImportedVideo>
): Promise<void> => {
  const ui = useStudioUiStore.getState();
  const module = await import("@/studio/lib/import-video");
  try {
    const imported = await task(module, (name) => {
      ui.setImporting(true);
      sileo.info({
        title: "Importing video",
        description: `${name} is being prepared for the editor.`,
      });
    });
    if (!imported) {
      return;
    }
    await takeFinishedProject(imported.projectDir, imported.project);
    sounds.success();
    sileo.success({
      title: "Video imported",
      description: imported.project.name,
    });
  } catch (error) {
    if (error instanceof module.VideoToolsMissingError) {
      sileo.info({
        title: "Set up the video tools first",
        description:
          "Backstage needs its video tools to import a file. Finish the setup, then import again.",
      });
      ui.openRecorder();
      return;
    }
    logger.error({ err: error }, "[Studio] Import failed");
    sounds.error();
    sileo.error({
      title: "The video could not be imported",
      description: messageOf(error),
    });
  } finally {
    useStudioUiStore.getState().setImporting(false);
  }
};

/** "Import video": pick a file, import it and open it in a video tab. */
export const importVideoFromDisk = async (): Promise<void> => {
  if (useStudioUiStore.getState().importing) {
    return;
  }
  await runImport((module, onStart) => module.pickAndImportVideo(onStart));
};

/**
 * Video files dropped on the gallery: each one is imported in turn and
 * opens in its own video tab.
 */
export const importDroppedVideos = async (
  files: readonly File[]
): Promise<void> => {
  for (const file of files) {
    await runImport(async (module, onStart) => {
      onStart(module.projectNameFromPath(file.name));
      return await module.importDroppedVideo(file);
    });
  }
};

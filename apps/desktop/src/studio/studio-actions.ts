// What the app does with studio projects: open one in a video tab, take a
// finished recording into the library, import a video file. Shared by the
// gallery, the menus, the command palette and `StudioHost`.

import { toast } from "@yusufceng1z/ding-react";
import { messageOf } from "@/lib/error-message";
import { logger } from "@/lib/logger";
import { error as errorSound, success as successSound } from "@/lib/sounds";
import { beginJob } from "@/lib/updates/running-jobs";
import { requestCloseTab } from "@/stores/tab-close";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import { useTabsStore } from "@/stores/use-tabs-store";
import type { DesignForTimeline } from "@/studio/lib/design-timeline";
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

/**
 * The same for a video that did not exist before: a recording or an import.
 * It also gets the user's default style, in the background.
 */
export const takeNewVideo = async (
  projectDir: string,
  project: StudioProject
): Promise<void> => {
  await takeFinishedProject(projectDir, project);
  import("@/studio/presets/edit-style/default-style")
    .then(({ applyDefaultStyle }) => applyDefaultStyle(project.id))
    .catch((error) => {
      logger.error(
        { err: error, projectDir },
        "[Studio] Could not load the default style"
      );
    });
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
  let endJob = (): void => undefined;
  try {
    const imported = await task((name) => {
      endJob = beginJob("A video import");
      toast.info("Importing video", {
        description: `${name} is being prepared for the editor.`,
      });
    });
    if (!imported) {
      return "cancelled";
    }
    await takeNewVideo(imported.projectDir, imported.project);
    successSound();
    toast.success("Video imported", { description: imported.project.name });
    return "imported";
  } catch (error) {
    if (error instanceof module.VideoToolsMissingError) {
      toast.info("Set up the video tools first", {
        description:
          "Backstage needs its video tools to import a file. Finish the setup, then import again.",
      });
      useStudioUiStore.getState().openRecorder();
      return "tools-missing";
    }
    logger.error({ err: error }, "[Studio] Import failed");
    errorSound();
    toast.error("The video could not be imported", {
      description: messageOf(error),
    });
    return "failed";
  } finally {
    endJob();
  }
};

/** The two ways one project opens (see `lib/design-timeline.ts`). */
export type ProjectMode = "image" | "timeline";

let switching = false;

/**
 * Runs a switch between image and timeline mode with the shared feedback: a
 * loading toast while the pages become video (or the frame becomes an
 * image), then the other tab, or a clear error. One switch at a time.
 * With `replaceTab`, the other mode takes the place of the tab the switch
 * was made in, so a project keeps one tab like in Canva. A video that cannot
 * be saved asks before its tab goes.
 * True when the other tab opened.
 */
export const runModeSwitch = async (
  target: ProjectMode,
  task: () => Promise<void>,
  replaceTab = false
): Promise<boolean> => {
  if (switching) {
    return false;
  }
  switching = true;
  const sourceTabId = useTabsStore.getState().activeTabId;
  const toastId = toast.loading(
    target === "timeline" ? "Opening on the timeline" : "Opening as an image",
    { duration: 0 }
  );
  try {
    await task();
    toast.dismiss(toastId);
    const tabs = useTabsStore.getState();
    if (replaceTab && sourceTabId && tabs.activeTabId !== sourceTabId) {
      const source = tabs.tabs.find((tab) => tab.id === sourceTabId);
      if (source?.kind === "video") {
        // Not awaited: the switch is done, whatever the answer is.
        requestCloseTab(sourceTabId);
      } else {
        tabs.closeTab(sourceTabId);
      }
    }
    return true;
  } catch (error) {
    toast.dismiss(toastId);
    const { VideoToolsMissingError } = await import(
      "@/studio/lib/import-video"
    );
    if (error instanceof VideoToolsMissingError) {
      toast.info("Set up the video tools first", {
        description:
          "Backstage needs its video tools to put a design on the timeline. Finish the setup, then switch again.",
      });
      useStudioUiStore.getState().openRecorder();
      return false;
    }
    logger.error({ err: error, target }, "[Studio] Mode switch failed");
    errorSound();
    toast.error(
      target === "timeline"
        ? "The design could not open on the timeline"
        : "The video could not open as an image",
      { description: messageOf(error) }
    );
    return false;
  } finally {
    switching = false;
  }
};

/** Opens a design on the timeline. True when the video tab opened. */
export const openDesignAsVideo = (design: DesignForTimeline) =>
  runModeSwitch("timeline", async () => {
    const { openDesignOnTimeline } = await import(
      "@/studio/lib/design-timeline"
    );
    await openDesignOnTimeline(design);
  });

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

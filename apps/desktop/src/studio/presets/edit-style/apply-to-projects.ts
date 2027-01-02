// Gives several videos a style, one after the other. An open video gets it in
// its editor; a closed one is changed on disk and opens with one undo step.
// A video that fails gets its reason in its own line, and the next one starts.

import { messageOf } from "@/lib/error-message";
import { logger } from "@/lib/logger";
import { useTabsStore } from "@/stores/use-tabs-store";
import type { AiContext } from "@/studio/ai/actions";
import { liveAiContext } from "@/studio/ai/engines/live";
import { adoptBackgroundImage } from "@/studio/lib/background-image";
import { deepEqual } from "@/studio/lib/history";
import { openEditorFor, whenEditorOpens } from "@/studio/lib/open-editors";
import { loadCursorSafely, loadMediaUrls } from "@/studio/lib/project-media";
import {
  loadProject,
  mediaExists,
  saveProject,
} from "@/studio/lib/project-storage";
import { saveOpenEditor } from "@/studio/lib/save-open-editor";
import { withSavedUndo } from "@/studio/lib/saved-undo";
import {
  APPLY_STYLE_LABEL,
  applyEditStyleToEditor,
} from "@/studio/presets/edit-style/edit-style-actions";
import type {
  EditStyle,
  StyleCheck,
  StylePartKey,
} from "@/studio/presets/edit-style/types";
import {
  createVideoEditorStore,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";
import { hasRecording, type RecordingProject } from "@/studio/types";

export interface StyledProject {
  id: string;
  name: string;
  projectDir: string;
}

export interface ProjectResult {
  projectId: string;
  name: string;
  /** `same`: the video already was like this, nothing was written. */
  status: "applied" | "same" | "failed";
  /** Plain words: why it failed, or the numbers that were not reached. */
  note: string | null;
}

export interface ApplyToProjectsOptions {
  parts?: readonly StylePartKey[];
  ai?: AiContext;
  /** Called before each video with how many are done. */
  onProgress?: (done: number, results: readonly ProjectResult[]) => void;
  /** Asked before each video; the rest is left alone. */
  isStopped?: () => boolean;
  /** Called after a closed video was written (the library reads it again). */
  onWritten?: (projectId: string) => Promise<void>;
}

/** A tab that is still opening its video gets this long. */
const OPENING_LIMIT_MS = 10_000;
/** The editor of a closed video never saves by itself. */
const NO_AUTOSAVE_MS = 2_000_000_000;

interface Outcome {
  changed: boolean;
  checks: StyleCheck[];
}

/** The open editor of a video, also of a tab that is still loading it. */
const editorOf = async (
  projectId: string
): Promise<VideoEditorStore | null> => {
  const open = openEditorFor(projectId);
  if (open) {
    return open;
  }
  const hasTab = useTabsStore
    .getState()
    .tabs.some((tab) => tab.kind === "video" && tab.projectId === projectId);
  return hasTab ? await whenEditorOpens(projectId, OPENING_LIMIT_MS) : null;
};

const applyOnce = async (
  editor: VideoEditorStore,
  style: EditStyle,
  { parts, ai = liveAiContext }: ApplyToProjectsOptions
): Promise<Outcome> => {
  const before = editor.getState().edit;
  const checks = await applyEditStyleToEditor(editor, style, parts, ai);
  return { changed: !deepEqual(before, editor.getState().edit), checks };
};

const applyToOpen = async (
  editor: VideoEditorStore,
  style: EditStyle,
  options: ApplyToProjectsOptions
): Promise<Outcome> => {
  const outcome = await applyOnce(editor, style, options);
  const problem = await saveOpenEditor(editor);
  if (problem) {
    throw new Error(`Applied, but it could not be saved yet. ${problem}`);
  }
  return outcome;
};

const readClosed = async (projectDir: string): Promise<RecordingProject> => {
  const project = await adoptBackgroundImage(
    projectDir,
    await loadProject(projectDir)
  );
  if (!hasRecording(project)) {
    throw new Error("This video has no recording.");
  }
  if (!(await mediaExists(projectDir, project.sources.display.path))) {
    throw new Error("The screen recording of this video is missing.");
  }
  return project;
};

const applyToClosed = async (
  { id, projectDir }: StyledProject,
  style: EditStyle,
  options: ApplyToProjectsOptions
): Promise<Outcome> => {
  const project = await readClosed(projectDir);
  const [cursorTrack, media] = await Promise.all([
    loadCursorSafely(projectDir, project),
    loadMediaUrls(projectDir, project),
  ]);
  const editor = createVideoEditorStore({
    projectDir,
    project,
    cursorTrack,
    media,
    saveFn: (_dir, unsaved) => Promise.resolve(unsaved),
    autosaveDelayMs: NO_AUTOSAVE_MS,
  });
  try {
    const outcome = await applyOnce(editor, style, options);
    // Opened while this was working: that editor holds the video now.
    const opened = await editorOf(id);
    if (opened) {
      return await applyToOpen(opened, style, options);
    }
    if (outcome.changed) {
      const { edit } = editor.getState();
      // Renamed while this was working: the name on disk is the new one.
      const { name } = await loadProject(projectDir);
      await saveProject(
        projectDir,
        withSavedUndo({ ...project, name }, edit, APPLY_STYLE_LABEL)
      );
      await options.onWritten?.(id);
    }
    return outcome;
  } finally {
    await editor.getState().dispose({ save: false });
  }
};

/** "Cuts a minute, Longest pause", or null when every number was reached. */
const missedNote = (checks: readonly StyleCheck[]): string | null => {
  const missed = checks.filter(({ matches }) => !matches);
  return missed.length > 0
    ? `Not reached: ${missed.map(({ label }) => label).join(", ")}`
    : null;
};

const applyToOne = async (
  project: StyledProject,
  style: EditStyle,
  options: ApplyToProjectsOptions
): Promise<ProjectResult> => {
  const line = { projectId: project.id, name: project.name };
  try {
    const editor = await editorOf(project.id);
    const { changed, checks } = editor
      ? await applyToOpen(editor, style, options)
      : await applyToClosed(project, style, options);
    return {
      ...line,
      status: changed ? "applied" : "same",
      note: missedNote(checks),
    };
  } catch (error) {
    logger.warn(
      { err: error, projectId: project.id },
      "[Styles] Could not apply a style to a video"
    );
    return { ...line, status: "failed", note: messageOf(error) };
  }
};

/** One line per video, in the order given; stopped early, fewer lines. */
export const applyStyleToProjects = async (
  projects: readonly StyledProject[],
  style: EditStyle,
  options: ApplyToProjectsOptions = {}
): Promise<ProjectResult[]> => {
  const results: ProjectResult[] = [];
  for (const project of projects) {
    if (options.isStopped?.()) {
      break;
    }
    options.onProgress?.(results.length, [...results]);
    results.push(await applyToOne(project, style, options));
  }
  options.onProgress?.(results.length, [...results]);
  return results;
};

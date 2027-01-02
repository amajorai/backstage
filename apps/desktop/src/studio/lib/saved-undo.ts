// One undo step that is saved with a project. A style can be applied to a
// video that is not open; the edit it had before goes into `project.json`, so
// the video opens with that one step to undo. It is gone after the next save
// of the open editor, like the rest of its history after a close.

import { logger } from "@/lib/logger";
import {
  migrateStudioProject,
  type RecordingProject,
  type VideoEdit,
} from "@/studio/types";

export interface UndoStep {
  edit: VideoEdit;
  label: string;
}

/** The project after a change made while it was closed. */
export const withSavedUndo = (
  project: RecordingProject,
  edit: VideoEdit,
  label: string
): RecordingProject => ({
  ...project,
  edit,
  savedUndo: {
    schemaVersion: project.schemaVersion,
    edit: project.edit,
    label,
  },
});

/** Takes the step out of the project: it belongs to the open editor now. */
export const takeSavedUndo = (
  project: RecordingProject
): { project: RecordingProject; undo: UndoStep | null } => {
  const { savedUndo, ...rest } = project;
  if (!savedUndo) {
    return { project, undo: null };
  }
  try {
    const { edit } = migrateStudioProject({
      ...rest,
      schemaVersion: savedUndo.schemaVersion,
      edit: savedUndo.edit,
    });
    return { project: rest, undo: { edit, label: savedUndo.label } };
  } catch (error) {
    // A damaged step is no reason not to open the video.
    logger.warn(
      { err: error, projectId: project.id },
      "[Studio] The saved undo step is unreadable"
    );
    return { project: rest, undo: null };
  }
};

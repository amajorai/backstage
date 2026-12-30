// Recordings that ended without a project: Backstage was quit or crashed
// during the take, or its files could not be put together at stop. Rust finds
// them and makes the screen file (`recorder/recover.rs`); this writes their
// projects and puts them into the library. Runs once per start of the app.

import { toast } from "@yusufceng1z/ding-react";
import { logger } from "@/lib/logger";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import {
  type RecoveredRecording,
  recoverRecordings,
} from "@/studio/lib/native";
import {
  type FinishRecordingOutput,
  finishRecording,
} from "@/studio/recorder/finish-recording";

export interface RecoverRecordingsDeps {
  recover: () => Promise<RecoveredRecording[]>;
  finish: (
    input: Parameters<typeof finishRecording>[0]
  ) => Promise<FinishRecordingOutput>;
  addProject: (output: FinishRecordingOutput) => Promise<unknown>;
}

const defaultDeps: RecoverRecordingsDeps = {
  recover: recoverRecordings,
  finish: (input) => finishRecording(input),
  addProject: ({ projectDir, project }) =>
    useRecordingsStore.getState().addProject(projectDir, project),
};

/**
 * Makes a project of every lost take and resolves them. One that fails is
 * logged and stays on disk, so the next start tries it again.
 */
export const recoverLostRecordings = async (
  deps: RecoverRecordingsDeps = defaultDeps
): Promise<FinishRecordingOutput[]> => {
  const saved: FinishRecordingOutput[] = [];
  for (const lost of await deps.recover()) {
    try {
      const output = await deps.finish({
        result: lost.result,
        projectName: lost.projectName,
        // When the countdown ended is not known any more.
        headMs: 0,
        tracks: lost.tracks.map((track) => ({ ...track, ok: true as const })),
        now: new Date(lost.startedAtEpochMs),
      });
      saved.push(output);
      await deps.addProject(output);
    } catch (error) {
      logger.error(
        { err: error, projectId: lost.result.projectId },
        "[Recorder] A lost recording was not recovered"
      );
    }
  }
  return saved;
};

let started = false;

/** Recovers lost recordings once per start and says so. */
export const recoverRecordingsOnStart = async (): Promise<void> => {
  if (started) {
    return;
  }
  started = true;
  for (const { project, warnings } of await recoverLostRecordings()) {
    toast.success("Recording recovered", { description: project.name });
    for (const warning of warnings) {
      toast.warning("Part of the recording is missing", {
        description: warning,
      });
    }
  }
};

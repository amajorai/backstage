// The recorder actions with their user feedback (sounds and toasts). Shared by
// the recording bar buttons and the recorder hotkeys, so both say the same.

import { sileo } from "sileo";
import { logger } from "@/lib/logger";
import * as sounds from "@/lib/sounds";
import { recorderStore } from "@/studio/stores/recorder-store";

export const stopRecordingWithFeedback = async (): Promise<void> => {
  const output = await recorderStore.getState().stop();
  if (!output) {
    // The failure is reported by the phase watcher in `RecordingBar`.
    return;
  }
  sounds.success();
  sileo.success({ title: "Recording saved", description: output.project.name });
  for (const warning of output.warnings) {
    sileo.warning({
      title: "Part of the recording is missing",
      description: warning,
    });
  }
};

export const discardRecordingWithFeedback = async (): Promise<void> => {
  await recorderStore.getState().discard();
  const { error, phase } = recorderStore.getState();
  if (phase === "error" && error) {
    sileo.error({
      title: "Recording discarded with a problem",
      description: error,
    });
  } else {
    sileo.info({ title: "Recording discarded" });
  }
};

export const restartRecordingWithFeedback = async (): Promise<void> => {
  await recorderStore.getState().restart();
  const { error, phase } = recorderStore.getState();
  if (phase === "error" && error) {
    sileo.error({
      title: "The recording could not restart",
      description: error,
    });
  }
};

export const logRecorderFailure = (action: string) => (error: unknown) => {
  logger.error({ err: error }, `[Recorder] ${action} failed`);
};

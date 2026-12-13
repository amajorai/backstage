// The recorder actions with their user feedback (sounds and toasts). Shared by
// the recording bar buttons and the recorder hotkeys, so both say the same.

import { toast } from "@yusufceng1z/ding-react";
import { logger } from "@/lib/logger";
import { success as successSound } from "@/lib/sounds";
import { recorderStore } from "@/studio/stores/recorder-store";

export const stopRecordingWithFeedback = async (): Promise<void> => {
  const output = await recorderStore.getState().stop();
  if (!output) {
    // The failure is reported by the phase watcher in `RecordingBar`.
    return;
  }
  successSound();
  toast.success("Recording saved", { description: output.project.name });
  for (const warning of output.warnings) {
    toast.warning("Part of the recording is missing", { description: warning });
  }
};

export const discardRecordingWithFeedback = async (): Promise<void> => {
  await recorderStore.getState().discard();
  const { error, phase } = recorderStore.getState();
  if (phase === "error" && error) {
    toast.error("Recording discarded with a problem", { description: error });
  } else {
    toast.info("Recording discarded");
  }
};

export const restartRecordingWithFeedback = async (): Promise<void> => {
  await recorderStore.getState().restart();
  const { error, phase } = recorderStore.getState();
  if (phase === "error" && error) {
    toast.error("The recording could not restart", { description: error });
  }
};

export const logRecorderFailure = (action: string) => (error: unknown) => {
  logger.error({ err: error }, `[Recorder] ${action} failed`);
};

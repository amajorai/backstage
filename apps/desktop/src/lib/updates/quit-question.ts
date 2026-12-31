// Quitting while a job runs (an export, an import, a backup) would cut it
// off, so the quit is called off and the user is asked first. A recording
// needs no question: a quit saves it.

import { create } from "zustand";
import { logger } from "@/lib/logger";
import { runningJob } from "@/lib/updates/running-jobs";
import { quitHold, quitNow } from "@/studio/lib/capture-native";

/** The job the user is asked about; null while there is no question. */
export const useQuitQuestion = create<{ job: string | null }>(() => ({
  job: null,
}));

/** The user chose to quit all the same: the next close goes through. */
let agreed = false;

/** Asks when a job runs. True: the close must not go on. */
export const askBeforeQuit = async (): Promise<boolean> => {
  const job = runningJob();
  if (agreed || job === null) {
    agreed = false;
    return false;
  }
  await quitHold();
  useQuitQuestion.setState({ job });
  return true;
};

export const keepWorking = (): void => {
  useQuitQuestion.setState({ job: null });
};

export const quitAnyway = async (): Promise<void> => {
  useQuitQuestion.setState({ job: null });
  agreed = true;
  try {
    await quitNow();
  } catch (error) {
    agreed = false;
    logger.error({ err: error }, "[App] Could not quit");
  }
};

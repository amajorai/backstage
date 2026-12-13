// How a preset action reports back: a sound and, when it fails, a toast that
// says what went wrong. Shared by the video editor and the image editor
// preset lists.

import { toast } from "@yusufceng1z/ding-react";
import { logger } from "@/lib/logger";
import { error as playError } from "@/lib/sounds";

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Runs a preset action. Resolves true when it worked; on failure logs it,
 * plays the error sound, shows `failureTitle` with the reason and resolves
 * false (never rejects, so callers can fire and forget).
 */
export const runPresetTask = async (
  task: () => Promise<void> | void,
  failureTitle: string
): Promise<boolean> => {
  try {
    await task();
    return true;
  } catch (error) {
    logger.error({ err: error }, `[Presets] ${failureTitle}`);
    playError();
    toast.error(failureTitle, { description: errorMessage(error) });
    return false;
  }
};

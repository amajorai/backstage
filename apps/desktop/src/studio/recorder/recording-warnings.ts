// The message after a recording with a problem.

import { toast } from "@yusufceng1z/ding-react";

/** Long enough to read two sentences. */
const WARNING_MS = 10_000;

/** One message for all of it: a second message would replace the first. */
export const showRecordingWarnings = (warnings: readonly string[]): void => {
  if (warnings.length > 0) {
    toast.warning("Part of the recording is missing", {
      description: warnings.join(" "),
      duration: WARNING_MS,
    });
  }
};

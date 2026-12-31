// A take that outlived the page. ffmpeg runs in Rust, so a reload of the
// webview leaves the screen recording running while the recorder store starts
// empty. The first status with a session brings the recording bar back. The
// camera and the microphone ended with the old page; what they wrote until
// then is in the project folder and Stop saves it.

import type { RecordingResult, RecordingStatus } from "@/studio/lib/native";
import type { WebviewTrackOutcome } from "@/studio/recorder/finish-recording";
import { transition } from "@/studio/recorder/recorder-phase";
import { defaultRecordingName } from "@/studio/recorder/recording-math";
import {
  type RecorderContext,
  SESSION_RESET,
} from "@/studio/stores/recorder-store/context";
import type { RecorderSetup } from "@/studio/stores/recorder-store/setup";

const RELOAD_NOTICE =
  "Backstage reloaded during this recording. The screen is still recorded, but the camera and the microphone are not.";

/** Shown when Restart does not know what the old page recorded. */
export const NO_RESTART_AFTER_RELOAD =
  "Could not restart, because Backstage reloaded during this recording. Stop or discard it, then start a new one.";

/**
 * Takes over the running take of `status` when this page has not begun one of
 * its own. Returns whether it did. Every take and every cancel of this page
 * raises the session token, so a late status of one never brings it back.
 */
export const restoreTake = (
  { set, get, runtime, move, nextSession }: RecorderContext,
  { releaseDevices }: RecorderSetup,
  { phase, session }: RecordingStatus
): boolean => {
  if (
    !session ||
    runtime.sessionToken !== 0 ||
    (phase !== "recording" && phase !== "paused") ||
    transition(get().phase, "restore") === null
  ) {
    return false;
  }
  nextSession();
  runtime.restored = true;
  // The setup may have opened them already; this take cannot use them.
  releaseDevices();
  set({
    ...SESSION_RESET,
    session,
    projectName: defaultRecordingName(new Date(session.startedAtEpochMs)),
    systemAudioNotice: [RELOAD_NOTICE, session.systemAudioError]
      .filter(Boolean)
      .join(" "),
    error: null,
  });
  return move("restore");
};

/** The device files that the old page left, each with why it is short. */
export const tracksBeforeReload = ({
  webviewTracks = [],
}: RecordingResult): WebviewTrackOutcome[] =>
  webviewTracks.map((track) => ({
    ...track,
    ok: true,
    endedEarly: "Backstage reloaded during the recording.",
  }));

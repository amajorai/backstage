// The real native calls behind the recorder store. Tests pass fakes instead.

import {
  cancelRecording,
  onRecordingStatus,
  onSystemAudioLost,
  pauseRecording,
  resumeRecording,
  startRecording,
  stopRecording,
} from "@/studio/lib/native";
import { finishRecording } from "@/studio/recorder/finish-recording";
import { startWebviewTracks } from "@/studio/recorder/use-webview-tracks";
import type { RecorderDeps } from "@/studio/stores/recorder-store/types";

export const defaultRecorderDeps: RecorderDeps = {
  startRecording,
  pauseRecording,
  resumeRecording,
  stopRecording,
  cancelRecording,
  onRecordingStatus,
  onSystemAudioLost,
  getUserMedia: (constraints) =>
    navigator.mediaDevices.getUserMedia(constraints),
  startWebviewTracks: (options) => startWebviewTracks(options),
  finishRecording: (input) => finishRecording(input),
  now: () => Date.now(),
  sleep: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
};

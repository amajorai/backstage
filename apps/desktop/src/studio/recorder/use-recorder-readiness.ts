// The two gates in front of the recorder, read each time the dialog opens:
// is ffmpeg there, and can this session capture the screen at all.

import { useCallback, useEffect, useState } from "react";
import { messageOf } from "@/lib/error-message";
import {
  type CaptureCapabilities,
  captureCapabilities,
  type FfmpegStatus,
  ffmpegStatus,
} from "@/studio/lib/native";
import { captureBlocked } from "@/studio/recorder/CaptureGate";

export interface RecorderReadiness {
  ffmpeg: FfmpegStatus | null;
  capabilities: CaptureCapabilities | null;
  /** True until both answers are in for the first time. */
  loading: boolean;
  /** The answers were read since the dialog opened, not the time before. */
  answered: boolean;
  /** True while "Check again" runs. */
  checking: boolean;
  /** A native call failed (for example the Rust side is missing). */
  error: string | null;
  setFfmpeg: (status: FfmpegStatus) => void;
  recheck: () => void;
}

/** True when a recording can start: the video tools and the screen are there. */
export const recorderIsReady = ({
  ffmpeg,
  capabilities,
}: Pick<RecorderReadiness, "ffmpeg" | "capabilities">): boolean =>
  ffmpeg?.state === "ready" &&
  capabilities !== null &&
  !captureBlocked(capabilities);

/**
 * True when nothing is left to set up. The answers of the last time stay on
 * screen while the new ones are read, and they can be wrong by now.
 */
export const setupIsSolved = (
  readiness: Pick<RecorderReadiness, "ffmpeg" | "capabilities" | "answered">
): boolean => readiness.answered && recorderIsReady(readiness);

export const useRecorderReadiness = (open: boolean): RecorderReadiness => {
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus | null>(null);
  const [capabilities, setCapabilities] = useState<CaptureCapabilities | null>(
    null
  );
  const [answered, setAnswered] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    // `request` changes on "Check again".
    if (!open || request < 0) {
      return;
    }
    let cancelled = false;
    setChecking(true);
    setError(null);
    Promise.all([ffmpegStatus(), captureCapabilities()])
      .then(([nextFfmpeg, nextCapabilities]) => {
        if (!cancelled) {
          setFfmpeg(nextFfmpeg);
          setCapabilities(nextCapabilities);
          setAnswered(true);
        }
      })
      .catch((readError: unknown) => {
        if (!cancelled) {
          setError(`The recorder could not start up. ${messageOf(readError)}`);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setChecking(false);
        }
      });
    return () => {
      cancelled = true;
      setAnswered(false);
    };
  }, [open, request]);

  const recheck = useCallback(() => setRequest((value) => value + 1), []);

  return {
    ffmpeg,
    capabilities,
    answered,
    loading: (ffmpeg === null || capabilities === null) && error === null,
    checking,
    error,
    setFfmpeg,
    recheck,
  };
};

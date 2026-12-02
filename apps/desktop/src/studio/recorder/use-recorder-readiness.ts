// The two gates in front of the recorder, read each time the dialog opens:
// is ffmpeg there, and can this session capture the screen at all.

import { useCallback, useEffect, useState } from "react";
import {
  type CaptureCapabilities,
  captureCapabilities,
  type FfmpegStatus,
  ffmpegStatus,
} from "@/studio/lib/native";

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export interface RecorderReadiness {
  ffmpeg: FfmpegStatus | null;
  capabilities: CaptureCapabilities | null;
  /** True until both answers are in for the first time. */
  loading: boolean;
  /** True while "Check again" runs. */
  checking: boolean;
  /** A native call failed (for example the Rust side is missing). */
  error: string | null;
  setFfmpeg: (status: FfmpegStatus) => void;
  recheck: () => void;
}

export const useRecorderReadiness = (open: boolean): RecorderReadiness => {
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus | null>(null);
  const [capabilities, setCapabilities] = useState<CaptureCapabilities | null>(
    null
  );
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
    };
  }, [open, request]);

  const recheck = useCallback(() => setRequest((value) => value + 1), []);

  return {
    ffmpeg,
    capabilities,
    loading: (ffmpeg === null || capabilities === null) && error === null,
    checking,
    error,
    setFfmpeg,
    recheck,
  };
};

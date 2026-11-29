// Displays and windows for the source picker, read from Rust while the
// record dialog is open. Windows are read on demand (the Window tab) because
// listing them is slower and the list goes stale quickly.

import { useCallback, useEffect, useState } from "react";
import {
  type CaptureDisplay,
  type CaptureWindow,
  listDisplays,
  listWindows,
} from "@/studio/lib/native";

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export interface CaptureSources {
  displays: CaptureDisplay[];
  displaysLoading: boolean;
  displaysError: string | null;
  windows: CaptureWindow[];
  windowsLoading: boolean;
  windowsError: string | null;
  refreshWindows: () => void;
}

export const useCaptureSources = (
  enabled: boolean,
  wantWindows: boolean
): CaptureSources => {
  const [displays, setDisplays] = useState<CaptureDisplay[]>([]);
  const [displaysLoading, setDisplaysLoading] = useState(false);
  const [displaysError, setDisplaysError] = useState<string | null>(null);
  const [windows, setWindows] = useState<CaptureWindow[]>([]);
  const [windowsLoading, setWindowsLoading] = useState(false);
  const [windowsError, setWindowsError] = useState<string | null>(null);
  const [windowsRequest, setWindowsRequest] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    setDisplaysLoading(true);
    setDisplaysError(null);
    listDisplays()
      .then((list) => {
        if (!cancelled) {
          setDisplays(list);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDisplaysError(
            `The displays could not be listed. ${messageOf(error)}`
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDisplaysLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  useEffect(() => {
    // `windowsRequest` changes when the user asks for a fresh list.
    if (!(enabled && wantWindows) || windowsRequest < 0) {
      return;
    }
    let cancelled = false;
    setWindowsLoading(true);
    setWindowsError(null);
    listWindows()
      .then((list) => {
        if (!cancelled) {
          setWindows(list);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setWindowsError(
            `The windows could not be listed. ${messageOf(error)}`
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setWindowsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, wantWindows, windowsRequest]);

  const refreshWindows = useCallback(() => {
    setWindowsRequest((request) => request + 1);
  }, []);

  return {
    displays,
    displaysLoading,
    displaysError,
    windows,
    windowsLoading,
    windowsError,
    refreshWindows,
  };
};

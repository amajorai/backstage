// The record dialog: its choices, and the camera and microphone streams it
// opens when it opens or a device choice changes. The streams are released on
// close, cancel, stop, discard and every error path.

import { deviceErrorMessage } from "@/studio/recorder/recording-math";
import type { WebviewTrackKind } from "@/studio/recorder/use-webview-tracks";
import type { RecorderContext } from "@/studio/stores/recorder-store/context";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

/** Device id that means "the system's default device". */
export const SYSTEM_DEFAULT_DEVICE = "";

const DEVICE_KINDS: readonly WebviewTrackKind[] = ["camera", "microphone"];

/** One device's fields of the state. */
interface DeviceSlot {
  id: string | null;
  stream: MediaStream | null;
  pending: boolean;
  error: string | null;
}

/** Where each device keeps its `DeviceSlot` fields in the state. */
const DEVICE_FIELDS = {
  camera: {
    id: "cameraDeviceId",
    stream: "cameraStream",
    pending: "cameraPending",
    error: "cameraError",
  },
  microphone: {
    id: "microphoneDeviceId",
    stream: "microphoneStream",
    pending: "microphonePending",
    error: "microphoneError",
  },
} as const satisfies Record<
  WebviewTrackKind,
  Record<keyof DeviceSlot, keyof RecorderState>
>;

/** Stops every track of a stream (camera light and microphone indicator go off). */
const stopStream = (stream: MediaStream | null): void => {
  for (const track of stream?.getTracks() ?? []) {
    track.stop();
  }
};

/**
 * Names every chosen device that is not open and why, or null when none is
 * missing. Without a chosen device there is nothing to miss.
 */
export const missingDeviceNotice = (state: RecorderState): string | null => {
  const sentences: string[] = [];
  for (const kind of DEVICE_KINDS) {
    const fields = DEVICE_FIELDS[kind];
    if (state[fields.id] !== null && !state[fields.stream]) {
      const reason =
        state[fields.error] ??
        `The ${kind} is not ready yet. Try again in a moment.`;
      sentences.push(`${reason} Choose "No ${kind}" to record without it.`);
    }
  }
  return sentences.length > 0
    ? `The recording did not start. ${sentences.join(" ")}`
    : null;
};

/**
 * The notice when a device that was open at `before` is gone now, or null.
 * One that never opened does not count: that was known at the start.
 */
export const lostDeviceNotice = (
  before: RecorderState,
  now: RecorderState
): string | null =>
  DEVICE_KINDS.some((kind) => {
    const { stream } = DEVICE_FIELDS[kind];
    return before[stream] && !now[stream];
  })
    ? missingDeviceNotice(now)
    : null;

/** What `takeDeviceNotice` reads. */
export type TakeDevices = Pick<
  RecorderState,
  | "phase"
  | "cameraDeviceId"
  | "microphoneDeviceId"
  | "cameraStream"
  | "microphoneStream"
  | "cameraError"
  | "microphoneError"
>;

/** Why the running take records without a chosen device, or null. */
export const takeDeviceNotice = (state: TakeDevices): string | null => {
  if (state.phase !== "recording" && state.phase !== "paused") {
    return null;
  }
  const reasons = DEVICE_KINDS.flatMap((kind) => {
    const fields = DEVICE_FIELDS[kind];
    const reason = state[fields.error];
    return state[fields.id] !== null && !state[fields.stream] && reason
      ? [reason]
      : [];
  });
  return reasons.length > 0
    ? `${reasons.join(" ")} The recording goes on without ${reasons.length > 1 ? "them" : "it"}.`
    : null;
};

const deviceConstraints = (
  kind: WebviewTrackKind,
  deviceId: string
): MediaStreamConstraints => {
  const device =
    deviceId === SYSTEM_DEFAULT_DEVICE ? {} : { deviceId: { exact: deviceId } };
  return kind === "camera"
    ? {
        audio: false,
        video: {
          ...device,
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        },
      }
    : {
        video: false,
        audio: { ...device, echoCancellation: true, noiseSuppression: true },
      };
};

export type SetupActions = Pick<
  RecorderState,
  | "openSetup"
  | "closeSetup"
  | "setTarget"
  | "setFps"
  | "setCountdownSeconds"
  | "setCameraDeviceId"
  | "setMicrophoneDeviceId"
  | "setSystemAudio"
  | "retryDevices"
>;

export interface RecorderSetup {
  actions: SetupActions;
  releaseDevices: () => void;
  /** A device that went away during the take is opened again. */
  reopenLostDevices: () => Promise<void>;
}

export const createRecorderSetup = ({
  set,
  get,
  deps,
  runtime: { deviceTokens },
  move,
}: RecorderContext): RecorderSetup => {
  const deviceOf = (kind: WebviewTrackKind): DeviceSlot => {
    const state = get();
    const fields = DEVICE_FIELDS[kind];
    return {
      id: state[fields.id],
      stream: state[fields.stream],
      pending: state[fields.pending],
      error: state[fields.error],
    };
  };

  const setDevice = (kind: WebviewTrackKind, patch: Partial<DeviceSlot>) => {
    const fields = DEVICE_FIELDS[kind];
    set(
      Object.fromEntries(
        Object.entries(patch).map(([key, value]) => [
          fields[key as keyof DeviceSlot],
          value,
        ])
      )
    );
  };

  const releaseDevice = (kind: WebviewTrackKind): void => {
    deviceTokens[kind] += 1;
    stopStream(deviceOf(kind).stream);
    setDevice(kind, { stream: null, pending: false });
  };

  const releaseDevices = (): void => {
    for (const kind of DEVICE_KINDS) {
      releaseDevice(kind);
    }
  };

  /** Devices may be open only while the dialog is up or a session runs. */
  const devicesWanted = (): boolean => get().phase === "setup";

  const acquireDevice = async (kind: WebviewTrackKind): Promise<void> => {
    releaseDevice(kind);
    const token = deviceTokens[kind];
    const deviceId = deviceOf(kind).id;
    setDevice(kind, { error: null });
    if (deviceId === null || !devicesWanted()) {
      return;
    }
    setDevice(kind, { pending: true });
    let stream: MediaStream;
    try {
      stream = await deps.getUserMedia(deviceConstraints(kind, deviceId));
    } catch (error) {
      if (token === deviceTokens[kind]) {
        setDevice(kind, {
          pending: false,
          error: deviceErrorMessage(kind, error),
        });
      }
      return;
    }
    // The choice changed or the dialog closed while the device opened.
    if (token !== deviceTokens[kind] || !devicesWanted()) {
      stopStream(stream);
      return;
    }
    for (const track of stream.getTracks()) {
      track.addEventListener("ended", () => {
        // Also during the countdown, which then stops, and during a take:
        // Restart opens the device again.
        if (deviceOf(kind).stream === stream) {
          releaseDevice(kind);
          setDevice(kind, { error: `The ${kind} was disconnected.` });
        }
      });
    }
    setDevice(kind, { stream, pending: false });
  };

  const acquireInBackground = (kind: WebviewTrackKind): void => {
    acquireDevice(kind).catch(() => undefined);
  };

  const chooseDevice = (kind: WebviewTrackKind, id: string | null): void => {
    if (id !== deviceOf(kind).id) {
      setDevice(kind, { id });
      acquireInBackground(kind);
    }
  };

  const reopenLostDevices = async (): Promise<void> => {
    const lost = DEVICE_KINDS.filter((kind) => {
      const device = deviceOf(kind);
      return device.id !== null && !device.stream;
    });
    await Promise.all(lost.map(acquireDevice));
  };

  const actions: SetupActions = {
    openSetup: () => {
      if (move("open")) {
        set({ error: null });
        for (const kind of DEVICE_KINDS) {
          acquireInBackground(kind);
        }
      }
    },
    closeSetup: () => {
      if (get().phase !== "countdown" && move("close")) {
        releaseDevices();
        set({ error: null, cameraError: null, microphoneError: null });
      }
    },
    setTarget: (target) => set({ target }),
    setFps: (fps) => set({ fps }),
    setCountdownSeconds: (countdownSeconds) => set({ countdownSeconds }),
    setCameraDeviceId: (id) => chooseDevice("camera", id),
    setMicrophoneDeviceId: (id) => chooseDevice("microphone", id),
    setSystemAudio: (systemAudio) => set({ systemAudio }),
    retryDevices: () => {
      for (const kind of DEVICE_KINDS) {
        const { id, stream, pending } = deviceOf(kind);
        if (id !== null && !stream && !pending) {
          acquireInBackground(kind);
        }
      }
    },
  };

  return { actions, releaseDevices, reopenLostDevices };
};

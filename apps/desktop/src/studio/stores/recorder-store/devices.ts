// The camera and microphone streams of the recorder store: opened when the
// record dialog opens or a device choice changes, released on close, cancel,
// stop, discard and every error path.

import { deviceErrorMessage } from "@/studio/recorder/recording-math";
import type { WebviewTrackKind } from "@/studio/recorder/use-webview-tracks";
import type { RecorderContext } from "@/studio/stores/recorder-store/context";
import {
  deviceConstraints,
  stopStream,
} from "@/studio/stores/recorder-store/helpers";

export interface DeviceControl {
  releaseDevice: (kind: WebviewTrackKind) => void;
  releaseDevices: () => void;
  acquireDevice: (kind: WebviewTrackKind) => Promise<void>;
  /** A device that went away during the take is opened again. */
  reopenLostDevices: () => Promise<void>;
}

export const createDeviceControl = ({
  set,
  get,
  deps,
  runtime,
}: RecorderContext): DeviceControl => {
  const { deviceTokens } = runtime;

  const streamKey = (kind: WebviewTrackKind) =>
    kind === "camera" ? "cameraStream" : "microphoneStream";

  const releaseDevice = (kind: WebviewTrackKind): void => {
    deviceTokens[kind] += 1;
    stopStream(get()[streamKey(kind)]);
    if (kind === "camera") {
      set({ cameraStream: null, cameraPending: false });
    } else {
      set({ microphoneStream: null, microphonePending: false });
    }
  };

  const releaseDevices = (): void => {
    releaseDevice("camera");
    releaseDevice("microphone");
  };

  /** Devices may be open only while the dialog is up or a session runs. */
  const devicesWanted = (): boolean => get().phase === "setup";

  const setDeviceState = (
    kind: WebviewTrackKind,
    patch: {
      stream?: MediaStream | null;
      pending?: boolean;
      error?: string | null;
    }
  ): void => {
    if (kind === "camera") {
      set({
        ...(patch.stream === undefined ? {} : { cameraStream: patch.stream }),
        ...(patch.pending === undefined
          ? {}
          : { cameraPending: patch.pending }),
        ...(patch.error === undefined ? {} : { cameraError: patch.error }),
      });
    } else {
      set({
        ...(patch.stream === undefined
          ? {}
          : { microphoneStream: patch.stream }),
        ...(patch.pending === undefined
          ? {}
          : { microphonePending: patch.pending }),
        ...(patch.error === undefined ? {} : { microphoneError: patch.error }),
      });
    }
  };

  const acquireDevice = async (kind: WebviewTrackKind): Promise<void> => {
    releaseDevice(kind);
    const token = deviceTokens[kind];
    const deviceId =
      kind === "camera" ? get().cameraDeviceId : get().microphoneDeviceId;
    setDeviceState(kind, { error: null });
    if (deviceId === null || !devicesWanted()) {
      return;
    }
    setDeviceState(kind, { pending: true });
    let stream: MediaStream;
    try {
      stream = await deps.getUserMedia(deviceConstraints(kind, deviceId));
    } catch (error) {
      if (token === deviceTokens[kind]) {
        setDeviceState(kind, {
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
        if (get()[streamKey(kind)] === stream && get().phase === "setup") {
          releaseDevice(kind);
          setDeviceState(kind, {
            error: `The ${kind} was disconnected.`,
          });
        }
      });
    }
    setDeviceState(kind, { stream, pending: false });
  };

  const reopenLostDevices = async (): Promise<void> => {
    const reopen: Promise<void>[] = [];
    if (get().cameraDeviceId !== null && !get().cameraStream) {
      reopen.push(acquireDevice("camera"));
    }
    if (get().microphoneDeviceId !== null && !get().microphoneStream) {
      reopen.push(acquireDevice("microphone"));
    }
    await Promise.all(reopen);
  };

  return { releaseDevice, releaseDevices, acquireDevice, reopenLostDevices };
};

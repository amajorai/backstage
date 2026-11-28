// Camera and microphone lists for the record dialog. Lists only: opening a
// device is the recorder store's job. Device names are empty until the user
// has allowed one device of a kind, so the list is read again whenever a
// stream opens (`refreshKey`) and when devices are plugged in or out.

import { useEffect, useState } from "react";

export interface DeviceOption {
  deviceId: string;
  label: string;
}

export interface MediaDeviceLists {
  cameras: DeviceOption[];
  microphones: DeviceOption[];
  /** False in a webview without `mediaDevices` (no camera or microphone at all). */
  supported: boolean;
}

const EMPTY: MediaDeviceLists = {
  cameras: [],
  microphones: [],
  supported: true,
};

/** Real devices only: drops the empty-id placeholders and the "default" alias. */
const toOptions = (
  devices: readonly MediaDeviceInfo[],
  kind: MediaDeviceKind,
  noun: string
): DeviceOption[] => {
  const options: DeviceOption[] = [];
  for (const device of devices) {
    const isAlias =
      device.deviceId === "" ||
      device.deviceId === "default" ||
      device.deviceId === "communications";
    if (device.kind !== kind || isAlias) {
      continue;
    }
    options.push({
      deviceId: device.deviceId,
      label: device.label || `${noun} ${options.length + 1}`,
    });
  }
  return options;
};

export const useMediaDevices = (
  enabled: boolean,
  refreshKey: unknown
): MediaDeviceLists => {
  const [lists, setLists] = useState<MediaDeviceLists>(EMPTY);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey re-reads the list on purpose (a stream opened, device names are now known).
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const mediaDevices =
      typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
    if (!mediaDevices?.enumerateDevices) {
      setLists({ cameras: [], microphones: [], supported: false });
      return;
    }
    let cancelled = false;
    const read = async (): Promise<void> => {
      try {
        const devices = await mediaDevices.enumerateDevices();
        if (!cancelled) {
          setLists({
            cameras: toOptions(devices, "videoinput", "Camera"),
            microphones: toOptions(devices, "audioinput", "Microphone"),
            supported: true,
          });
        }
      } catch {
        if (!cancelled) {
          setLists(EMPTY);
        }
      }
    };
    read().catch(() => undefined);
    const onChange = (): void => {
      read().catch(() => undefined);
    };
    mediaDevices.addEventListener("devicechange", onChange);
    return () => {
      cancelled = true;
      mediaDevices.removeEventListener("devicechange", onChange);
    };
  }, [enabled, refreshKey]);

  return lists;
};

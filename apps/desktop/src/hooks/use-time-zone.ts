import { useSyncExternalStore } from "react";
import { createTimeZoneWatcher, pickedTimeZone } from "@/lib/time-zone";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

const computer = createTimeZoneWatcher();

/** This computer's time zone; follows a change while the app is open. */
export const useComputerTimeZone = (): string =>
  useSyncExternalStore(computer.subscribe, computer.read, computer.read);

/** The zone to show times in: the one picked in Settings, or the computer's. */
export function useTimeZone(): string {
  const setting = useAppSettingsStore((s) => s.timeZone);
  const computerZone = useComputerTimeZone();
  return pickedTimeZone(setting) ?? computerZone;
}

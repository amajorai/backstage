/**
 * Who gets the watermark. The app is free with every feature; exports carry
 * the "Made with Backstage" badge unless an active license covers the
 * running version (lib/watermark.ts draws it).
 */
import { useLicenseStore } from "@/stores/use-license-store";
import { useVersionGateStore } from "@/stores/use-version-gate-store";

const needsWatermark = (licensed: boolean, uncovered: boolean): boolean =>
  !licensed || uncovered;

/** Read once, at the moment an export starts. */
export const isWatermarkRequired = (): boolean =>
  needsWatermark(
    useLicenseStore.getState().isValidated,
    useVersionGateStore.getState().uncovered
  );

/** For dialogs: re-renders when a license is activated or removed. */
export const useWatermarkRequired = (): boolean => {
  const licensed = useLicenseStore((s) => s.isValidated);
  const uncovered = useVersionGateStore((s) => s.uncovered);
  return needsWatermark(licensed, uncovered);
};

import type { LayerAdjustments } from "@/stores/use-editor-store";

/** True when the adjustments leave the image unchanged (all at defaults). */
export function hasNoAdjustments(adj: LayerAdjustments): boolean {
  return (
    adj.brightness === 0 &&
    adj.contrast === 0 &&
    adj.hue === 0 &&
    adj.saturation === 0 &&
    adj.blur === 0 &&
    (adj.sharpen ?? 0) === 0 &&
    !adj.invert &&
    !adj.sepia &&
    !adj.grayscale
  );
}

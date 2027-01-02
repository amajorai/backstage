// The frame of a video: its shape, the border around the picture and the
// camera in a corner. Pure.

import type { FrameSample } from "@/studio/lib/native-reference";
import type { Border } from "@/studio/references/measure/border";
import type { CameraPicture } from "@/studio/references/measure/camera";
import { momentsOverall } from "@/studio/references/measure/moments";
import { roundTo } from "@/studio/references/measure/numbers";
import type { LayoutFinding, Measured } from "@/studio/references/types";

const ASPECTS: readonly [LayoutFinding["aspect"], number][] = [
  ["16:9", 16 / 9],
  ["9:16", 9 / 16],
  ["1:1", 1],
  ["4:5", 4 / 5],
  ["4:3", 4 / 3],
];
const ASPECT_TOLERANCE = 0.03;

/** The named shape of a size, or "auto" when it is none of them. */
export const aspectOf = (
  width: number,
  height: number
): LayoutFinding["aspect"] => {
  const ratio = width / Math.max(1, height);
  const found = ASPECTS.find(
    ([, value]) => Math.abs(ratio / value - 1) <= ASPECT_TOLERANCE
  );
  return found ? found[0] : "auto";
};

/**
 * Null when there were too few stills to look at. Without a border the
 * padding is 0 and the background "none".
 */
export const measureLayout = (
  size: { width: number; height: number },
  border: Border | null,
  camera: CameraPicture | null,
  frames: readonly FrameSample[],
  stillCount: number
): Measured<LayoutFinding> | null => {
  if (stillCount < 3 || size.width <= 0 || size.height <= 0) {
    return null;
  }
  const sure = Math.min(0.85, 0.5 + stillCount * 0.035);
  const parts = [border?.confidence, camera?.confidence].filter(
    (part) => part !== undefined
  );
  return {
    value: {
      aspect: aspectOf(size.width, size.height),
      padding: roundTo(Math.min(0.4, border?.padding ?? 0), 3),
      radius: roundTo(Math.min(0.5, border?.radius ?? 0), 3),
      background: border?.background ?? { type: "none" },
      camera: camera
        ? { ...camera.value, size: roundTo(camera.value.size, 3) }
        : null,
    },
    confidence: roundTo(Math.min(sure, ...parts), 2),
    moments: momentsOverall(frames),
  };
};

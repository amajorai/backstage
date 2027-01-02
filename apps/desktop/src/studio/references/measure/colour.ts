// How a video looks overall: light, contrast, saturation, warmth and its
// most used colours, over the same stills as the layout, without a border.
// Pure.

import type { FrameSample } from "@/studio/lib/native-reference";
import { momentsOverall } from "@/studio/references/measure/moments";
import { deviation, mean, roundTo } from "@/studio/references/measure/numbers";
import {
  ColourTally,
  lumaOf,
  type PixelRect,
  type Pixels,
  toHex,
} from "@/studio/references/measure/pixels";
import type { ColourFinding, Measured } from "@/studio/references/types";

const STRIDE = 3;
const MOST_COLOURS = 5;
/** Colours in a palette are at least this far apart. */
const PALETTE_APART = 60;
/** A colour with a smaller share is a detail. */
const LEAST_SHARE = 0.02;

interface FrameColour {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
}

const measureFrame = (
  image: Pixels,
  rect: PixelRect,
  tally: ColourTally
): FrameColour => {
  const { data, width } = image;
  let count = 0;
  let light = 0;
  let squares = 0;
  let strongest = 0;
  let spread = 0;
  let warm = 0;
  for (let y = rect.top; y < rect.bottom; y += STRIDE) {
    for (let x = rect.left; x < rect.right; x += STRIDE) {
      const at = (y * width + x) * 4;
      const red = data[at];
      const green = data[at + 1];
      const blue = data[at + 2];
      const luma = lumaOf(red, green, blue) / 255;
      const most = Math.max(red, green, blue);
      light += luma;
      squares += luma * luma;
      strongest += most;
      spread += most - Math.min(red, green, blue);
      warm += red - blue;
      count += 1;
      tally.add(red, green, blue);
    }
  }
  const n = Math.max(1, count);
  const brightness = light / n;
  return {
    brightness,
    // Half black, half white is the most there is: a deviation of 0.5.
    contrast: Math.min(
      1,
      Math.sqrt(Math.max(0, squares / n - brightness ** 2)) * 2
    ),
    saturation: strongest === 0 ? 0 : spread / strongest,
    warmth: strongest === 0 ? 0 : warm / strongest,
  };
};

/** Null without stills. `rect` is the picture inside a border, if any. */
export const measureColour = (
  images: readonly Pixels[],
  frames: readonly FrameSample[],
  rect: PixelRect | null
): Measured<ColourFinding> | null => {
  if (images.length === 0) {
    return null;
  }
  const tally = new ColourTally();
  const measured = images.map((image) =>
    measureFrame(
      image,
      rect ?? { left: 0, top: 0, right: image.width, bottom: image.height },
      tally
    )
  );
  const average = (key: keyof FrameColour) =>
    roundTo(mean(measured.map((entry) => entry[key])), 3);
  // A look that changes from still to still is less of one look.
  const change =
    deviation(measured.map((entry) => entry.brightness)) +
    deviation(measured.map((entry) => entry.warmth));
  const enough = Math.min(1, images.length / 6);
  return {
    value: {
      brightness: average("brightness"),
      contrast: average("contrast"),
      saturation: average("saturation"),
      warmth: average("warmth"),
      palette: tally
        .top(MOST_COLOURS, LEAST_SHARE, PALETTE_APART)
        .map((entry) => toHex(entry.colour)),
    },
    confidence: roundTo(
      Math.max(0.3, (0.95 - Math.min(0.4, change)) * (0.5 + enough / 2)),
      2
    ),
    moments: momentsOverall(frames),
  };
};

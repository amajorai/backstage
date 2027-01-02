// The captions of a video put together: where they are, how their words come
// in, and how they look. Pure.

import type { FrameSample } from "@/studio/lib/native-reference";
import type { CaptionBand } from "@/studio/references/measure/caption-band";
import type { RevealFinding } from "@/studio/references/measure/caption-reveal";
import { momentsAt } from "@/studio/references/measure/moments";
import { roundTo, spreadOver } from "@/studio/references/measure/numbers";
import { toHex } from "@/studio/references/measure/pixels";
import type { TextBlock } from "@/studio/references/measure/text-lines";
import type { TextLook } from "@/studio/references/measure/text-look";
import type { TextBox } from "@/studio/references/text-finder";
import type { CaptionFinding, Measured } from "@/studio/references/types";

/** A block of words with the still it was seen in. */
export interface SeenBlock {
  frame: FrameSample;
  block: TextBlock;
}

/** A line to look at closely. */
export interface LineToScan {
  frame: FrameSample;
  line: TextBox;
  /** Whether no other line of its block is right there. */
  free: { above: boolean; below: boolean };
}

const MOST_WORDS_PER_LINE = 12;

/** Every line of at most `most` of the blocks. */
export const linesToScan = (
  seen: readonly SeenBlock[],
  most: number
): LineToScan[] =>
  spreadOver(seen, most).flatMap(({ frame, block }) =>
    block.lines.map((line, index) => ({
      frame,
      line,
      free: { above: index === 0, below: index === block.lines.length - 1 },
    }))
  );

const positionOf = (centerY: number): CaptionFinding["position"] => {
  if (centerY < 0.35) {
    return "top";
  }
  return centerY > 0.62 ? "bottom" : "middle";
};

export const measureCaptions = (found: {
  band: CaptionBand;
  reveal: RevealFinding;
  look: TextLook;
  /** When the captions were seen, for the moments. */
  times: readonly number[];
  frames: readonly FrameSample[];
  hasAudio: boolean;
}): Measured<CaptionFinding> => {
  const { band, reveal, look } = found;
  const sure =
    0.8 * band.confidence * (0.6 + 0.4 * look.confidence) +
    0.2 * reveal.confidence;
  return {
    value: {
      position: positionOf(band.centerY),
      centerY: roundTo(band.centerY, 3),
      size: roundTo(look.size, 4),
      wordsPerLine: Math.min(MOST_WORDS_PER_LINE, reveal.wordsPerLine),
      reveal: reveal.reveal,
      uppercase: look.uppercase,
      textColor: toHex(look.textColour),
      highlightColor: look.highlight ? toHex(look.highlight.colour) : null,
      highlightBox: look.highlight?.box ?? false,
      strokeColor: look.stroke ? toHex(look.stroke) : null,
      plateColor: look.plate ? toHex(look.plate.colour) : null,
      plateOpacity: look.plate?.opacity ?? 0,
      bold: look.bold,
      coverage: roundTo(band.coverage, 2),
    },
    // Without sound there is no speech for the words to follow.
    confidence: roundTo(Math.max(0.1, found.hasAudio ? sure : sure - 0.2), 2),
    moments: momentsAt(found.frames, found.times),
  };
};

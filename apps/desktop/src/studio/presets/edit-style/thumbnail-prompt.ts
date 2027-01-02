// The thumbnail part of a style as an instruction for an AI that makes
// pictures. It is all of the style the AI gets: numbers in words and colours,
// never the picture or the words of a reference. Pure.

import { countLabel } from "@/lib/count-label";
import type { ThumbnailRule } from "@/studio/presets/edit-style/types";
import { placeWords } from "@/studio/references/thumbnail-words";

/** From where on a value is low or high; the middle is left unsaid. */
const LOW = 0.35;
const HIGH = 0.6;
/** The warmth runs from -1 (blue) to 1 (red). */
const WARM = 0.1;
/** Letters at least this big against the shorter side. */
const HUGE = 0.2;
const LARGE = 0.1;
const MIDDLE = 0.5;
/** A subject at least this tall is close to the camera. */
const CLOSE = 0.7;

const levelOf = (
  value: number,
  low: string,
  high: string
): string | undefined => {
  if (value < LOW) {
    return low;
  }
  return value > HIGH ? high : undefined;
};

const warmthOf = (warmth: number): string | undefined => {
  if (warmth > WARM) {
    return "warm tones";
  }
  return warmth < -WARM ? "cool tones" : undefined;
};

const lightWords = ({ colour }: ThumbnailRule): string[] => {
  const words = [
    levelOf(colour.brightness, "a dark picture", "a bright picture"),
    levelOf(colour.contrast, "soft contrast", "strong contrast"),
    levelOf(colour.saturation, "muted colours", "vivid colours"),
    warmthOf(colour.warmth),
  ].filter((entry) => entry !== undefined);
  return [
    ...(words.length > 0 ? [`Use ${words.join(", ")}.`] : []),
    ...(colour.palette.length > 0
      ? [`Main colours: ${colour.palette.join(", ")}.`]
      : []),
  ];
};

const letterSize = (size: number): string => {
  if (size >= HUGE) {
    return "huge";
  }
  return size >= LARGE ? "large" : "medium sized";
};

const textWords = ({ text }: ThumbnailRule): string => {
  if (!text) {
    return "Put no text in the picture unless the request asks for it.";
  }
  const look = [
    letterSize(text.size),
    text.bold ? "bold" : undefined,
    text.uppercase ? "all capitals" : undefined,
    `coloured ${text.textColor}`,
    text.strokeColor ? `with a ${text.strokeColor} outline` : undefined,
    text.plateColor ? `on a ${text.plateColor} box` : undefined,
  ].filter((entry) => entry !== undefined);
  return `If there is text, keep it to about ${countLabel(Math.round(text.words), "word")} ${placeWords(text)}: ${look.join(", ")}.`;
};

const subjectWords = ({ subject }: ThumbnailRule): string[] => {
  if (!subject) {
    return [];
  }
  const place = placeWords({ x: subject.x, y: MIDDLE });
  const size =
    subject.height >= CLOSE ? "large and close to the camera" : "further away";
  return [`Put the main person or object ${place}, ${size}.`];
};

/** What is sent with the prompt of the user, word for word. */
export const thumbnailPrompt = (rule: ThumbnailRule): string =>
  [
    "Make it a video thumbnail in this style.",
    ...lightWords(rule),
    textWords(rule),
    ...subjectWords(rule),
  ].join(" ");

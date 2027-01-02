// A style in plain words: the name of each part and one line that sums it up.

import { formatPercent } from "@/studio/lib/format";
import { describeCaptionStyle } from "@/studio/presets/caption-style";
import {
  type EditStyle,
  type LayoutRule,
  type PaceRule,
  STYLE_PART_KEYS,
  type StylePartKey,
  type TitleRule,
  VIDEO_PART_KEYS,
  type ZoomRule,
} from "@/studio/presets/edit-style/types";
import { describeTitleStyle } from "@/studio/presets/title-style";
import { describeThumbnailRule } from "@/studio/references/thumbnail-words";

const SECOND_MS = 1000;

export const PART_TITLES: Record<StylePartKey, string> = {
  pace: "Pace",
  captions: "Captions",
  layout: "Layout",
  titles: "Titles",
  zooms: "Zooms",
  sound: "Sound",
  thumbnail: "Thumbnail",
};

export const seconds = (ms: number): string =>
  `${Math.round((ms / SECOND_MS) * 10) / 10} s`;

const describePace = (rule: PaceRule): string => {
  const cuts = Math.round(rule.cutsPerMinute);
  const parts =
    cuts > 0
      ? [`${cuts} cuts a minute`, `${rule.hookCuts} in the first 5 seconds`]
      : ["Cuts as they are"];
  parts.push(
    rule.maxSilenceMs === null
      ? "pauses as they are"
      : `pauses up to ${seconds(rule.maxSilenceMs)}`
  );
  return parts.join(", ");
};

const describeCamera = ({ keepCamera, camera }: LayoutRule): string => {
  if (keepCamera) {
    return "camera as it is";
  }
  return camera.show ? `${camera.shape} camera` : "no camera";
};

const describeLayout = (rule: LayoutRule): string => {
  const { aspect, background, padding } = rule.frame;
  return [
    aspect === "auto" ? "As recorded" : aspect,
    background.type === "none"
      ? "no border"
      : `${formatPercent(padding)} border`,
    describeCamera(rule),
  ].join(", ");
};

const describeTitles = ({ look, openingTitle }: TitleRule): string => {
  const words = describeTitleStyle(look);
  return openingTitle ? `${words}, title at the start` : words;
};

/** From this long on, a zoom is a slow push. */
const SLOW_MS = 1500;

const describeZooms = ({ scale, easeMs }: ZoomRule): string =>
  `${easeMs >= SLOW_MS ? "Slow" : "Quick"} zooms, ${formatPercent(scale - 1)} closer in ${seconds(easeMs)}`;

export const loudnessWords = (loudness: number): string =>
  `${Math.round(loudness * 10) / 10} LUFS`;

/** One line for a part; null when the style does not have it. */
export const describePart = (
  style: EditStyle,
  part: StylePartKey
): string | null => {
  switch (part) {
    case "pace":
      return style.pace && describePace(style.pace.value);
    case "captions":
      return style.captions && describeCaptionStyle(style.captions.value);
    case "layout":
      return style.layout && describeLayout(style.layout.value);
    case "zooms":
      return style.zooms ? describeZooms(style.zooms.value) : null;
    case "sound":
      return style.sound
        ? `Voice at ${loudnessWords(style.sound.value.loudness)}`
        : null;
    case "thumbnail":
      return style.thumbnail
        ? describeThumbnailRule(style.thumbnail.value)
        : null;
    default:
      return style.titles && describeTitles(style.titles.value);
  }
};

/** The parts for videos the style has, in the order they are shown. */
export const partsOf = (style: EditStyle): StylePartKey[] =>
  VIDEO_PART_KEYS.filter((part) => style[part]);

/** The parts for videos it has and uses. */
export const partsOn = (style: EditStyle): StylePartKey[] =>
  VIDEO_PART_KEYS.filter((part) => style[part]?.on);

/** All parts it has, also the one for thumbnails. */
export const allPartsOf = (style: EditStyle): StylePartKey[] =>
  STYLE_PART_KEYS.filter((part) => style[part]);

/** All parts it has and uses. */
export const allPartsOn = (style: EditStyle): StylePartKey[] =>
  STYLE_PART_KEYS.filter((part) => style[part]?.on);

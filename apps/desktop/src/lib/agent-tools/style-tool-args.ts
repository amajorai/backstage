// The parts of a style an agent asked for in `backstage_save_style`, put into
// the style: only the given fields change, and a part the style does not have
// yet starts from the defaults. Limits are kept by `sanitizeEditStyle`.

import { readHexColor } from "@/lib/presets/sanitize-fields";
import { BUILT_IN_TITLES } from "@/studio/presets/built-in-titles";
import { pickCaptionStyle } from "@/studio/presets/caption-style";
import {
  DEFAULT_OPENING_TITLE_MS,
  DEFAULT_PUNCH_IN,
  sanitizeEditStyle,
} from "@/studio/presets/edit-style/sanitize";
import {
  type EditStyle,
  type LayoutRule,
  type PaceRule,
  STYLE_PART_KEYS,
  type StylePart,
  type StylePartKey,
  type TitleRule,
} from "@/studio/presets/edit-style/types";
import {
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_CAPTION_SETTINGS,
  DEFAULT_CURSOR_SETTINGS,
  DEFAULT_FRAME_STYLE,
} from "@/studio/types";
import { captionPatchFromArgs } from "./caption-tool-args";
import { bool, num, obj, pick, str, strList, type ToolArgs } from "./types";

const EMPTY_STYLE: EditStyle = {
  pace: null,
  captions: null,
  layout: null,
  titles: null,
  collectionId: null,
};

const DEFAULT_PACE: PaceRule = {
  cutsPerMinute: 0,
  hookCuts: 0,
  maxSilenceMs: null,
  punchIn: DEFAULT_PUNCH_IN,
};

const DEFAULT_LAYOUT: LayoutRule = {
  frame: DEFAULT_FRAME_STYLE,
  camera: DEFAULT_CAMERA_SETTINGS,
  cursor: DEFAULT_CURSOR_SETTINGS,
  keepCamera: true,
  keepCursor: true,
};

const DEFAULT_TITLES: TitleRule = {
  look: BUILT_IN_TITLES[0].look,
  openingTitle: false,
  openingTitleMs: DEFAULT_OPENING_TITLE_MS,
  uppercase: false,
};

const paceFrom = (args: ToolArgs, now: PaceRule): PaceRule => {
  const maxSilenceMs = num(args, "maxSilenceMs");
  return {
    ...now,
    ...pick(args, ["cutsPerMinute", "hookCuts", "punchIn"]),
    ...(maxSilenceMs === undefined
      ? {}
      : { maxSilenceMs: maxSilenceMs === 0 ? null : maxSilenceMs }),
  };
};

const layoutFrom = (args: ToolArgs, now: LayoutRule): LayoutRule => {
  const color = readHexColor(str(args, "backgroundColor"), "");
  return {
    ...now,
    ...pick(args, ["keepCamera", "keepCursor"]),
    frame: {
      ...now.frame,
      ...pick(args, ["aspect", "padding", "radius", "shadow"]),
      ...(color ? { background: { type: "color", color } } : {}),
    },
  };
};

const titlesFrom = (args: ToolArgs, now: TitleRule): TitleRule => {
  const { look } = now;
  const color = readHexColor(str(args, "color"), "");
  const size = num(args, "size");
  return {
    ...now,
    ...pick(args, ["openingTitle", "openingTitleMs", "uppercase"]),
    look: {
      ...look,
      ...pick(args, ["x", "y"]),
      style: {
        ...look.style,
        ...(color ? { color } : {}),
        ...(size === undefined ? {} : { fontSize: size }),
      },
    },
  };
};

/** A changed part keeps no evidence: its numbers are not the videos' now. */
const changePart = <T>(
  args: ToolArgs | undefined,
  part: StylePart<T> | null,
  start: T,
  change: (args: ToolArgs, now: T) => T
): StylePart<T> | null => {
  if (!args) {
    return part;
  }
  const on = bool(args, "on") ?? true;
  const switched = Object.keys(args).every((key) => key === "on");
  return {
    on,
    value: change(args, part?.value ?? start),
    evidence: part && switched ? part.evidence : [],
  };
};

/** Null when no part is left: a style needs at least one. */
export const styleFromArgs = (
  args: ToolArgs,
  now: EditStyle = EMPTY_STYLE
): EditStyle | null =>
  sanitizeEditStyle({
    ...now,
    pace: changePart(obj(args, "pace"), now.pace, DEFAULT_PACE, paceFrom),
    captions: changePart(
      obj(args, "captions"),
      now.captions,
      pickCaptionStyle(DEFAULT_CAPTION_SETTINGS),
      (given, captions) => {
        const { enabled: _shown, ...patch } = captionPatchFromArgs(given);
        return { ...captions, ...patch };
      }
    ),
    layout: changePart(
      obj(args, "layout"),
      now.layout,
      DEFAULT_LAYOUT,
      layoutFrom
    ),
    titles: changePart(
      obj(args, "titles"),
      now.titles,
      DEFAULT_TITLES,
      titlesFrom
    ),
  });

/** The parts an agent named; undefined when it named none. */
export const partsFromArgs = (args: ToolArgs): StylePartKey[] | undefined => {
  const named = strList(args, "parts");
  return named && named.length > 0
    ? STYLE_PART_KEYS.filter((key) => named.includes(key))
    : undefined;
};

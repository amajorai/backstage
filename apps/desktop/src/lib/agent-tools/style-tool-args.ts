// The parts of a style an agent asked for in `backstage_save_style`, put into
// the style: only the given fields change, and a part the style does not have
// yet starts from the defaults. Limits are kept by `sanitizeEditStyle`.

import { readHexColor } from "@/lib/presets/sanitize-fields";
import { BUILT_IN_TITLES } from "@/studio/presets/built-in-titles";
import { pickCaptionStyle } from "@/studio/presets/caption-style";
import {
  DEFAULT_LOUDNESS,
  DEFAULT_OPENING_TITLE_MS,
  DEFAULT_PUNCH_IN,
  sanitizeEditStyle,
  THUMBNAIL_SUBJECT,
  THUMBNAIL_TEXT,
} from "@/studio/presets/edit-style/sanitize";
import {
  type EditStyle,
  type LayoutRule,
  type PaceRule,
  type SoundRule,
  STYLE_PART_KEYS,
  type StylePart,
  type StylePartKey,
  type ThumbnailRule,
  type TitleRule,
  VIDEO_PART_KEYS,
  type ZoomRule,
} from "@/studio/presets/edit-style/types";
import {
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_CAPTION_SETTINGS,
  DEFAULT_CURSOR_SETTINGS,
  DEFAULT_FRAME_STYLE,
} from "@/studio/types";
import { captionPatchFromArgs } from "./caption-tool-args";
import { bool, num, obj, pick, str, strList, type ToolArgs } from "./types";

export const EMPTY_STYLE: EditStyle = {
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

const DEFAULT_ZOOMS: ZoomRule = { scale: 1.5, easeMs: 450 };

const DEFAULT_SOUND: SoundRule = { loudness: DEFAULT_LOUDNESS };

const DEFAULT_THUMBNAIL: ThumbnailRule = {
  colour: {
    brightness: 0.5,
    contrast: 0.5,
    saturation: 0.5,
    warmth: 0,
    palette: [],
  },
  text: null,
  subject: null,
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

/** The words or the subject: `false` takes them out, any field puts them in. */
const thumbnailPiece = <T extends object>(
  has: boolean | undefined,
  now: T | null,
  start: T,
  change: ToolArgs | undefined
): T | null => {
  const wanted = has ?? Boolean(now || change);
  return wanted ? { ...(now ?? start), ...change } : null;
};

const COLOUR_KEYS = [
  "brightness",
  "contrast",
  "saturation",
  "warmth",
  "palette",
];

const thumbnailFrom = (args: ToolArgs, now: ThumbnailRule): ThumbnailRule => ({
  colour: { ...now.colour, ...pick(args, COLOUR_KEYS) },
  text: thumbnailPiece(
    bool(args, "hasText"),
    now.text,
    THUMBNAIL_TEXT,
    obj(args, "text")
  ),
  subject: thumbnailPiece(
    bool(args, "hasSubject"),
    now.subject,
    THUMBNAIL_SUBJECT,
    obj(args, "subject")
  ),
});

/**
 * A changed part keeps no evidence: its numbers are not the videos' now. It
 * counts as set by hand, so an update from the videos leaves it alone.
 */
const changePart = <T>(
  args: ToolArgs | undefined,
  part: StylePart<T> | null | undefined,
  start: T,
  change: (args: ToolArgs, now: T) => T
): StylePart<T> | null => {
  if (!args) {
    return part ?? null;
  }
  const on = bool(args, "on") ?? true;
  const switched = Object.keys(args).every((key) => key === "on");
  if (part && switched) {
    return { ...part, on };
  }
  return {
    on,
    value: change(args, part?.value ?? start),
    evidence: [],
    changed: true,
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
    zooms: changePart(
      obj(args, "zooms"),
      now.zooms,
      DEFAULT_ZOOMS,
      (given, zooms) => ({ ...zooms, ...pick(given, ["scale", "easeMs"]) })
    ),
    sound: changePart(
      obj(args, "sound"),
      now.sound,
      DEFAULT_SOUND,
      (given, sound) => ({ ...sound, ...pick(given, ["loudness"]) })
    ),
    thumbnail: changePart(
      obj(args, "thumbnail"),
      now.thumbnail,
      DEFAULT_THUMBNAIL,
      thumbnailFrom
    ),
  });

/** Only the parts for videos can be applied to one. */
const NAMED: Record<"parts" | "takeParts", readonly StylePartKey[]> = {
  parts: VIDEO_PART_KEYS,
  takeParts: STYLE_PART_KEYS,
};

/** The parts an agent named; undefined when it named none. */
export const partsFromArgs = (
  args: ToolArgs,
  field: "parts" | "takeParts" = "parts"
): StylePartKey[] | undefined => {
  const named = strList(args, field);
  return named && named.length > 0
    ? NAMED[field].filter((key) => named.includes(key))
    : undefined;
};

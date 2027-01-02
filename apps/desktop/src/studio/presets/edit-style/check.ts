// The numbers of a style against the same numbers in an edit, in plain
// words: the editor shows them after a style was applied, and an agent reads
// them to see what is still off. Pure.

import { formatPercent } from "@/studio/lib/format";
import type { CaptionStyle } from "@/studio/presets/caption-style";
import type { StyleContext } from "@/studio/presets/edit-style/apply";
import { cutTarget, paceOf } from "@/studio/presets/edit-style/pace";
import {
  hasLook,
  hasOpeningTitle,
  openingTitleText,
  titlesOf,
} from "@/studio/presets/edit-style/titles";
import type {
  EditStyle,
  LayoutRule,
  PaceRule,
  StyleCheck,
  TitleRule,
} from "@/studio/presets/edit-style/types";
import type { BackgroundStyle, VideoEdit } from "@/studio/types";

const MINUTE_MS = 60_000;
const SECOND_MS = 1000;
/** A cut count this share off still feels the same. */
const CUT_TOLERANCE = 0.1;
const PAUSE_TOLERANCE_MS = 100;
/** Sizes and borders are fractions of the frame. */
const SIZE_TOLERANCE = 0.005;

const POSITION_WORDS: Record<CaptionStyle["position"], string> = {
  bottom: "Bottom",
  middle: "Middle",
  top: "Top",
};

const BACKGROUND_WORDS: Record<BackgroundStyle["type"], string> = {
  none: "None",
  color: "One colour",
  gradient: "Gradient",
  image: "Picture",
};

const rounded = (value: number): string => String(Math.round(value * 10) / 10);

const seconds = (ms: number): string => `${rounded(ms / SECOND_MS)} s`;

const near = (a: number, b: number): boolean =>
  Math.abs(a - b) <= SIZE_TOLERANCE;

const checkPace = (
  edit: VideoEdit,
  rule: PaceRule,
  context: StyleContext
): StyleCheck[] => {
  const pace = paceOf(edit, context);
  const checks: StyleCheck[] = [];
  if (rule.cutsPerMinute > 0 && pace.durationMs > 0) {
    const target = cutTarget(rule, pace.durationMs);
    checks.push(
      {
        part: "pace",
        key: "cutsPerMinute",
        label: "Cuts a minute",
        target: rounded(rule.cutsPerMinute),
        actual: rounded((pace.cuts.length * MINUTE_MS) / pace.durationMs),
        matches:
          Math.abs(pace.cuts.length - target.total) <=
          Math.max(1, target.total * CUT_TOLERANCE),
      },
      {
        part: "pace",
        key: "hookCuts",
        label: "Cuts in the first 5 seconds",
        target: String(target.hook),
        actual: String(pace.hookCuts),
        matches: Math.abs(pace.hookCuts - target.hook) <= 1,
      }
    );
  }
  if (rule.maxSilenceMs !== null) {
    checks.push({
      part: "pace",
      key: "maxSilenceMs",
      label: "Longest pause",
      target: `${seconds(rule.maxSilenceMs)} or less`,
      actual: seconds(pace.longestSilenceMs),
      matches: pace.longestSilenceMs <= rule.maxSilenceMs + PAUSE_TOLERANCE_MS,
    });
  }
  return checks;
};

const wordsAtOnce = (
  style: Pick<CaptionStyle, "reveal" | "maxWordsPerLine">
): string => String(style.reveal === "word" ? 1 : style.maxWordsPerLine);

const captionState = (edit: VideoEdit, context: StyleContext): string => {
  if (context.words.length === 0) {
    return "No transcript yet";
  }
  return edit.captions.enabled ? "On" : "Off";
};

const checkCaptions = (
  { captions, ...edit }: VideoEdit,
  style: CaptionStyle,
  context: StyleContext
): StyleCheck[] => {
  const state = captionState({ ...edit, captions }, context);
  return [
    {
      part: "captions",
      key: "captionsOn",
      label: "Captions",
      target: "On",
      actual: state,
      matches: state === "On",
    },
    {
      part: "captions",
      key: "captionWords",
      label: "Words at a time",
      target: wordsAtOnce(style),
      actual: wordsAtOnce(captions),
      matches: wordsAtOnce(style) === wordsAtOnce(captions),
    },
    {
      part: "captions",
      key: "captionPosition",
      label: "Caption place",
      target: POSITION_WORDS[style.position],
      actual: POSITION_WORDS[captions.position],
      matches: style.position === captions.position,
    },
    {
      part: "captions",
      key: "captionSize",
      label: "Caption size",
      target: formatPercent(style.size),
      actual: formatPercent(captions.size),
      matches: near(style.size, captions.size),
    },
  ];
};

const shapeWords = (aspect: string): string =>
  aspect === "auto" ? "As recorded" : aspect;

const checkLayout = (
  { frame }: VideoEdit,
  { frame: wanted }: LayoutRule
): StyleCheck[] => [
  {
    part: "layout",
    key: "shape",
    label: "Shape",
    target: shapeWords(wanted.aspect),
    actual: shapeWords(frame.aspect),
    matches: wanted.aspect === frame.aspect,
  },
  {
    part: "layout",
    key: "border",
    label: "Border",
    target: formatPercent(wanted.padding),
    actual: formatPercent(frame.padding),
    matches: near(wanted.padding, frame.padding),
  },
  {
    part: "layout",
    key: "background",
    label: "Background",
    target: BACKGROUND_WORDS[wanted.background.type],
    actual: BACKGROUND_WORDS[frame.background.type],
    matches: wanted.background.type === frame.background.type,
  },
];

const openingState = (
  edit: VideoEdit,
  rule: TitleRule,
  context: StyleContext
): string => {
  if (hasOpeningTitle(edit)) {
    return "Yes";
  }
  return openingTitleText(rule, context) === null
    ? "Name the project first"
    : "No";
};

const checkTitles = (
  edit: VideoEdit,
  rule: TitleRule,
  context: StyleContext
): StyleCheck[] => {
  const checks: StyleCheck[] = [];
  const titles = titlesOf(edit);
  if (titles.length > 0) {
    const styled = titles.filter((title) => hasLook(title, rule)).length;
    checks.push({
      part: "titles",
      key: "titleLook",
      label: "Titles in this style",
      target: String(titles.length),
      actual: String(styled),
      matches: styled === titles.length,
    });
  }
  if (rule.openingTitle) {
    const actual = openingState(edit, rule, context);
    checks.push({
      part: "titles",
      key: "openingTitle",
      label: "Title at the start",
      target: "Yes",
      actual,
      matches: actual === "Yes",
    });
  }
  return checks;
};

/** Every number of the parts that are on. */
export const checkEdit = (
  edit: VideoEdit,
  style: EditStyle,
  context: StyleContext
): StyleCheck[] => [
  ...(style.pace?.on ? checkPace(edit, style.pace.value, context) : []),
  ...(style.captions?.on
    ? checkCaptions(edit, style.captions.value, context)
    : []),
  ...(style.layout?.on ? checkLayout(edit, style.layout.value) : []),
  ...(style.titles?.on ? checkTitles(edit, style.titles.value, context) : []),
];

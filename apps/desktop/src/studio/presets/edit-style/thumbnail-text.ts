// The words of a picture in the look of a style: how the largest words are
// drawn, and how big and where all of them are, moved and scaled as one
// block. What they say, and how many there are, stays. Pure.

import { layerBounds } from "@/lib/agent-tools/layer-info";
import type { Layer, TextLayer } from "@/stores/use-editor-store";
import { hexDistance } from "@/studio/presets/edit-style/summary";
import type { ThumbnailRule } from "@/studio/presets/edit-style/types";

/** What of a layer changes, by its id. */
export type LayerChanges = Record<string, Partial<Layer>>;

/** One change in words; a `#rrggbb` value is a colour. */
export interface ThumbnailChange {
  label: string;
  before: string;
  after: string;
}

export interface CanvasSize {
  width: number;
  height: number;
}

type TextRule = NonNullable<ThumbnailRule["text"]>;

/** Words this big against the largest ones are the headline. */
const HEADLINE = 0.5;
/** The block stays this far inside the picture, as a part of its side. */
const MARGIN = 0.02;
/** An outline where there was none, as a part of the letter size. */
const OUTLINE = 0.08;
/** A smaller step in size or place is not seen. */
const SIZE_STEP = 0.05;
const PLACE_STEP = 0.01;
const HEX = /^#[0-9a-f]{6}$/i;
/** Colours closer than this are the same one. */
const SAME_COLOUR = 8;
const MIXED = "different ones";

const round = (value: number): number => Math.round(value * 100) / 100;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(min, max), Math.max(min, value));

const sizeOf = (layer: TextLayer): number =>
  layer.fontSize * Math.abs(layer.scaleY);

const isBold = ({ fontStyle }: TextLayer): boolean =>
  fontStyle.includes("bold");

const withBold = (
  { fontStyle }: TextLayer,
  bold: boolean
): TextLayer["fontStyle"] => {
  if (fontStyle.includes("italic")) {
    return bold ? "bold italic" : "italic";
  }
  return bold ? "bold" : "normal";
};

const hasOutline = ({ stroke, strokeWidth }: TextLayer): boolean =>
  strokeWidth > 0 && stroke.trim() !== "";

const plateOf = ({ backgroundColor }: TextLayer): string =>
  backgroundColor?.trim() ?? "";

/** True when two colours look the same; a name or gradient never does. */
export const sameColour = (a: string, b: string): boolean =>
  a === b || (HEX.test(a) && HEX.test(b) && hexDistance(a, b) < SAME_COLOUR);

/** The change of one look, or none when every layer has it already. */
const changeOf = (
  label: string,
  before: readonly string[],
  after: string
): ThumbnailChange[] => {
  if (before.every((value) => sameColour(value, after))) {
    return [];
  }
  const [first = "", ...rest] = before;
  return [
    {
      label,
      before: rest.every((value) => value === first) ? first : MIXED,
      after,
    },
  ];
};

const casingOf = (
  { textTransform = "none" }: TextLayer,
  uppercase: boolean
): NonNullable<TextLayer["textTransform"]> => {
  if (uppercase) {
    return "uppercase";
  }
  return textTransform === "uppercase" ? "none" : textTransform;
};

const casingWords = (value: TextLayer["textTransform"]): string =>
  value === "uppercase" ? "all capitals" : "as typed";

/** How the headline is drawn. `ratio` is how much larger it gets. */
const drawnLook = (
  layer: TextLayer,
  rule: TextRule,
  ratio: number
): Partial<TextLayer> => {
  const outline = hasOutline(layer)
    ? layer.strokeWidth * ratio
    : layer.fontSize * ratio * OUTLINE;
  return {
    fill: rule.textColor,
    ...(rule.strokeColor
      ? { stroke: rule.strokeColor, strokeWidth: round(outline) }
      : { strokeWidth: 0 }),
    backgroundColor: rule.plateColor ?? "",
    fontStyle: withBold(layer, rule.bold),
    textTransform: casingOf(layer, rule.uppercase),
  };
};

const lookChanges = (
  headline: readonly TextLayer[],
  rule: TextRule
): ThumbnailChange[] => [
  ...changeOf(
    "Colour of the words",
    headline.map(({ fill }) => fill),
    rule.textColor
  ),
  ...changeOf(
    "Outline",
    headline.map((layer) => (hasOutline(layer) ? layer.stroke : "none")),
    rule.strokeColor ?? "none"
  ),
  ...changeOf(
    "Box behind the words",
    headline.map((layer) => plateOf(layer) || "none"),
    rule.plateColor ?? "none"
  ),
  ...changeOf(
    "Letters",
    headline.map((layer) => (isBold(layer) ? "bold" : "normal")),
    rule.bold ? "bold" : "normal"
  ),
  ...changeOf(
    "Capitals",
    headline.map(({ textTransform }) => casingWords(textTransform)),
    casingWords(rule.uppercase ? "uppercase" : "none")
  ),
];

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const blockOf = (texts: readonly TextLayer[], all: readonly Layer[]): Box => {
  const boxes = texts.map((layer) => layerBounds(layer, all));
  const left = Math.min(...boxes.map(({ x }) => x));
  const top = Math.min(...boxes.map(({ y }) => y));
  return {
    left,
    top,
    width: Math.max(...boxes.map(({ x, width }) => x + width)) - left,
    height: Math.max(...boxes.map(({ y, height }) => y + height)) - top,
  };
};

/** How much larger the block gets, as far as the picture has room. */
const ratioFor = (
  largest: number,
  block: Box,
  rule: TextRule,
  canvas: CanvasSize
): number => {
  const wanted = (rule.size * Math.min(canvas.width, canvas.height)) / largest;
  const room = Math.min(
    (canvas.width * (1 - MARGIN * 2)) / Math.max(1, block.width),
    (canvas.height * (1 - MARGIN * 2)) / Math.max(1, block.height)
  );
  // Words that do not fit already may stay as they are, never grow.
  const ratio = wanted > 1 ? Math.max(1, Math.min(wanted, room)) : wanted;
  return Math.abs(ratio - 1) < SIZE_STEP ? 1 : ratio;
};

/** Where one side of the block starts when its centre is at `centre`. */
const startOf = (centre: number, size: number, side: number): number =>
  clamp(centre * side - size / 2, side * MARGIN, side * (1 - MARGIN) - size);

/** "30% across, 25% down": the centre of the block. */
const placeLabel = (
  left: number,
  top: number,
  block: Box,
  ratio: number,
  canvas: CanvasSize
): string => {
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const across = (left + (block.width * ratio) / 2) / canvas.width;
  const down = (top + (block.height * ratio) / 2) / canvas.height;
  return `${percent(across)} across, ${percent(down)} down`;
};

/** `texts` are the layers that may change, at least one of them. */
export const applyTextRule = (
  texts: readonly TextLayer[],
  all: readonly Layer[],
  rule: TextRule,
  canvas: CanvasSize
): { changes: LayerChanges; lines: ThumbnailChange[] } => {
  const largest = Math.max(1, ...texts.map(sizeOf));
  const headline = texts.filter((layer) => sizeOf(layer) >= largest * HEADLINE);
  const block = blockOf(texts, all);
  const ratio = ratioFor(largest, block, rule, canvas);
  const wantedLeft = startOf(rule.x, block.width * ratio, canvas.width);
  const wantedTop = startOf(rule.y, block.height * ratio, canvas.height);
  const stays =
    ratio === 1 &&
    Math.abs(wantedLeft - block.left) < canvas.width * PLACE_STEP &&
    Math.abs(wantedTop - block.top) < canvas.height * PLACE_STEP;
  const left = stays ? block.left : wantedLeft;
  const top = stays ? block.top : wantedTop;

  const looks = lookChanges(headline, rule);
  const changes: LayerChanges = {};
  for (const layer of texts) {
    const look =
      looks.length > 0 && headline.includes(layer)
        ? drawnLook(layer, rule, ratio)
        : {};
    const place = stays
      ? {}
      : {
          x: round(left + (layer.x - block.left) * ratio),
          y: round(top + (layer.y - block.top) * ratio),
          width: round(layer.width * ratio),
          fontSize: round(layer.fontSize * ratio),
          strokeWidth: round(layer.strokeWidth * ratio),
        };
    const change = { ...place, ...look };
    if (Object.keys(change).length > 0) {
      changes[layer.id] = change;
    }
  }
  return {
    changes,
    lines: [
      ...looks,
      ...(ratio === 1
        ? []
        : [
            {
              label: "Size of the largest words",
              before: `${Math.round(largest)} px`,
              after: `${Math.round(largest * ratio)} px`,
            },
          ]),
      ...(stays
        ? []
        : changeOf(
            "Centre of the words",
            [placeLabel(block.left, block.top, block, 1, canvas)],
            placeLabel(left, top, block, ratio, canvas)
          )),
    ],
  };
};

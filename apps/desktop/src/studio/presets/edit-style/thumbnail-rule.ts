// The thumbnail part of a style on a picture in the image editor: the light
// of its large photos, the colour of a plain background and the look, size
// and place of its words. Words and pictures of the user stay what they are,
// and nothing of a reference gets in: a style holds only numbers and
// colours. Pure.

import { countLabel } from "@/lib/count-label";
import { getExportLayers, isPageBackgroundLayer } from "@/lib/export-layers";
import { withGroupLocks } from "@/lib/group-locks";
import {
  DEFAULT_ADJUSTMENTS,
  type ImageLayer,
  type Layer,
  type LayerAdjustments,
  type TextLayer,
} from "@/stores/use-editor-store";
import { hexDistance } from "@/studio/presets/edit-style/summary";
import {
  applyTextRule,
  type CanvasSize,
  type LayerChanges,
  sameColour,
  type ThumbnailChange,
} from "@/studio/presets/edit-style/thumbnail-text";
import type { ThumbnailRule } from "@/studio/presets/edit-style/types";
import { placeWords } from "@/studio/references/thumbnail-words";
import type { ColourFinding } from "@/studio/references/types";

export interface ThumbnailPicture extends CanvasSize {
  layers: readonly Layer[];
  /** How it looks now, measured on the drawn picture. */
  look: ColourFinding;
}

export interface ThumbnailPlan {
  changes: LayerChanges;
  /** What changes, in words; empty when the picture fits the style. */
  lines: ThumbnailChange[];
  /** What the style says that only the user can do. */
  notes: string[];
}

/** A photo at least this much of the picture carries its light. */
const LARGE = 0.25;
/** The most one apply changes an adjustment: a photo stays a photo. */
const MOST = { brightness: 40, contrast: 40, saturation: 60 } as const;
/** Smaller steps of an adjustment are not seen. */
const LEAST = 3;
const LIMIT = 100;
const MIDDLE = 0.5;
/** Almost no contrast or colour: there is nothing to make stronger. */
const FLAT = 0.03;
/** The background is at least this far from the colour of the words. */
const READABLE = 120;
/** So many more words than the style has are worth a note. */
const MANY_WORDS = 1.5;
const SPACE = /\s+/;

const isText = (layer: Layer): layer is TextLayer =>
  layer.type === "text" && layer.text.trim() !== "";

const isImage = (layer: Layer): layer is ImageLayer => layer.type === "image";

const clamp = (value: number, most: number): number =>
  Math.min(most, Math.max(-most, value));

/** From one value to a wanted one, in whole steps that are seen. */
const step = (now: number, wanted: number, most: number): number => {
  const change = Math.round(clamp(wanted - now, most));
  return Math.abs(change) < LEAST ? now : clamp(now + change, LIMIT);
};

/**
 * The adjustments that bring the light of the picture to the style. They
 * undo the arithmetic of `lib/image-adjustments.ts`: brightness is added,
 * then the contrast spreads around the middle, then the saturation doubles
 * for every 100.
 */
const adjusted = (
  now: LayerAdjustments,
  look: ColourFinding,
  wanted: ColourFinding
): LayerAdjustments => {
  const spread = (now.contrast + LIMIT) / LIMIT;
  const contrast =
    look.contrast < FLAT
      ? now.contrast
      : step(
          now.contrast,
          (spread * Math.sqrt(wanted.contrast / look.contrast) - 1) * LIMIT,
          MOST.contrast
        );
  const before = Math.max(FLAT, spread ** 2);
  const after = Math.max(FLAT, ((contrast + LIMIT) / LIMIT) ** 2);
  const brightness = step(
    now.brightness,
    now.brightness +
      ((wanted.brightness - MIDDLE) / after -
        (look.brightness - MIDDLE) / before) *
        LIMIT,
    MOST.brightness
  );
  const noColour =
    now.grayscale || look.saturation < FLAT || wanted.saturation < FLAT;
  const saturation = noColour
    ? now.saturation
    : step(
        now.saturation,
        now.saturation + Math.log2(wanted.saturation / look.saturation) * LIMIT,
        MOST.saturation
      );
  return { ...now, brightness, contrast, saturation };
};

const signed = (value: number): string =>
  value > 0 ? `+${value}` : `${value}`;

const LIGHT = [
  ["brightness", "Brightness"],
  ["contrast", "Contrast"],
  ["saturation", "Colour strength"],
] as const;

const coverOf = (layer: ImageLayer, { width, height }: CanvasSize): number =>
  Math.abs(layer.width * layer.scaleX * layer.height * layer.scaleY) /
  Math.max(1, width * height);

const applyLight = (
  photos: readonly ImageLayer[],
  look: ColourFinding,
  wanted: ColourFinding
): Pick<ThumbnailPlan, "changes" | "lines"> => {
  const changes: LayerChanges = {};
  const lines: ThumbnailChange[] = [];
  for (const photo of photos) {
    const now = photo.adjustments ?? DEFAULT_ADJUSTMENTS;
    const next = adjusted(now, look, wanted);
    const changed = LIGHT.filter(([key]) => next[key] !== now[key]);
    if (changed.length > 0) {
      changes[photo.id] = { adjustments: next };
    }
    for (const [key, name] of changed) {
      const label = photos.length > 1 ? `${name} of "${photo.name}"` : name;
      const before = signed(now[key]);
      const after = signed(next[key]);
      const said = lines.some(
        (line) =>
          line.label === label && line.before === before && line.after === after
      );
      if (!said) {
        lines.push({ label, before, after });
      }
    }
  }
  return { changes, lines };
};

/** The most used colour of the style the words can be read on. */
const backgroundFor = ({ colour, text }: ThumbnailRule): string | undefined =>
  colour.palette.find(
    (entry) =>
      !text ||
      text.plateColor !== null ||
      hexDistance(entry, text.textColor) >= READABLE
  );

/** The plain page colour; it is locked for the mouse, not for a style. */
const applyBackground = (
  layers: readonly Layer[],
  rule: ThumbnailRule
): Pick<ThumbnailPlan, "changes" | "lines"> => {
  const page = layers.find(isPageBackgroundLayer);
  const colour = backgroundFor(rule);
  if (page?.type !== "shape" || !colour || sameColour(page.fill, colour)) {
    return { changes: {}, lines: [] };
  }
  return {
    changes: { [page.id]: { fill: colour } },
    lines: [{ label: "Background", before: page.fill, after: colour }],
  };
};

const isManyMore = (words: number, usual: number): boolean =>
  words > Math.max(usual + 1, usual * MANY_WORDS);

const notesFor = (
  texts: readonly TextLayer[],
  { text, subject }: ThumbnailRule
): string[] => {
  const words = texts.reduce(
    (sum, layer) => sum + layer.text.trim().split(SPACE).length,
    0
  );
  const notes: string[] = [];
  if (text && words === 0) {
    notes.push(
      `Add ${countLabel(Math.round(text.words), "word")}: thumbnails in this style have them ${placeWords(text)}.`
    );
  } else if (text && isManyMore(words, text.words)) {
    notes.push(
      `Thumbnails in this style have about ${countLabel(Math.round(text.words), "word")}. This one has ${words}.`
    );
  } else if (!text && words > 0) {
    notes.push("Thumbnails in this style have no words. Yours stay.");
  }
  if (subject) {
    notes.push(
      `Put the person or thing in front ${placeWords({ x: subject.x, y: MIDDLE })}. Pictures are not moved for you.`
    );
  }
  return notes;
};

/**
 * What the style changes on the picture. Hidden and locked layers stay as
 * they are, but for the plain page colour.
 */
export const planThumbnail = (
  picture: ThumbnailPicture,
  rule: ThumbnailRule
): ThumbnailPlan => {
  const { layers, look } = picture;
  const shown = getExportLayers(withGroupLocks(layers));
  const free = shown.filter(({ locked }) => !locked);
  const texts = free.filter(isText);
  const allPhotos = shown
    .filter(isImage)
    .filter((photo) => coverOf(photo, picture) >= LARGE);
  const photos = allPhotos.filter(({ locked }) => !locked);
  const light =
    allPhotos.length > 0
      ? applyLight(photos, look, rule.colour)
      : applyBackground(shown, rule);
  const words =
    rule.text && texts.length > 0
      ? applyTextRule(texts, layers, rule.text, picture)
      : { changes: {}, lines: [] };
  return {
    changes: { ...light.changes, ...words.changes },
    lines: [...light.lines, ...words.lines],
    notes: notesFor(shown.filter(isText), rule),
  };
};

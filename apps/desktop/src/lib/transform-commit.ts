/**
 * The one place that turns a finished canvas transform (resize or rotate
 * with the selection handles) into an undo step.
 *
 * Konva fires transformstart as soon as a handle is pressed, before anything
 * moves, and transformend on release even when nothing moved. So the canvas
 * keeps the pages from the press and, once the transform has been written to
 * the store, adds a "Transform" step only when a transformed layer really
 * changed. A press and release on a handle of a freshly opened project then
 * adds nothing and the project stays saved.
 */

/** What a resize or rotate can change on a layer. */
const GEOMETRY_KEYS = [
  "x",
  "y",
  "rotation",
  "scaleX",
  "scaleY",
  "width",
  "height",
  "fontSize",
] as const;

/** A missing value means the layer is not rotated or scaled. */
const DEFAULTS: Partial<Record<(typeof GEOMETRY_KEYS)[number], number>> = {
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
};

/** Canvas positions are floats; a difference below this is no change. */
const EPSILON = 1e-6;

interface LayerLike {
  id: string;
}

interface PageLike {
  layers: readonly LayerLike[];
}

const findLayer = (
  pages: readonly PageLike[],
  id: string
): LayerLike | undefined => {
  for (const page of pages) {
    const layer = page.layers.find((l) => l.id === id);
    if (layer) {
      return layer;
    }
  }
  return undefined;
};

const geometryOf = (layer: LayerLike, key: (typeof GEOMETRY_KEYS)[number]) => {
  const value = (layer as unknown as Record<string, unknown>)[key];
  return typeof value === "number" ? value : DEFAULTS[key];
};

/** True when one of `ids` has a different size, place or angle in `after`. */
export const transformChanged = (
  before: readonly PageLike[],
  after: readonly PageLike[],
  ids: readonly string[]
): boolean =>
  ids.some((id) => {
    const was = findLayer(before, id);
    const now = findLayer(after, id);
    if (was === now) {
      return false;
    }
    if (!(was && now)) {
      return true;
    }
    return GEOMETRY_KEYS.some((key) => {
      const a = geometryOf(was, key);
      const b = geometryOf(now, key);
      if (a === undefined || b === undefined) {
        return a !== b;
      }
      return Math.abs(a - b) > EPSILON;
    });
  });

/** The part of an editor store a finished transform writes to. */
export interface TransformCommitStore<P> {
  pages: P[];
  pushHistoryFrom: (pages: P[], label?: string) => void;
}

/**
 * Adds one "Transform" undo step that goes back to `before` (the pages when
 * the handle was pressed) if a transformed layer changed. Returns whether a
 * step was added.
 */
export const commitTransform = <P extends PageLike>(
  store: TransformCommitStore<P>,
  before: P[],
  ids: readonly string[]
): boolean => {
  if (!transformChanged(before, store.pages, ids)) {
    return false;
  }
  store.pushHistoryFrom(before, "Transform");
  return true;
};

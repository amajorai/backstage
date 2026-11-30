// Where each pane and each divider of a split sits. Every edge is a straight
// line function of the container size (`fraction × container + pixels`), so
// panes are placed with plain CSS calc() and never need to be measured.

import type {
  SplitBranch,
  SplitDirection,
  SplitNode,
  SplitOrientation,
} from "@/lib/split-tree";

/** The smallest share a pane may be dragged down to. */
export const MIN_PANE_FRACTION = 0.14;

/** One edge or length: `frac × container size + px`. */
export interface AxisValue {
  frac: number;
  px: number;
}

/** Left and width follow the container's width, top and height its height. */
export interface PaneRect {
  left: AxisValue;
  top: AxisValue;
  width: AxisValue;
  height: AxisValue;
}

/** A draggable border between two neighbours of one branch. */
export interface DividerSpec {
  /** Child indexes from the root to the branch. */
  path: number[];
  /** Index of the child before the divider. */
  boundary: number;
  orientation: SplitOrientation;
  sizes: number[];
  /** The branch's length along its main axis, to turn pixels into shares. */
  mainAxis: AxisValue;
  /** The line itself: zero thickness, at the border of the two panes. */
  rect: PaneRect;
}

export interface SplitLayout {
  panes: Map<string, PaneRect>;
  dividers: DividerSpec[];
}

export const FULL_PANE_RECT: PaneRect = {
  left: { frac: 0, px: 0 },
  top: { frac: 0, px: 0 },
  width: { frac: 1, px: 0 },
  height: { frac: 1, px: 0 },
};

const walk = (
  node: SplitNode,
  rect: PaneRect,
  path: number[],
  out: SplitLayout
): void => {
  if (node.type === "leaf") {
    out.panes.set(node.tabId, rect);
    return;
  }
  const columns = node.orientation === "columns";
  const length = columns ? rect.width : rect.height;
  let cursor: AxisValue = columns ? { ...rect.left } : { ...rect.top };
  node.children.forEach((child, index) => {
    const share = node.sizes[index] ?? 1 / node.children.length;
    const size: AxisValue = {
      frac: length.frac * share,
      px: length.px * share,
    };
    walk(
      child,
      columns
        ? {
            left: { ...cursor },
            top: rect.top,
            width: size,
            height: rect.height,
          }
        : {
            left: rect.left,
            top: { ...cursor },
            width: rect.width,
            height: size,
          },
      [...path, index],
      out
    );
    cursor = { frac: cursor.frac + size.frac, px: cursor.px + size.px };
    if (index < node.children.length - 1) {
      const zero: AxisValue = { frac: 0, px: 0 };
      out.dividers.push({
        path,
        boundary: index,
        orientation: node.orientation,
        sizes: node.sizes,
        mainAxis: length,
        rect: columns
          ? {
              left: { ...cursor },
              top: rect.top,
              width: zero,
              height: rect.height,
            }
          : {
              left: rect.left,
              top: { ...cursor },
              width: rect.width,
              height: zero,
            },
      });
    }
  });
};

/** The place of every pane (by tab id) and every divider of a split. */
export const computeSplitLayout = (root: SplitBranch): SplitLayout => {
  const out: SplitLayout = { panes: new Map(), dividers: [] };
  walk(root, FULL_PANE_RECT, [], out);
  return out;
};

export const axisCss = (value: AxisValue): string =>
  `calc(${(value.frac * 100).toFixed(4)}% + ${value.px.toFixed(2)}px)`;

export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A pane's rectangle in pixels inside a measured container. */
export const paneRectPixels = (
  rect: PaneRect,
  container: { width: number; height: number }
): PixelRect => ({
  left: rect.left.frac * container.width + rect.left.px,
  top: rect.top.frac * container.height + rect.top.px,
  width: rect.width.frac * container.width + rect.width.px,
  height: rect.height.frac * container.height + rect.height.px,
});

export type DropZone = SplitDirection | "center";

/** How much of a pane's middle counts as "drop on the pane itself". */
const CENTER_BAND = 0.44;

/**
 * Which part of a pane the pointer is over: its middle, or the nearest edge.
 * The middle only counts when `centerAllowed` (a swap makes sense).
 */
export const zoneAtPoint = (
  x: number,
  y: number,
  pane: PixelRect,
  centerAllowed: boolean
): DropZone => {
  const nx = (x - pane.left) / Math.max(1, pane.width);
  const ny = (y - pane.top) / Math.max(1, pane.height);
  const margin = (1 - CENTER_BAND) / 2;
  const inCenter =
    nx > margin && nx < 1 - margin && ny > margin && ny < 1 - margin;
  if (inCenter && centerAllowed) {
    return "center";
  }
  const distances: [SplitDirection, number][] = [
    ["left", nx],
    ["right", 1 - nx],
    ["up", ny],
    ["down", 1 - ny],
  ];
  distances.sort((first, second) => first[1] - second[1]);
  return distances[0]?.[0] ?? "right";
};

/** The half of a pane a drop on `zone` would give to the dropped tab. */
export const zonePreview = (pane: PixelRect, zone: DropZone): PixelRect => {
  switch (zone) {
    case "left":
      return { ...pane, width: pane.width / 2 };
    case "right":
      return {
        ...pane,
        left: pane.left + pane.width / 2,
        width: pane.width / 2,
      };
    case "up":
      return { ...pane, height: pane.height / 2 };
    case "down":
      return {
        ...pane,
        top: pane.top + pane.height / 2,
        height: pane.height / 2,
      };
    default:
      return pane;
  }
};

/**
 * New shares after a divider was dragged by `deltaPixels`. Only the two
 * neighbours of the divider change, and neither goes below the minimum.
 */
export const resizeAtDivider = (
  startSizes: readonly number[],
  boundary: number,
  deltaPixels: number,
  mainAxisPixels: number
): number[] => {
  const first = startSizes[boundary];
  const second = startSizes[boundary + 1];
  if (first === undefined || second === undefined || mainAxisPixels <= 0) {
    return [...startSizes];
  }
  const pair = first + second;
  const floor = Math.min(MIN_PANE_FRACTION, pair / 2);
  const moved = Math.max(
    floor,
    Math.min(pair - floor, first + deltaPixels / mainAxisPixels)
  );
  const next = [...startSizes];
  next[boundary] = moved;
  next[boundary + 1] = pair - moved;
  return next;
};

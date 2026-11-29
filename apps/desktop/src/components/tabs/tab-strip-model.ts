// Pure rules of the tab strip: what its pieces are and where a dragged piece
// lands. No DOM, so they are unit-tested (`__tests__/tab-strip-model.test.ts`).

import { leafOrder } from "@/lib/split-tree";
import { findSplit, type SplitGroup } from "@/stores/tab-splits";
import type { TabEntry } from "@/stores/use-tabs-store";

/** One piece of the strip: a tab on its own, or a split with its tabs. */
export type StripSegment =
  | { kind: "tab"; key: string; tab: TabEntry }
  | { kind: "split"; key: string; split: SplitGroup; tabs: TabEntry[] };

export const splitKey = (splitId: string): string => `split:${splitId}`;

/** The strip's pieces in order. `tabs` already keeps split tabs together. */
export const stripSegments = (
  tabs: readonly TabEntry[],
  splits: readonly SplitGroup[]
): StripSegment[] => {
  const segments: StripSegment[] = [];
  const placed = new Set<string>();
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  for (const tab of tabs) {
    if (placed.has(tab.id)) {
      continue;
    }
    const split = findSplit(splits, tab.id);
    if (!split) {
      placed.add(tab.id);
      segments.push({ kind: "tab", key: tab.id, tab });
      continue;
    }
    const members: TabEntry[] = [];
    for (const id of leafOrder(split.root)) {
      const member = byId.get(id);
      if (member) {
        placed.add(id);
        members.push(member);
      }
    }
    segments.push({
      kind: "split",
      key: splitKey(split.id),
      split,
      tabs: members,
    });
  }
  return segments;
};

/** A piece of the strip as measured when a drag starts. */
export interface StripUnit {
  key: string;
  left: number;
  width: number;
}

/**
 * The position the dragged unit would take among the others: the count of
 * other units whose middle is left of the dragged unit's middle.
 */
export const dropIndex = (
  units: readonly StripUnit[],
  draggedKey: string,
  draggedCenter: number
): number => {
  let index = 0;
  for (const unit of units) {
    if (unit.key !== draggedKey && unit.left + unit.width / 2 < draggedCenter) {
      index += 1;
    }
  }
  return index;
};

/**
 * How far each other unit slides to make room: the units between the old and
 * the new place move by the dragged unit's width plus the gap.
 */
export const unitShifts = (
  units: readonly StripUnit[],
  draggedKey: string,
  newIndex: number,
  gap: number
): Map<string, number> => {
  const shifts = new Map<string, number>();
  const draggedAt = units.findIndex((unit) => unit.key === draggedKey);
  const dragged = units[draggedAt];
  if (!dragged) {
    return shifts;
  }
  const distance = dragged.width + gap;
  let position = 0;
  units.forEach((unit, original) => {
    if (unit.key === draggedKey) {
      return;
    }
    if (original > draggedAt && position < newIndex) {
      shifts.set(unit.key, -distance);
    } else if (original < draggedAt && position >= newIndex) {
      shifts.set(unit.key, distance);
    }
    position += 1;
  });
  return shifts;
};

/** `keys` with `key` moved to `newIndex` among the others. */
export const moveKey = (
  keys: readonly string[],
  key: string,
  newIndex: number
): string[] => {
  const others = keys.filter((candidate) => candidate !== key);
  const at = Math.max(0, Math.min(others.length, newIndex));
  return [...others.slice(0, at), key, ...others.slice(at)];
};

/** Where the dragged unit's left edge ends up after the others made room. */
export const landingLeft = (
  units: readonly StripUnit[],
  draggedKey: string,
  newIndex: number,
  gap: number
): number => {
  const draggedAt = units.findIndex((unit) => unit.key === draggedKey);
  const dragged = units[draggedAt];
  if (!dragged) {
    return 0;
  }
  const others = units.filter((unit) => unit.key !== draggedKey);
  const first = units[0];
  let left = first ? first.left : dragged.left;
  for (const unit of others.slice(0, newIndex)) {
    left += unit.width + gap;
  }
  return left;
};

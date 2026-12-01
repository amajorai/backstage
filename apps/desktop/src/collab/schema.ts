// Layout of the shared Loro document of one video project, and conversion
// between it and the editor's `VideoEdit`.
//
// Figma-style: every object is a map of its properties, so two peers who
// change different properties of the same object both keep their change.
//
//   meta      { schemaVersion, sourceDurationMs }
//   settings  { frame: {...}, zoom: {...}, cursor: {...}, camera: {...},
//               audio: {...}, captions: {...}, <keys a newer app added> }
//   clips     { <clip id>: { _order, sourceStart, sourceEnd, speed } }
//   zooms     { <zoom id>: { _order, start, end, scale, focus, origin, ... } }
//
// Ordering: each clip and zoom carries a fractional index (`_order`), and the
// list order is (order key, id). We chose this over LoroMovableList because
// a clip is then ONE self-contained map entry: there is no second structure
// (list of ids) that can disagree with the map after a merge, no orphan ids,
// and a clip is created or deleted with a single map operation. Moves are
// rare anyway: clips are always in source order and the validator re-sorts
// them by source time after every merge, so the key mostly preserves the
// order of the original array (round trip) and breaks ties.
//
// Nested objects:
// - Plain objects (`frame`, `cursor`, ...) are nested maps: each property
//   merges on its own.
// - An object with a `type` discriminator (`frame.background`) is a nested
//   map too, but changing its type replaces the whole map, so a merge never
//   mixes the fields of a gradient with those of an image.
// - `ATOMIC_KEYS` objects (`focus`, `position`) are stored as one value:
//   x and y of one point must not come from two different peers.
// - Arrays are stored as one value.
// - `undefined` is "absent": the key is deleted.

import { LoroDoc, LoroMap } from "loro-crdt";
import { isOrderKey, keysBetween } from "@/collab/fractional-index";
import { deepEqual } from "@/studio/lib/history";
import type { Clip, VideoEdit, ZoomSegment } from "@/studio/types";

/**
 * Layout of the shared Loro document (this file). Bump when the layout
 * changes so that an older peer would write the old layout into a newer doc.
 * Peers must use the same layout (checked in the hello, `protocol.ts`).
 */
export const COLLAB_DOC_SCHEMA_VERSION = 1;

export const META = "meta";
export const SETTINGS = "settings";
export const CLIPS = "clips";
export const ZOOMS = "zooms";
export const ORDER_KEY = "_order";

/** Objects stored as one value instead of a map of properties. */
const ATOMIC_KEYS = new Set(["focus", "position"]);
/** Property whose change replaces the whole nested map. */
const DISCRIMINATOR = "type";
/** VideoEdit keys that are lists of objects with ids. */
const LIST_KEYS = new Set<string>([CLIPS, ZOOMS]);

/** Commit origin of the first write of a document. */
export const INIT_ORIGIN = "collab:init";

export interface DocMeta {
  schemaVersion: number;
  /** Length of the screen recording; clips and zooms are clamped to it. */
  sourceDurationMs: number;
}

type PlainObject = Record<string, unknown>;
type Entity = { id: string } & PlainObject;

const isPlainObject = (value: unknown): value is PlainObject =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Uint8Array);

const storesAsMap = (key: string, value: unknown): value is PlainObject =>
  isPlainObject(value) && !ATOMIC_KEYS.has(key);

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/** Writes one property, creating nested maps for nested objects. */
const writeValue = (map: LoroMap, key: string, value: unknown): void => {
  if (value === undefined) {
    map.delete(key);
    return;
  }
  if (storesAsMap(key, value)) {
    const child = map.setContainer(key, new LoroMap());
    writeObject(child, value);
    return;
  }
  // Loro copies the value; arrays and atomic objects become one value.
  map.set(key, value as never);
};

const writeObject = (map: LoroMap, object: PlainObject): void => {
  for (const [key, value] of Object.entries(object)) {
    if (value !== undefined) {
      writeValue(map, key, value);
    }
  }
};

/** Writes only what differs between `before` and `after` of one property. */
const diffValue = (
  map: LoroMap,
  key: string,
  before: unknown,
  after: unknown
): void => {
  if (deepEqual(before, after)) {
    return;
  }
  if (
    storesAsMap(key, after) &&
    isPlainObject(before) &&
    before[DISCRIMINATOR] === after[DISCRIMINATOR]
  ) {
    const existing = map.get(key);
    if (existing instanceof LoroMap) {
      diffObject(existing, before, after);
      return;
    }
  }
  writeValue(map, key, after);
};

const diffObject = (
  map: LoroMap,
  before: PlainObject,
  after: PlainObject
): void => {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    diffValue(map, key, before[key], after[key]);
  }
};

const entityProps = (entity: Entity): PlainObject => {
  const { id: _id, ...props } = entity;
  return props;
};

const readOrderKey = (map: LoroMap, id: string): string | null => {
  const entry = map.get(id);
  if (!(entry instanceof LoroMap)) {
    return null;
  }
  const key = entry.get(ORDER_KEY);
  return isOrderKey(key) ? key : null;
};

/**
 * Indexes of a longest strictly increasing run of keys (nulls never take
 * part). Those entities keep their key; the others get a new one. O(n^2) is
 * fine for the few hundred clips a project has.
 */
const longestIncreasing = (keys: readonly (string | null)[]): Set<number> => {
  const length: number[] = keys.map(() => 0);
  const previous: number[] = keys.map(() => -1);
  let bestEnd = -1;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === null) {
      continue;
    }
    length[i] = 1;
    for (let j = 0; j < i; j++) {
      const before = keys[j];
      if (before !== null && before < key && length[j] + 1 > length[i]) {
        length[i] = length[j] + 1;
        previous[i] = j;
      }
    }
    if (bestEnd < 0 || length[i] > length[bestEnd]) {
      bestEnd = i;
    }
  }
  const kept = new Set<number>();
  for (let i = bestEnd; i >= 0; i = previous[i]) {
    kept.add(i);
  }
  return kept;
};

/**
 * Order keys for `ids` in this order, reusing every existing key that can
 * stay. Returns only the keys that must be written.
 */
const planOrderKeys = (
  map: LoroMap,
  ids: readonly string[]
): Map<string, string> => {
  const existing = ids.map((id) => readOrderKey(map, id));
  const kept = longestIncreasing(existing);
  const changes = new Map<string, string>();
  let lower: string | null = null;
  let i = 0;
  while (i < ids.length) {
    if (kept.has(i)) {
      lower = existing[i];
      i += 1;
      continue;
    }
    let runEnd = i;
    while (runEnd < ids.length && !kept.has(runEnd)) {
      runEnd += 1;
    }
    const upper = runEnd < ids.length ? existing[runEnd] : null;
    const fresh = keysBetween(lower, upper, runEnd - i);
    for (const [offset, key] of fresh.entries()) {
      changes.set(ids[i + offset], key);
    }
    lower = fresh.at(-1) ?? lower;
    i = runEnd;
  }
  return changes;
};

const diffEntities = (
  map: LoroMap,
  before: readonly Entity[],
  after: readonly Entity[]
): void => {
  const beforeById = new Map(before.map((entity) => [entity.id, entity]));
  const afterIds = new Set(after.map((entity) => entity.id));
  for (const entity of before) {
    if (!afterIds.has(entity.id)) {
      map.delete(entity.id);
    }
  }
  const orderChanges = planOrderKeys(
    map,
    after.map((entity) => entity.id)
  );
  for (const entity of after) {
    const props = entityProps(entity);
    const existing = map.get(entity.id);
    const previous = beforeById.get(entity.id);
    let order = orderChanges.get(entity.id);
    let target: LoroMap;
    if (existing instanceof LoroMap && previous) {
      target = existing;
      diffObject(target, entityProps(previous), props);
    } else {
      // New here (or unknown to `before`): write it whole. A replaced map
      // also needs its key written again, even one that could stay.
      order ??= readOrderKey(map, entity.id) ?? undefined;
      target = map.setContainer(entity.id, new LoroMap());
      writeObject(target, props);
    }
    if (order) {
      target.set(ORDER_KEY, order);
    }
  }
};

const settingsOf = (edit: VideoEdit): PlainObject => {
  const settings: PlainObject = {};
  for (const [key, value] of Object.entries(edit)) {
    if (!LIST_KEYS.has(key)) {
      settings[key] = value;
    }
  }
  return settings;
};

/**
 * Writes the difference between two edits into the document: only the
 * properties that changed, the clips and zooms that were added or removed,
 * and the order keys that must move. Does not commit.
 *
 * `before` must be the edit the document holds (the store's present), so a
 * property nobody touched is never written and cannot overwrite a concurrent
 * change by another peer.
 */
export const applyEditDiff = (
  doc: LoroDoc,
  before: VideoEdit,
  after: VideoEdit
): void => {
  diffObject(doc.getMap(SETTINGS), settingsOf(before), settingsOf(after));
  diffEntities(
    doc.getMap(CLIPS),
    before.clips as unknown as Entity[],
    after.clips as unknown as Entity[]
  );
  diffEntities(
    doc.getMap(ZOOMS),
    before.zooms as unknown as Entity[],
    after.zooms as unknown as Entity[]
  );
};

export interface EditToDocOptions {
  sourceDurationMs: number;
  /** Write into this (empty) document instead of a new one. */
  doc?: LoroDoc;
}

/**
 * Creates the shared document of a project from its edit. Only the host does
 * this; guests start from the host's snapshot, never from their own copy of
 * the project file (two independently created documents would duplicate
 * every object).
 */
export const editToDoc = (
  edit: VideoEdit,
  options: EditToDocOptions
): LoroDoc => {
  const doc = options.doc ?? new LoroDoc();
  const meta = doc.getMap(META);
  meta.set("schemaVersion", COLLAB_DOC_SCHEMA_VERSION);
  meta.set("sourceDurationMs", options.sourceDurationMs);
  writeObject(doc.getMap(SETTINGS), settingsOf(edit));
  for (const [rootName, list] of [
    [CLIPS, edit.clips],
    [ZOOMS, edit.zooms],
  ] as const) {
    const root = doc.getMap(rootName);
    const keys = keysBetween(null, null, list.length);
    for (const [index, entity] of list.entries()) {
      const map = root.setContainer(entity.id, new LoroMap());
      map.set(ORDER_KEY, keys[index]);
      writeObject(map, entityProps(entity as unknown as Entity));
    }
  }
  doc.commit({ origin: INIT_ORIGIN });
  return doc;
};

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Sort position of an entity; a missing key sorts after every valid one. */
const sortKey = (props: PlainObject): string =>
  isOrderKey(props[ORDER_KEY]) ? (props[ORDER_KEY] as string) : "~";

const readEntities = (map: LoroMap): Entity[] => {
  const json = map.toJSON() as Record<string, unknown>;
  const rows: { id: string; order: string; props: PlainObject }[] = [];
  for (const [id, value] of Object.entries(json)) {
    if (!isPlainObject(value)) {
      continue;
    }
    const { [ORDER_KEY]: _order, ...props } = value;
    rows.push({ id, order: sortKey(value), props });
  }
  rows.sort((a, b) => {
    if (a.order !== b.order) {
      return a.order < b.order ? -1 : 1;
    }
    if (a.id === b.id) {
      return 0;
    }
    return a.id < b.id ? -1 : 1;
  });
  return rows.map((row) => ({ id: row.id, ...row.props }));
};

/**
 * Reads the edit out of the document. The result can break the editor's
 * rules after a merge (overlapping clips, ...); pass it through
 * `normalizeEdit` before showing it.
 */
export const docToEdit = (doc: LoroDoc): VideoEdit => {
  const settings = doc.getMap(SETTINGS).toJSON() as PlainObject;
  return {
    ...settings,
    clips: readEntities(doc.getMap(CLIPS)) as unknown as Clip[],
    zooms: readEntities(doc.getMap(ZOOMS)) as unknown as ZoomSegment[],
  } as VideoEdit;
};

export const readDocMeta = (doc: LoroDoc): DocMeta => {
  const meta = doc.getMap(META);
  const schemaVersion = meta.get("schemaVersion");
  const sourceDurationMs = meta.get("sourceDurationMs");
  return {
    schemaVersion: typeof schemaVersion === "number" ? schemaVersion : 0,
    sourceDurationMs:
      typeof sourceDurationMs === "number" && Number.isFinite(sourceDurationMs)
        ? sourceDurationMs
        : 0,
  };
};

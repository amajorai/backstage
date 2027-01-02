// Several recordings in a style for an agent, open or not. There is no tool
// that lists recordings, so they can be named as the library shows them, and
// a name that fits none gets the names there are.

import type { AiContext } from "@/studio/ai/actions";
import {
  type RecordingItem,
  visibleRecordings,
} from "@/studio/lib/recording-library";
import type {
  EditStyle,
  StylePartKey,
} from "@/studio/presets/edit-style/types";

const MOST_LISTED = 50;

const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** An id, or a name that only one recording has. */
const findRecording = (
  items: readonly RecordingItem[],
  wanted: string
): RecordingItem | undefined => {
  const byId = items.find(({ id }) => id === wanted);
  if (byId) {
    return byId;
  }
  const named = items.filter(({ name }) => sameName(name, wanted));
  return named.length === 1 ? named[0] : undefined;
};

/** The recordings an agent asked for, each once, and the words that fit none. */
export const pickRecordings = (
  items: readonly RecordingItem[],
  wanted: readonly string[]
): { found: RecordingItem[]; notFound: string[] } => {
  const found = new Set<RecordingItem>();
  const notFound: string[] = [];
  for (const words of wanted) {
    const item = findRecording(items, words);
    if (item) {
      found.add(item);
    } else {
      notFound.push(words);
    }
  }
  return { found: [...found], notFound };
};

/** One result for each recording; one that fails does not stop the rest. */
export const applyToRecordings = async (
  wanted: readonly string[],
  style: EditStyle,
  parts: readonly StylePartKey[] | undefined,
  ai: AiContext
): Promise<Record<string, unknown>> => {
  const [{ applyStyleToProjects }, { useRecordingsStore }] = await Promise.all([
    import("@/studio/presets/edit-style/apply-to-projects"),
    import("@/stores/use-recordings-store"),
  ]);
  if (!useRecordingsStore.getState().isLoaded) {
    await useRecordingsStore.getState().load();
  }
  const items = visibleRecordings(useRecordingsStore.getState().items, "");
  const { found, notFound } = pickRecordings(items, wanted);
  const results = await applyStyleToProjects(found, style, {
    parts,
    ai,
    onWritten: (id) => useRecordingsStore.getState().refreshProject(id),
  });
  return {
    results,
    ...(notFound.length > 0
      ? {
          notFound,
          recordings: items
            .slice(0, MOST_LISTED)
            .map(({ id, name }) => ({ projectId: id, name })),
        }
      : {}),
  };
};

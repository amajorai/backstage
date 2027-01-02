// What the page remembers on this computer: the list that is shown, the
// style that is open, and how videos were taken from the last list.

import {
  DEFAULT_LIST_COUNT,
  type ListMode,
  listCount,
} from "@/studio/references/links/pick-links";

const STORAGE_PREFIX = "backstage:styles-page:";

export type StylesView = "references" | "styles";

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(STORAGE_PREFIX + key);
  } catch {
    return null;
  }
};

const save = (key: string, value: string | null): void => {
  try {
    if (value === null) {
      localStorage.removeItem(STORAGE_PREFIX + key);
    } else {
      localStorage.setItem(STORAGE_PREFIX + key, value);
    }
  } catch {
    // Storage is full or blocked: only the next start forgets it.
  }
};

export const readView = (): StylesView =>
  read("view") === "styles" ? "styles" : "references";

export const saveView = (view: StylesView): void => save("view", view);

export const readOpenStyle = (): string | null => read("open-style");

export const saveOpenStyle = (styleId: string | null): void =>
  save("open-style", styleId);

/** How videos were taken from a playlist or channel the last time. */
export const readListChoice = (): { mode: ListMode; count: number } => {
  const mode = read("list-mode");
  const count = read("list-count");
  return {
    mode: mode === "most-watched" || mode === "by-hand" ? mode : "newest",
    count: count === null ? DEFAULT_LIST_COUNT : listCount(Number(count)),
  };
};

export const saveListChoice = (mode: ListMode, count: number): void => {
  save("list-mode", mode);
  save("list-count", String(count));
};

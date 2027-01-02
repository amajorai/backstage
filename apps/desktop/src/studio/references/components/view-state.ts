// What the page remembers on this computer: the list that is shown and the
// style that is open.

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

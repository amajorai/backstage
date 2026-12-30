import type { Layer } from "@/stores/use-editor-store";

const CLIPBOARD_STORAGE_KEY = "backstage:clipboard:v1";

const readStoredClipboard = (): Layer[] => {
  try {
    const stored = localStorage.getItem(CLIPBOARD_STORAGE_KEY);
    return stored ? (JSON.parse(stored) as Layer[]) : [];
  } catch {
    return [];
  }
};

// The layer clipboard is one for the whole app, so layers copied in one
// image tab paste into another. Each store keeps a copy in `clipboard` for
// readers of the state.
let sharedClipboard: Layer[] | null = null;
export const currentClipboard = (): Layer[] => {
  sharedClipboard ??= readStoredClipboard();
  return sharedClipboard;
};

/**
 * Puts the layers' names on the system clipboard. A paste takes a picture
 * from there before it takes layers, so a picture copied earlier in another
 * app must not outlive a copy made here.
 */
const replaceSystemClipboard = (layers: Layer[]): void => {
  const names = layers.map((l) => l.name).join(", ");
  navigator.clipboard
    ?.writeText(`Backstage layers: ${names}`)
    .catch(() => undefined);
};

/** Stores layers copied in any image tab, also for the next session. */
export const setLayerClipboard = (layers: Layer[]): void => {
  sharedClipboard = layers;
  replaceSystemClipboard(layers);
  try {
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify(layers));
  } catch {
    // Storage full or blocked: the copy still works for this session
  }
};

/** True when layers were copied in any image tab (or an earlier session). */
export const hasLayerClipboard = (): boolean => currentClipboard().length > 0;

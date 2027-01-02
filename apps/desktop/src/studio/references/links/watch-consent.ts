// Whether the user lets Gemini watch the YouTube videos of their reference
// links. Asked once in a dialog that says what goes where, remembered on
// this computer, and taken back on the Styles page. Only that dialog and
// that page change it: an agent tool can read the answer, never give it.

import { create } from "zustand";

/** "declined" keeps the dialog from opening by itself again. */
export type WatchChoice = "agreed" | "declined";

/**
 * Names what the user agreed to. Change it when something else is sent, or
 * it goes to another company: then everyone is asked again.
 */
const STORAGE_KEY = "backstage:watch-consent:youtube-links-gemini-1";

const stored = (): WatchChoice | null => {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "agreed" || value === "declined" ? value : null;
  } catch {
    return null;
  }
};

interface WatchConsentState {
  /** Null: never asked. */
  choice: WatchChoice | null;
  choose: (choice: WatchChoice) => void;
}

export const useWatchConsentStore = create<WatchConsentState>()((set) => ({
  choice: stored(),
  choose: (choice) => {
    try {
      localStorage.setItem(STORAGE_KEY, choice);
    } catch {
      // Without storage the answer counts until the app closes.
    }
    set({ choice });
  },
}));

export const mayWatchLinks = (): boolean =>
  useWatchConsentStore.getState().choice === "agreed";

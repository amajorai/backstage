// The two windows for links: pasting them, and agreeing that Gemini watches
// them. The pasted text is kept here, so it is still there after a trip to
// Settings for a key.

import { create } from "zustand";

interface LinksUiState {
  /** Where pasted links go; `collectionId` null starts a new collection. */
  addTo: { collectionId: string | null } | null;
  text: string;
  askingConsent: boolean;
}

export const useLinksUiStore = create<LinksUiState>()(() => ({
  addTo: null,
  text: "",
  askingConsent: false,
}));

export const openAddLinks = (collectionId: string | null): void =>
  useLinksUiStore.setState({ addTo: { collectionId }, text: "" });

export const closeAddLinks = (): void =>
  useLinksUiStore.setState({ addTo: null, text: "" });

export const askWatchConsent = (): void =>
  useLinksUiStore.setState({ askingConsent: true });

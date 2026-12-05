// App-level studio UI: whether the record dialog and the video export dialog
// are open. Any entry point (title bar, "+" menus, command palette, shortcut,
// an agent tool) opens them through here; `StudioHost` renders them once.

import { create } from "zustand";
import type { RecordingProject } from "@/studio/types";

export interface VideoExportRequest {
  project: RecordingProject;
  /** Absolute path of the project folder. */
  projectDir: string;
}

interface StudioUiState {
  recorderOpen: boolean;
  exportRequest: VideoExportRequest | null;
  setRecorderOpen: (open: boolean) => void;
  openRecorder: () => void;
  openExport: (request: VideoExportRequest) => void;
  closeExport: () => void;
}

export const useStudioUiStore = create<StudioUiState>()((set) => ({
  recorderOpen: false,
  exportRequest: null,
  setRecorderOpen: (recorderOpen) => set({ recorderOpen }),
  openRecorder: () => set({ recorderOpen: true }),
  openExport: (exportRequest) => set({ exportRequest }),
  closeExport: () => set({ exportRequest: null }),
}));

/** Opens the record dialog from anywhere (menus, palette, shortcut). */
export const openRecorder = (): void => {
  useStudioUiStore.getState().openRecorder();
};

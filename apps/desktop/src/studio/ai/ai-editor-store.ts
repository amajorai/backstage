// Local AI state of ONE open video project that is not saved: the silence
// and filler previews, the running job and its progress, the last error and
// the words selected in the transcript. One store per editor store, so two
// video tabs never share a preview.

import { createStore, type StoreApi, useStore } from "zustand";
import type { PcmAudio } from "@/studio/ai/audio-source";
import type { VadAnalysis } from "@/studio/ai/engines/types";
import {
  DEFAULT_SILENCE_SETTINGS,
  type SilenceSettings,
} from "@/studio/ai/vad-segments";
import type { TimeRange } from "@/studio/lib/timeline";
import {
  useVideoEditorStore,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";

export type AiJobKind = "silences" | "transcribe" | "fillers";

export interface AiJob {
  kind: AiJobKind;
  /** 0 to 1, or null while unknown. */
  progress: number | null;
  label: string;
  controller: AbortController;
}

export interface AiError {
  kind: AiJobKind;
  message: string;
  /** The License Check failed: shown with its own plain message. */
  license: boolean;
}

export interface AiEditorState {
  silenceSettings: SilenceSettings;
  /** The last VAD run, kept so a settings change needs no new run. */
  vad: { analysis: VadAnalysis; offsetMs: number; durationMs: number } | null;
  /** Silences found, in source time: the timeline preview. Null before a run. */
  silences: TimeRange[] | null;
  /** Filler words found, in source time. Null before a run. */
  fillers: TimeRange[] | null;
  job: AiJob | null;
  error: AiError | null;
  /** Selected transcript words (indexes, inclusive), or null. */
  wordSelection: { anchor: number; focus: number } | null;
}

export type AiEditorStore = StoreApi<AiEditorState>;

const stores = new WeakMap<VideoEditorStore, AiEditorStore>();
/** Decoded speech audio per editor, by track path. Not state: never rendered. */
const audioCache = new WeakMap<VideoEditorStore, Map<string, PcmAudio>>();

export const createAiEditorStore = (): AiEditorStore =>
  createStore<AiEditorState>()(() => ({
    silenceSettings: { ...DEFAULT_SILENCE_SETTINGS },
    vad: null,
    silences: null,
    fillers: null,
    job: null,
    error: null,
    wordSelection: null,
  }));

/** The AI store that belongs to an editor store (made on first use). */
export const aiStoreFor = (editor: VideoEditorStore): AiEditorStore => {
  let store = stores.get(editor);
  if (!store) {
    store = createAiEditorStore();
    stores.set(editor, store);
  }
  return store;
};

export const audioCacheFor = (
  editor: VideoEditorStore
): Map<string, PcmAudio> => {
  let cache = audioCache.get(editor);
  if (!cache) {
    cache = new Map();
    audioCache.set(editor, cache);
  }
  return cache;
};

/** The AI store of the surrounding video editor. */
export const useAiEditorStore = (): AiEditorStore =>
  aiStoreFor(useVideoEditorStore());

/** Subscribes to a slice of the editor's AI state. */
export const useAiEditor = <T>(selector: (state: AiEditorState) => T): T =>
  useStore(useAiEditorStore(), selector);

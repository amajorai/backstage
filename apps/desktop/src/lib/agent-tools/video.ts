// Handlers of the video tools (`src-tauri/tools/video.json`): the local AI of
// the video editor. They act on the recording open in the active video tab
// through the same actions the Inspector uses, so every cut is one undo step.
//
// The handlers reach the app only through `VideoToolHost`, so they run under
// `bun test` with a real editor store and fake engines. The real host is in
// `video-host.ts`.

import {
  type AiContext,
  cutFillers,
  cutSilences,
  findFillers,
  findSilences,
  speechTranscript,
  transcribe,
  updateCaptions,
  updateSilenceSettings,
} from "@/studio/ai/actions";
import { aiStoreFor } from "@/studio/ai/ai-editor-store";
import { transcriptText } from "@/studio/ai/transcript";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";
import type { CaptionPosition, CaptionSettings } from "@/studio/types";
import {
  bool,
  fail,
  num,
  ok,
  str,
  type ToolArgs,
  type ToolHandlerTable,
  type ToolOutcome,
} from "./types";

export interface ActiveVideo {
  projectId: string;
  editor: VideoEditorStore;
}

export interface VideoToolHost {
  /** The editor of the video tab in front, or null. */
  activeVideo: () => ActiveVideo | null;
  context: AiContext;
}

/** Longest transcript text handed to an agent. */
export const MAX_TRANSCRIPT_CHARS = 20_000;

const NO_VIDEO =
  "No recording is open. Open one in a video tab, then call this again.";

const POSITIONS = new Set<CaptionPosition>(["bottom", "middle", "top"]);

const seconds = (ms: number): number => Math.round(ms / 10) / 100;

/** The active video, or a failed outcome explaining why there is none. */
const resolveVideo = (
  host: VideoToolHost,
  args: ToolArgs
): ActiveVideo | ToolOutcome => {
  const active = host.activeVideo();
  if (!active) {
    return fail(NO_VIDEO);
  }
  const wanted = str(args, "projectId");
  if (wanted && wanted !== active.projectId) {
    return fail(
      `Recording ${wanted} is not the active tab (the active one is ${active.projectId}).`
    );
  }
  return active;
};

const isOutcome = (value: ActiveVideo | ToolOutcome): value is ToolOutcome =>
  "isError" in value;

export const createVideoHandlers = (host: VideoToolHost): ToolHandlerTable => ({
  backstage_transcribe_recording: async (args) => {
    const video = resolveVideo(host, args);
    if (isOutcome(video)) {
      return video;
    }
    const { editor, projectId } = video;
    const summary = await transcribe(editor, aiStoreFor(editor), host.context);
    const result: Record<string, unknown> = {
      projectId,
      wordCount: summary.wordCount,
      model: summary.transcript.model,
      source: summary.transcript.source,
    };
    if (bool(args, "includeText") !== false) {
      const text = transcriptText(summary.transcript.words);
      result.text = text.slice(0, MAX_TRANSCRIPT_CHARS);
      result.truncated = text.length > MAX_TRANSCRIPT_CHARS;
    }
    return ok(result);
  },

  backstage_remove_silences: async (args) => {
    const video = resolveVideo(host, args);
    if (isOutcome(video)) {
      return video;
    }
    const { editor, projectId } = video;
    const ai = aiStoreFor(editor);
    const patch: Parameters<typeof updateSilenceSettings>[1] = {};
    const minSilenceMs = num(args, "minSilenceMs");
    const paddingMs = num(args, "paddingMs");
    const sensitivity = num(args, "sensitivity");
    if (minSilenceMs !== undefined) {
      patch.minSilenceMs = minSilenceMs;
    }
    if (paddingMs !== undefined) {
      patch.paddingMs = paddingMs;
    }
    if (sensitivity !== undefined) {
      patch.sensitivity = sensitivity;
    }
    updateSilenceSettings(ai, patch);
    const found = await findSilences(editor, ai, host.context);
    if (bool(args, "preview") === true) {
      return ok({
        projectId,
        found: found.count,
        wouldSaveSeconds: seconds(found.removedMs),
        cut: 0,
      });
    }
    const cut = cutSilences(editor, ai);
    return ok({
      projectId,
      found: found.count,
      cut: cut.count,
      savedSeconds: seconds(cut.removedMs),
    });
  },

  backstage_remove_filler_words: async (args) => {
    const video = resolveVideo(host, args);
    if (isOutcome(video)) {
      return video;
    }
    const { editor, projectId } = video;
    const ai = aiStoreFor(editor);
    const found = await findFillers(editor, ai, host.context);
    if (bool(args, "preview") === true) {
      return ok({
        projectId,
        found: found.count,
        wouldSaveSeconds: seconds(found.removedMs),
        cut: 0,
      });
    }
    const cut = cutFillers(editor, ai);
    return ok({
      projectId,
      found: found.count,
      cut: cut.count,
      savedSeconds: seconds(cut.removedMs),
    });
  },

  backstage_add_captions: (args) => {
    const video = resolveVideo(host, args);
    if (isOutcome(video)) {
      return video;
    }
    const { editor, projectId } = video;
    if (!speechTranscript(editor)) {
      return fail(
        "This recording has no transcript yet. Call backstage_transcribe_recording first."
      );
    }
    const patch: Partial<CaptionSettings> = {
      enabled: bool(args, "enabled") ?? true,
    };
    const position = str(args, "position");
    if (position && POSITIONS.has(position as CaptionPosition)) {
      patch.position = position as CaptionPosition;
    }
    const size = num(args, "size");
    if (size !== undefined) {
      patch.size = size;
    }
    const maxWordsPerLine = num(args, "maxWordsPerLine");
    if (maxWordsPerLine !== undefined) {
      patch.maxWordsPerLine = maxWordsPerLine;
    }
    updateCaptions(
      editor,
      patch,
      patch.enabled ? "Captions on" : "Captions off"
    );
    return ok({ projectId, captions: editor.getState().edit.captions });
  },
});

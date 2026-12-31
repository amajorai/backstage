// What the local AI does to an open project. Framework free: the Inspector
// sections, the transcript panel and the agent tools all call these, and the
// tests call them with fake engines.
//
// Every change to the timeline goes through the editor's one edit path
// (`applyEdit`), so each action is exactly one undo step. Transcripts are
// stored on the project (`setTranscript`), never in a log or anywhere else.
// Editing the video through the transcript (cut, keep, restore and correct
// words) is in `word-actions.ts`.

import {
  type AiEditorStore,
  type AiJobKind,
  audioCacheFor,
} from "@/studio/ai/ai-editor-store";
import {
  decodeToPcm,
  type PcmAudio,
  pcmDurationMs,
  speechTrackOf,
} from "@/studio/ai/audio-source";
import { projectCaptionCues } from "@/studio/ai/captions";
import { planCuts, visibleRanges } from "@/studio/ai/cut-plan";
import {
  type AiEngines,
  CancelledError,
  LicenseCheckError,
} from "@/studio/ai/engines/types";
import { formatSrt, formatVtt } from "@/studio/ai/subtitles";
import { toSourceWords, transcriptFor } from "@/studio/ai/transcript";
import {
  findSilences as findSilenceRanges,
  type SilenceSettings,
} from "@/studio/ai/vad-segments";
import { sanitizeCaptionSettings } from "@/studio/lib/caption-settings";
import { followClips } from "@/studio/lib/editing/follow-clips";
import { fitTransitions } from "@/studio/lib/editing/main-track";
import type { TimeRange } from "@/studio/lib/timeline";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";
import type { CaptionSettings, Transcript } from "@/studio/types";

export interface AiContext {
  engines: AiEngines;
  /** 16 kHz mono speech audio of the project. */
  loadAudio: (
    editor: VideoEditorStore,
    signal?: AbortSignal
  ) => Promise<PcmAudio>;
  /** ISO time for `Transcript.createdAt`. */
  now?: () => string;
}

export class NoSpeechTrackError extends Error {
  constructor() {
    super("This recording has no sound to work with.");
    this.name = "NoSpeechTrackError";
  }
}

export class AiBusyError extends Error {
  constructor() {
    super("Another local AI task is still running in this video.");
    this.name = "AiBusyError";
  }
}

const mediaUrlOf = (editor: VideoEditorStore): string | null => {
  const { project, media } = editor.getState();
  const track = speechTrackOf(project.sources);
  if (!track) {
    return null;
  }
  if (track.kind === "microphone") {
    return media.microphone;
  }
  if (track.kind === "systemAudio") {
    return media.systemAudio;
  }
  return media.display;
};

/** Decodes the project's speech track once per editor and keeps it. */
export const loadSpeechAudio = async (
  editor: VideoEditorStore,
  signal?: AbortSignal
): Promise<PcmAudio> => {
  const track = speechTrackOf(editor.getState().project.sources);
  const url = mediaUrlOf(editor);
  if (!(track && url)) {
    throw new NoSpeechTrackError();
  }
  const cache = audioCacheFor(editor);
  const cached = cache.get(track.path);
  if (cached) {
    return cached;
  }
  const audio = await decodeToPcm(url, track.offsetMs, signal);
  cache.set(track.path, audio);
  return audio;
};

/** Results of a cancelled job are never used, also when the engine sent them. */
const stopIfCancelled = (signal: AbortSignal): void => {
  if (signal.aborted) {
    throw new CancelledError();
  }
};

/**
 * Runs one job: shows its progress, turns a failure into the readable error
 * of the section (a License Check failure gets its own message), and makes
 * sure one video runs one job at a time. Closing the video cancels it.
 * Rethrows so agent tools see it.
 */
const runJob = async <T>(
  editor: VideoEditorStore,
  ai: AiEditorStore,
  kind: AiJobKind,
  label: string,
  work: (job: {
    signal: AbortSignal;
    progress: (fraction: number | null, label?: string) => void;
  }) => Promise<T>
): Promise<T> => {
  if (editor.getState().closed) {
    throw new CancelledError();
  }
  if (ai.getState().job) {
    throw new AiBusyError();
  }
  const controller = new AbortController();
  const stopWatching = editor.subscribe((state) => {
    if (state.closed) {
      controller.abort();
    }
  });
  ai.setState({
    job: { kind, progress: null, label, controller },
    error: null,
  });
  try {
    return await work({
      signal: controller.signal,
      progress: (fraction, next) => {
        const job = ai.getState().job;
        if (job?.controller === controller) {
          ai.setState({
            job: { ...job, progress: fraction, label: next ?? job.label },
          });
        }
      },
    });
  } catch (error) {
    if (!(error instanceof CancelledError || controller.signal.aborted)) {
      ai.setState({
        error: {
          kind,
          message: error instanceof Error ? error.message : String(error),
          license: error instanceof LicenseCheckError,
        },
      });
    }
    throw error;
  } finally {
    stopWatching();
    if (ai.getState().job?.controller === controller) {
      ai.setState({ job: null });
    }
  }
};

/** Stops the running job, if any. */
export const cancelAiJob = (ai: AiEditorStore): void => {
  ai.getState().job?.controller.abort();
};

// ---------------------------------------------------------------------------
// Silences (Silero VAD)
// ---------------------------------------------------------------------------

export interface SilenceSummary {
  /** Silences that would cut something from the current video. */
  count: number;
  /** Output time they would remove (ms). */
  removedMs: number;
}

/** Silences in source time from the stored VAD run and the settings. */
const silencesFromVad = (
  vad: NonNullable<ReturnType<AiEditorStore["getState"]>["vad"]>,
  settings: SilenceSettings
): TimeRange[] =>
  findSilenceRanges(
    vad.analysis.probabilities,
    vad.analysis.frameMs,
    vad.durationMs,
    settings
  ).map((range) => ({
    start: range.start + vad.offsetMs,
    end: range.end + vad.offsetMs,
  }));

/** What cutting the previewed ranges would do to the video now. */
export const summarizeCut = (
  editor: VideoEditorStore,
  ranges: readonly TimeRange[] | null
): SilenceSummary => {
  if (!ranges || ranges.length === 0) {
    return { count: 0, removedMs: 0 };
  }
  const plan = planCuts(editor.getState().edit.clips, ranges, () => "preview");
  return { count: plan.count, removedMs: plan.removedOutputMs };
};

/** Listens for silences and shows them on the timeline. Cuts nothing. */
export const findSilences = async (
  editor: VideoEditorStore,
  ai: AiEditorStore,
  context: AiContext
): Promise<SilenceSummary> =>
  await runJob(editor, ai, "silences", "Reading the audio", async (job) => {
    const audio = await context.loadAudio(editor, job.signal);
    stopIfCancelled(job.signal);
    job.progress(0, "Listening");
    const analysis = await context.engines.vad.analyse(audio, {
      onProgress: job.progress,
      signal: job.signal,
    });
    stopIfCancelled(job.signal);
    const vad = {
      analysis,
      offsetMs: audio.offsetMs,
      durationMs: pcmDurationMs(audio),
    };
    const silences = silencesFromVad(vad, ai.getState().silenceSettings);
    ai.setState({ vad, silences });
    return summarizeCut(editor, silences);
  });

/** Changes a silence setting and updates the preview (no new listening). */
export const updateSilenceSettings = (
  ai: AiEditorStore,
  patch: Partial<SilenceSettings>
): void => {
  const { silenceSettings, vad } = ai.getState();
  const next = { ...silenceSettings, ...patch };
  ai.setState({
    silenceSettings: next,
    silences: vad ? silencesFromVad(vad, next) : null,
  });
};

/** The video lane's lock: its clips are not cut or restored. */
export const isVideoLocked = (editor: VideoEditorStore): boolean =>
  editor.getState().edit.mainTrack?.locked === true;

/**
 * Cuts source ranges out of the video: one undo step, nothing when they cut
 * nothing or the video lane is locked. Transitions are fitted to the shorter
 * clips, and titles stay on their picture.
 */
export const cutSourceRanges = (
  editor: VideoEditorStore,
  ranges: readonly TimeRange[],
  label: (count: number) => string
): SilenceSummary => {
  const plan = planCuts(editor.getState().edit.clips, ranges);
  if (plan.count === 0 || isVideoLocked(editor)) {
    return { count: 0, removedMs: 0 };
  }
  editor
    .getState()
    .applyEdit(
      (edit) => followClips(edit, fitTransitions(plan.clips)),
      label(plan.count)
    );
  return { count: plan.count, removedMs: plan.removedOutputMs };
};

export const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** Cuts the previewed silences: one undo step. */
export const cutSilences = (
  editor: VideoEditorStore,
  ai: AiEditorStore
): SilenceSummary => {
  const { silences } = ai.getState();
  const result = cutSourceRanges(
    editor,
    silences ?? [],
    (count) => `Cut ${plural(count, "silence", "silences")}`
  );
  if (!isVideoLocked(editor)) {
    ai.setState({ silences: null });
  }
  return result;
};

export const clearSilencePreview = (ai: AiEditorStore): void => {
  ai.setState({ silences: null });
};

// ---------------------------------------------------------------------------
// Transcription (Parakeet)
// ---------------------------------------------------------------------------

export interface TranscribeSummary {
  wordCount: number;
  realtimeFactor: number | null;
  transcript: Transcript;
}

/** Transcribes the speech track and stores the words on the project. */
export const transcribe = async (
  editor: VideoEditorStore,
  ai: AiEditorStore,
  context: AiContext
): Promise<TranscribeSummary> =>
  await runJob(editor, ai, "transcribe", "Reading the audio", async (job) => {
    const track = speechTrackOf(editor.getState().project.sources);
    if (!track) {
      throw new NoSpeechTrackError();
    }
    const audio = await context.loadAudio(editor, job.signal);
    stopIfCancelled(job.signal);
    const result = await context.engines.transcription.transcribe(audio, {
      onProgress: job.progress,
      signal: job.signal,
    });
    stopIfCancelled(job.signal);
    const transcript: Transcript = {
      source: track.kind,
      model: result.model,
      createdAt: (context.now ?? (() => new Date().toISOString()))(),
      words: toSourceWords(result.words, audio.offsetMs),
      ...(result.language ? { language: result.language } : {}),
    };
    editor.getState().setTranscript(transcript);
    ai.setState({ wordSelection: null });
    return {
      wordCount: transcript.words.length,
      realtimeFactor: result.realtimeFactor ?? null,
      transcript,
    };
  });

/** The transcript of the project's speech track, or null. */
export const speechTranscript = (
  editor: VideoEditorStore
): Transcript | null => {
  const { project } = editor.getState();
  const track = speechTrackOf(project.sources);
  return transcriptFor(project.transcripts, track?.kind ?? null);
};

// ---------------------------------------------------------------------------
// Filler words (Uhm)
// ---------------------------------------------------------------------------

/** Listens for filler words and marks them. Cuts nothing. */
export const findFillers = async (
  editor: VideoEditorStore,
  ai: AiEditorStore,
  context: AiContext
): Promise<SilenceSummary> =>
  await runJob(editor, ai, "fillers", "Reading the audio", async (job) => {
    const audio = await context.loadAudio(editor, job.signal);
    stopIfCancelled(job.signal);
    const spans = await context.engines.fillers.detect(audio, {
      onProgress: job.progress,
      signal: job.signal,
    });
    stopIfCancelled(job.signal);
    const fillers = spans
      .filter((span) => span.end > span.start)
      .map((span) => ({
        start: Math.round(span.start * 1000 + audio.offsetMs),
        end: Math.round(span.end * 1000 + audio.offsetMs),
      }));
    ai.setState({ fillers });
    return summarizeCut(editor, fillers);
  });

/** Cuts the marked filler words: one undo step. */
export const cutFillers = (
  editor: VideoEditorStore,
  ai: AiEditorStore
): SilenceSummary => {
  const { fillers } = ai.getState();
  const result = cutSourceRanges(
    editor,
    fillers ?? [],
    (count) => `Cut ${plural(count, "filler word", "filler words")}`
  );
  if (!isVideoLocked(editor)) {
    ai.setState({ fillers: null });
  }
  return result;
};

export const clearFillerMarks = (ai: AiEditorStore): void => {
  ai.setState({ fillers: null });
};

/** Marks still in the video, for drawing. */
export const visibleMarks = (
  editor: VideoEditorStore,
  ranges: readonly TimeRange[] | null
): TimeRange[] =>
  ranges ? visibleRanges(editor.getState().edit.clips, ranges) : [];

// ---------------------------------------------------------------------------
// Captions and subtitles
// ---------------------------------------------------------------------------

/** Changes caption settings (clamped): one undo step. */
export const updateCaptions = (
  editor: VideoEditorStore,
  patch: Partial<CaptionSettings>,
  label = "Change captions"
): void => {
  editor.getState().applyEdit(
    (edit) => ({
      ...edit,
      captions: sanitizeCaptionSettings({ ...edit.captions, ...patch }),
    }),
    label
  );
};

/** SRT or WebVTT text of the captions of the current edit. */
export const subtitleFile = (
  editor: VideoEditorStore,
  format: "srt" | "vtt"
): string | null => {
  if (!speechTranscript(editor)) {
    return null;
  }
  const { project, edit } = editor.getState();
  const cues = projectCaptionCues(project, edit);
  return format === "srt" ? formatSrt(cues) : formatVtt(cues);
};

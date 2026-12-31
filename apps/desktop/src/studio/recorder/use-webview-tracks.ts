// Camera (video only) and microphone (audio only) recording in the webview.
//
// Each device gets its own MediaRecorder with a one second timeslice. Every
// chunk goes through an ordered queue (`chunk-queue.ts`) into a file in the
// project folder via `openChunkFile` / `appendChunk` / `closeChunkFile`, so a
// long recording never sits in memory. After stop, `finish-recording.ts`
// remuxes the files with `finalizeWebviewTrack`.
//
// `offsetMs` of a track is the wall clock time of its recorder's `start`
// event minus `session.startedAtEpochMs` (the first screen frame). A track
// that was paused also reports when it recorded, so that each stretch gets its
// own place (`track-sync.ts`).
//
// This is not a React hook: the recording outlives the dialog that opened the
// devices, so the recorder store owns the returned `WebviewTracks`. The file
// keeps the name the task gave it. The MediaStreams are NOT stopped here; the
// store that owns them stops them (see `releaseDevices`).

import { messageOf } from "@/lib/error-message";
import {
  appendChunk,
  closeChunkFile,
  openChunkFile,
} from "@/studio/lib/native";
import { createChunkQueue } from "@/studio/recorder/chunk-queue";
import type { WebviewTrackOutcome } from "@/studio/recorder/finish-recording";
import {
  pickRecorderFormat,
  trackOffsetMs,
  webviewTrackFileName,
} from "@/studio/recorder/recording-math";
import type { RecordedSpan } from "@/studio/recorder/track-sync";

export type WebviewTrackKind = "camera" | "microphone";

/** MediaRecorder timeslice: one chunk per second. */
export const CHUNK_TIMESLICE_MS = 1000;
/** Bitrates of the raw files (they are re-encoded after stop). */
const CAMERA_BITS_PER_SECOND = 6_000_000;
const MICROPHONE_BITS_PER_SECOND = 160_000;
/** Longest wait for a recorder's `stop` event before giving up on it. */
const STOP_TIMEOUT_MS = 5000;

export interface WebviewTracks {
  readonly kinds: readonly WebviewTrackKind[];
  pause: () => void;
  resume: () => void;
  /** Stops the recorders, writes the last chunks and closes the files. */
  stop: () => Promise<WebviewTrackOutcome[]>;
}

export interface WebviewTrackDeps {
  openChunkFile: typeof openChunkFile;
  appendChunk: typeof appendChunk;
  closeChunkFile: typeof closeChunkFile;
  createRecorder: (
    kind: WebviewTrackKind,
    stream: MediaStream,
    options: MediaRecorderOptions
  ) => MediaRecorder;
  isTypeSupported: (mimeType: string) => boolean;
  now: () => number;
}

/**
 * Video only from the camera, audio only from the microphone: the camera's
 * own microphone never ends up in the camera file.
 */
const createDeviceRecorder = (
  kind: WebviewTrackKind,
  stream: MediaStream,
  options: MediaRecorderOptions
): MediaRecorder => {
  const tracks =
    kind === "camera" ? stream.getVideoTracks() : stream.getAudioTracks();
  if (tracks.length === 0) {
    throw new Error(
      `The ${kind} stream has no ${kind === "camera" ? "video" : "audio"}.`
    );
  }
  return new MediaRecorder(new MediaStream(tracks), options);
};

export const defaultWebviewTrackDeps = (): WebviewTrackDeps => ({
  openChunkFile,
  appendChunk,
  closeChunkFile,
  createRecorder: createDeviceRecorder,
  isTypeSupported: (mimeType) =>
    typeof MediaRecorder !== "undefined" &&
    MediaRecorder.isTypeSupported(mimeType),
  now: () => Date.now(),
});

export interface StartWebviewTracksOptions {
  projectDir: string;
  startedAtEpochMs: number;
  camera: MediaStream | null;
  microphone: MediaStream | null;
}

interface TrackRecorder {
  kind: WebviewTrackKind;
  pause: () => void;
  resume: () => void;
  stop: () => Promise<WebviewTrackOutcome>;
}

const waitFor = (promise: Promise<void>, ms: number): Promise<void> =>
  Promise.race([
    promise,
    new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    }),
  ]);

const startTrack = (
  kind: WebviewTrackKind,
  stream: MediaStream,
  options: StartWebviewTracksOptions,
  deps: WebviewTrackDeps
): TrackRecorder => {
  const format = pickRecorderFormat(kind, deps.isTypeSupported);
  const fileName = webviewTrackFileName(kind, format);
  let startedAtEpochMs: number | null = null;
  const spans: RecordedSpan[] = [];
  let spanStart: number | null = null;
  const beginSpan = (): void => {
    spanStart ??= deps.now();
  };
  const endSpan = (): void => {
    const endEpochMs = deps.now();
    if (spanStart !== null && endEpochMs > spanStart) {
      spans.push({ startEpochMs: spanStart, endEpochMs });
    }
    spanStart = null;
  };
  const queue = createChunkQueue({
    // Opened with the first chunk, so the recorder has started by then.
    open: () =>
      deps.openChunkFile({
        projectDir: options.projectDir,
        fileName,
        ...(startedAtEpochMs === null
          ? {}
          : {
              offsetMs: trackOffsetMs(
                startedAtEpochMs,
                options.startedAtEpochMs
              ),
            }),
      }),
    append: deps.appendChunk,
    close: deps.closeChunkFile,
  });
  const recorderOptions: MediaRecorderOptions = {
    ...(format.mimeType ? { mimeType: format.mimeType } : {}),
    ...(kind === "camera"
      ? { videoBitsPerSecond: CAMERA_BITS_PER_SECOND }
      : { audioBitsPerSecond: MICROPHONE_BITS_PER_SECOND }),
  };
  const recorder = deps.createRecorder(kind, stream, recorderOptions);

  let stopping: Promise<WebviewTrackOutcome> | null = null;
  let failure: string | null = null;
  const stopped = new Promise<void>((resolve) => {
    recorder.addEventListener(
      "stop",
      () => {
        // Nobody asked for it: the device is gone.
        if (!stopping) {
          failure ??= `The ${kind} was disconnected.`;
        }
        endSpan();
        resolve();
      },
      { once: true }
    );
  });
  recorder.addEventListener("start", () => {
    startedAtEpochMs = deps.now();
    if (recorder.state === "recording") {
      beginSpan();
    }
  });
  recorder.addEventListener("dataavailable", (event: BlobEvent) => {
    queue.push(event.data);
  });
  recorder.addEventListener("error", (event: Event) => {
    const detail = (event as Event & { error?: unknown }).error;
    failure = detail ? messageOf(detail) : `The ${kind} recorder failed.`;
  });
  recorder.start(CHUNK_TIMESLICE_MS);

  const stop = (): Promise<WebviewTrackOutcome> => {
    if (!stopping) {
      stopping = (async () => {
        if (recorder.state !== "inactive") {
          endSpan();
          recorder.stop();
        }
        await waitFor(stopped, STOP_TIMEOUT_MS);
        await queue.close();
        const error = failure ?? queue.error;
        if (startedAtEpochMs === null || queue.written === 0) {
          return {
            kind,
            ok: false,
            error: error ?? `The ${kind} did not deliver any data.`,
          };
        }
        // What was written before the problem plays, so it is kept.
        return {
          kind,
          ok: true,
          inputName: fileName,
          offsetMs: trackOffsetMs(startedAtEpochMs, options.startedAtEpochMs),
          // One stretch needs only the offset.
          ...(spans.length > 1 ? { spans } : {}),
          ...(error ? { endedEarly: error } : {}),
        };
      })();
    }
    return stopping;
  };

  return {
    kind,
    pause: () => {
      if (recorder.state === "recording") {
        recorder.pause();
        endSpan();
      }
    },
    resume: () => {
      if (recorder.state === "paused") {
        recorder.resume();
        if (startedAtEpochMs !== null) {
          beginSpan();
        }
      }
    },
    stop,
  };
};

/**
 * Starts one recorder per given stream. A device that cannot start is
 * reported by `stop()` as a failed outcome; the others keep recording.
 */
export const startWebviewTracks = (
  options: StartWebviewTracksOptions,
  deps: WebviewTrackDeps = defaultWebviewTrackDeps()
): WebviewTracks => {
  const recorders: TrackRecorder[] = [];
  const failed: WebviewTrackOutcome[] = [];
  const wanted: [WebviewTrackKind, MediaStream | null][] = [
    ["camera", options.camera],
    ["microphone", options.microphone],
  ];
  for (const [kind, stream] of wanted) {
    if (!stream) {
      continue;
    }
    try {
      recorders.push(startTrack(kind, stream, options, deps));
    } catch (error) {
      failed.push({ kind, ok: false, error: messageOf(error) });
    }
  }

  return {
    kinds: [
      ...recorders.map((recorder) => recorder.kind),
      ...failed.map((outcome) => outcome.kind),
    ],
    pause: () => {
      for (const recorder of recorders) {
        recorder.pause();
      }
    },
    resume: () => {
      for (const recorder of recorders) {
        recorder.resume();
      }
    },
    stop: async () => {
      const outcomes = await Promise.all(
        recorders.map((recorder) => recorder.stop())
      );
      return [...outcomes, ...failed];
    },
  };
};

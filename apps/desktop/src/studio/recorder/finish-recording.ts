// Turns a stopped session into a project the video editor opens:
//   1. finalize the camera and microphone files (WebM to seekable MP4 / M4A),
//   2. read the cursor track,
//   3. build the `StudioProject` (default edit, head trim, automatic zooms),
//   4. write `project.json`.
// Once the screen file exists the project is ALWAYS written: a camera,
// microphone or cursor step that fails is left out and reported in
// `warnings`, so the user still gets their screen recording.

import { exists, readTextFile } from "@tauri-apps/plugin-fs";
import { createCursorSampler } from "@/studio/lib/cursor";
import {
  finalizeWebviewTrack,
  type RecordingResult,
} from "@/studio/lib/native";
import { projectPath, saveProject } from "@/studio/lib/project-storage";
import { generateAutoZooms, normalizeZooms } from "@/studio/lib/zoom";
import { placeTrack, type RecordedSpan } from "@/studio/recorder/track-sync";
import {
  type AudioTrackSource,
  type CursorTrackFile,
  createDefaultEdit,
  migrateCursorTrackFile,
  STUDIO_PROJECT_SCHEMA_VERSION,
  type StudioProject,
  type VideoTrackSource,
} from "@/studio/types";

/** What the webview recorded for one device, or why it has nothing. */
export type WebviewTrackOutcome =
  | {
      kind: "camera" | "microphone";
      ok: true;
      /** Raw file name inside the project folder. */
      inputName: string;
      offsetMs: number;
      /** When it recorded, for a take that was paused. */
      spans?: readonly RecordedSpan[];
      /** Why it stopped before the end of the take, when it did. */
      endedEarly?: string;
    }
  | { kind: "camera" | "microphone"; ok: false; error: string };

export interface FinishRecordingInput {
  result: RecordingResult;
  projectName: string;
  /** Source ms of the countdown at the head (see `headTrimMs`). */
  headMs: number;
  tracks: readonly WebviewTrackOutcome[];
  /** Time the project is created; injectable for tests. */
  now?: Date;
}

export interface FinishRecordingOutput {
  projectId: string;
  projectDir: string;
  project: StudioProject;
  /** Plain sentences about parts that are missing from the project. */
  warnings: string[];
}

export interface FinishRecordingDeps {
  finalizeWebviewTrack: typeof finalizeWebviewTrack;
  readCursorTrack: (
    projectDir: string,
    cursorPath: string
  ) => Promise<CursorTrackFile | null>;
  saveProject: (
    projectDir: string,
    project: StudioProject
  ) => Promise<StudioProject>;
  createId?: () => string;
}

const readCursorTrackFromDisk = async (
  projectDir: string,
  cursorPath: string
): Promise<CursorTrackFile | null> => {
  const path = await projectPath(projectDir, cursorPath);
  if (!(await exists(path))) {
    return null;
  }
  return migrateCursorTrackFile(JSON.parse(await readTextFile(path)));
};

export const defaultFinishRecordingDeps: FinishRecordingDeps = {
  finalizeWebviewTrack,
  readCursorTrack: readCursorTrackFromDisk,
  saveProject,
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A track that ends this long before the screen did not record to the end. */
const SHORT_TRACK_MS = 5000;

const DEVICE_NAMES = { camera: "camera", microphone: "microphone" } as const;

/** Sentence for a device whose recording is missing from the project. */
export const missingTrackWarning = (
  kind: "camera" | "microphone",
  reason: string
): string =>
  `The ${DEVICE_NAMES[kind]} recording could not be saved, so the project has no ${DEVICE_NAMES[kind]}. ${reason}`.trim();

/** Sentence for a device that stopped before the take did. */
export const shortTrackWarning = (
  kind: "camera" | "microphone",
  reason: string
): string =>
  `The ${DEVICE_NAMES[kind]} recording stopped early, so the rest of the project has no ${DEVICE_NAMES[kind]}. ${reason}`.trim();

const isVideoTrack = (
  track: VideoTrackSource | AudioTrackSource
): track is VideoTrackSource => "width" in track && "height" in track;

export interface BuildRecordedProjectInput {
  result: RecordingResult;
  projectName: string;
  headMs: number;
  camera?: VideoTrackSource;
  microphone?: AudioTrackSource;
  /** Cursor telemetry; null when there is none or it could not be read. */
  cursorTrack: CursorTrackFile | null;
  now: Date;
  createId?: () => string;
}

/**
 * The project of a fresh recording. Pure: the editor's defaults, one clip
 * that starts after the countdown head, and automatic zooms from the left
 * clicks after that head.
 */
export const buildRecordedProject = (
  input: BuildRecordedProjectInput
): StudioProject => {
  const { result, cursorTrack } = input;
  const createId = input.createId ?? (() => crypto.randomUUID());
  const durationMs = Math.max(0, result.display.durationMs);
  const headMs = Math.min(Math.max(0, input.headMs), durationMs);

  const edit = createDefaultEdit(durationMs);
  edit.clips = [
    { id: createId(), sourceStart: headMs, sourceEnd: durationMs, speed: 1 },
  ];

  if (cursorTrack) {
    const sampler = createCursorSampler(cursorTrack, durationMs);
    const presses = sampler.presses.filter((press) => press.t >= headMs);
    edit.zooms = normalizeZooms(
      generateAutoZooms(presses, durationMs, {}, createId),
      durationMs
    ).filter((zoom) => zoom.end > headMs);
  }

  const createdAt = input.now.toISOString();
  const keepsCursor = cursorTrack !== null && result.cursorPath !== undefined;
  return {
    schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION,
    id: result.projectId,
    name: input.projectName,
    createdAt,
    updatedAt: createdAt,
    kind: "recording",
    sources: {
      display: result.display,
      ...(input.camera ? { camera: input.camera } : {}),
      ...(input.microphone ? { microphone: input.microphone } : {}),
      ...(result.systemAudio ? { systemAudio: result.systemAudio } : {}),
      ...(keepsCursor ? { cursorPath: result.cursorPath } : {}),
      capture: result.capture,
    },
    edit,
    transcripts: [],
  };
};

const finalizeTrack = async (
  outcome: WebviewTrackOutcome | undefined,
  { display, projectDir, screenSegments }: RecordingResult,
  deps: FinishRecordingDeps,
  warnings: string[]
): Promise<VideoTrackSource | AudioTrackSource | undefined> => {
  if (!outcome) {
    return undefined;
  }
  if (!outcome.ok) {
    warnings.push(missingTrackWarning(outcome.kind, outcome.error));
    return undefined;
  }
  try {
    const placement = placeTrack(outcome.spans ?? [], screenSegments ?? []);
    const track = await deps.finalizeWebviewTrack({
      projectDir,
      kind: outcome.kind,
      inputName: outcome.inputName,
      offsetMs: outcome.offsetMs,
      ...placement,
    });
    // A device can also go quiet without any event, so the length counts too.
    const endMs = track.offsetMs + track.durationMs;
    const endedEarly =
      outcome.endedEarly ??
      (endMs < display.durationMs - SHORT_TRACK_MS
        ? `The ${DEVICE_NAMES[outcome.kind]} stopped sending.`
        : undefined);
    if (endedEarly) {
      warnings.push(shortTrackWarning(outcome.kind, endedEarly));
    }
    return track;
  } catch (error) {
    warnings.push(missingTrackWarning(outcome.kind, messageOf(error)));
    return undefined;
  }
};

/**
 * Finalizes the webview tracks, reads the cursor and writes `project.json`.
 * Throws only when `project.json` itself cannot be written.
 */
export const finishRecording = async (
  input: FinishRecordingInput,
  deps: FinishRecordingDeps = defaultFinishRecordingDeps
): Promise<FinishRecordingOutput> => {
  const { result } = input;
  const { projectDir } = result;
  const warnings: string[] = [];

  const cameraOutcome = input.tracks.find((track) => track.kind === "camera");
  const microphoneOutcome = input.tracks.find(
    (track) => track.kind === "microphone"
  );
  // Both remuxes run at once; each failure is independent. Warnings are
  // collected per track so their order does not depend on timing.
  const cameraWarnings: string[] = [];
  const microphoneWarnings: string[] = [];
  const [cameraTrack, microphoneTrack] = await Promise.all([
    finalizeTrack(cameraOutcome, result, deps, cameraWarnings),
    finalizeTrack(microphoneOutcome, result, deps, microphoneWarnings),
  ]);
  warnings.push(...cameraWarnings, ...microphoneWarnings);

  let camera: VideoTrackSource | undefined;
  if (cameraTrack && isVideoTrack(cameraTrack)) {
    camera = cameraTrack;
  } else if (cameraTrack) {
    warnings.push(
      missingTrackWarning("camera", "The camera file has no video.")
    );
  }
  const microphone: AudioTrackSource | undefined = microphoneTrack
    ? {
        path: microphoneTrack.path,
        durationMs: microphoneTrack.durationMs,
        offsetMs: microphoneTrack.offsetMs,
      }
    : undefined;

  // System audio is written by Rust (`system-audio.wav`); its warning says
  // why it is missing or ended early.
  if (result.systemAudioWarning) {
    warnings.push(result.systemAudioWarning);
  }

  let cursorTrack: CursorTrackFile | null = null;
  if (result.cursorPath) {
    try {
      cursorTrack = await deps.readCursorTrack(projectDir, result.cursorPath);
    } catch (error) {
      warnings.push(
        `The mouse movements could not be read, so the editor shows no cursor and made no automatic zooms. ${messageOf(error)}`
      );
    }
  }

  const project = buildRecordedProject({
    result,
    projectName: input.projectName,
    headMs: input.headMs,
    camera,
    microphone,
    cursorTrack,
    now: input.now ?? new Date(),
    createId: deps.createId,
  });

  let written: StudioProject;
  try {
    written = await deps.saveProject(projectDir, project);
  } catch (error) {
    throw new Error(
      `The recording is on disk in ${projectDir}, but its project file could not be written. ${messageOf(error)}`
    );
  }
  return {
    projectId: result.projectId,
    projectDir,
    project: written,
    warnings,
  };
};

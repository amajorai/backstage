// Pure planning for an export: output size, bitrate, codec candidates and
// the audio edit list. No DOM, no Tauri: unit-tested.

import { resolveOutputSize } from "@/studio/lib/compositor";
import { timelineDuration } from "@/studio/lib/editing/frame";
import { primaryAudioMediaIds, resolveMedia } from "@/studio/lib/editing/media";
import { soundSegments } from "@/studio/lib/editing/sound";
import { clamp, toEven } from "@/studio/lib/math";
import type { AudioEditSegment, ExportFormat } from "@/studio/lib/native";
import type { RecordingProject, StudioProject } from "@/studio/types";

/** Highest gain the mixer takes for one piece (volume 2 at level 2). */
const MAX_MIX_GAIN = 4;

export type ExportHeight = 720 | 1080 | 1440 | 2160;
export type ExportFps = 30 | 60;
export type ExportQuality = "standard" | "high";

export interface ExportSettings {
  outputPath: string;
  format: ExportFormat;
  height: ExportHeight;
  fps: ExportFps;
  quality: ExportQuality;
}

export interface ExportPlan {
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  totalFrames: number;
  videoBitrate: number;
}

/** Megabits per second at 30 fps, standard quality, by output height. */
const BASE_MBPS: Record<ExportHeight, number> = {
  720: 5,
  1080: 8,
  1440: 16,
  2160: 35,
};
const FPS_60_FACTOR = 1.5;
const HIGH_QUALITY_FACTOR = 1.5;

/** GIFs are capped: a 60 fps 4K GIF is hundreds of megabytes and plays badly. */
const GIF_MAX_HEIGHT: ExportHeight = 720;
const GIF_MAX_FPS = 30;

/** The longest and the shortest side an export takes (`plan_export` in Rust). */
const MAX_SIDE = 8192;
const MIN_SIDE = 16;

/**
 * A very wide or very tall recording is made smaller, in its own shape, until
 * its long side fits: at 1080p a shape of 8 to 1 would be 8640 pixels wide.
 */
const fitSides = (size: {
  width: number;
  height: number;
}): { width: number; height: number } => {
  const longSide = Math.max(size.width, size.height);
  if (longSide <= MAX_SIDE) {
    return size;
  }
  const scaled = (side: number): number =>
    Math.max(MIN_SIDE, toEven((side * MAX_SIDE) / longSide));
  return { width: scaled(size.width), height: scaled(size.height) };
};

export const planExport = (
  project: RecordingProject,
  settings: ExportSettings
): ExportPlan => {
  const { display } = project.sources;
  const isGif = settings.format === "gif";
  const targetHeight = isGif
    ? (Math.min(settings.height, GIF_MAX_HEIGHT) as ExportHeight)
    : settings.height;
  const fps = isGif ? Math.min(settings.fps, GIF_MAX_FPS) : settings.fps;
  const { width, height } = fitSides(
    resolveOutputSize(
      project.edit.frame.aspect,
      display.width,
      display.height,
      targetHeight
    )
  );
  const durationMs = timelineDuration(project.edit);
  const megabits =
    BASE_MBPS[targetHeight] *
    (fps > 30 ? FPS_60_FACTOR : 1) *
    (settings.quality === "high" ? HIGH_QUALITY_FACTOR : 1);
  return {
    width,
    height,
    fps,
    durationMs,
    totalFrames: Math.max(1, Math.round((durationMs / 1000) * fps)),
    videoBitrate: Math.round(megabits * 1_000_000),
  };
};

/**
 * H.264 codec strings to try, best first: High, Main, then Baseline, each at
 * the lowest level that allows the size and frame rate.
 */
export const h264CodecCandidates = (
  width: number,
  height: number,
  fps: number
): string[] => {
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const macroblocksPerSecond = macroblocks * fps;
  // Level limits from the H.264 spec, table A-1:
  // [max macroblocks per frame, max macroblocks per second, level in hex].
  const levels: readonly (readonly [number, number, string])[] = [
    [3600, 108_000, "1f"], // 3.1
    [8192, 245_760, "28"], // 4.0
    [8704, 522_240, "2a"], // 4.2
    [22_080, 589_824, "32"], // 5.0
    [36_864, 983_040, "33"], // 5.1
    [36_864, 2_073_600, "34"], // 5.2
  ];
  const level =
    levels.find(
      ([frameLimit, rateLimit]) =>
        macroblocks <= frameLimit && macroblocksPerSecond <= rateLimit
    )?.[2] ?? "34";
  return [`avc1.6400${level}`, `avc1.4d00${level}`, `avc1.4200${level}`];
};
/**
 * The audio that ffmpeg has to cut, speed up, fade and mix: one piece per
 * sound segment of the timeline (`soundSegments`: main-track clips with
 * their transitions, detached audio and audio items), placed where it plays
 * in the exported video. A file that starts late or ends early gives a
 * shorter piece that starts later; the fades lose what was cut off. Muted
 * and silent sound gives no pieces.
 */
export const buildAudioEditList = (
  project: StudioProject,
  resolvePath: (fileName: string) => string
): AudioEditSegment[] => {
  const { edit } = project;
  const sounds = soundSegments(edit, {
    primaryDurationMs: Math.max(0, project.sources.display?.durationMs ?? 0),
    primaryAudioMediaIds: primaryAudioMediaIds(project),
  });
  const pieces: AudioEditSegment[] = [];
  for (const sound of sounds) {
    const file = resolveMedia(project, edit, sound.mediaId);
    if (!file) {
      continue;
    }
    // The part of the sound (in source time) that the file covers.
    const sourceFrom = Math.max(sound.sourceStartMs, file.offsetMs);
    const sourceTo = Math.min(
      sound.sourceEndMs,
      file.offsetMs + file.durationMs
    );
    if (sourceTo - sourceFrom < 1) {
      continue;
    }
    const cutStart = (sourceFrom - sound.sourceStartMs) / sound.speed;
    const cutEnd = (sound.sourceEndMs - sourceTo) / sound.speed;
    const fadeInMs = Math.max(0, sound.fadeInMs - cutStart);
    const fadeOutMs = Math.max(0, sound.fadeOutMs - cutEnd);
    pieces.push({
      path: resolvePath(file.path),
      mediaStartMs: sourceFrom - file.offsetMs,
      mediaEndMs: sourceTo - file.offsetMs,
      outputStartMs: sound.outputStartMs + cutStart,
      speed: sound.speed,
      gain: clamp(sound.gain, 0, MAX_MIX_GAIN),
      ...(fadeInMs > 0 ? { fadeInMs } : {}),
      ...(fadeOutMs > 0 ? { fadeOutMs } : {}),
    });
  }
  return pieces;
};

// Pure planning for an export: output size, bitrate, codec candidates, frame
// times and the audio edit list. No DOM, no Tauri: unit-tested.

import { resolveOutputSize } from "@/studio/lib/compositor";
import { clamp } from "@/studio/lib/math";
import type { AudioEditSegment, ExportFormat } from "@/studio/lib/native";
import {
  clipOutputDuration,
  outputDuration,
  outputToSource,
} from "@/studio/lib/timeline";
import type { Clip, RecordingProject, StudioProject } from "@/studio/types";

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
  const { width, height } = resolveOutputSize(
    project.edit.frame.aspect,
    display.width,
    display.height,
    targetHeight
  );
  const durationMs = outputDuration(project.edit.clips);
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

export interface FrameTime {
  index: number;
  outputMs: number;
  sourceMs: number;
  clip: Clip;
}

/** Source time of an output frame, or null when the project has no clips. */
export const frameTimeAt = (
  clips: readonly Clip[],
  fps: number,
  index: number
): FrameTime | null => {
  const outputMs = (index * 1000) / fps;
  const position = outputToSource(clips, outputMs);
  if (!position) {
    return null;
  }
  return { index, outputMs, sourceMs: position.sourceMs, clip: position.clip };
};

interface AudioTrackRef {
  path: string;
  offsetMs: number;
  durationMs: number;
  gain: number;
}

const audioTracksOf = (
  project: StudioProject,
  resolvePath: (fileName: string) => string
): AudioTrackRef[] => {
  const { sources, edit } = project;
  const tracks: AudioTrackRef[] = [];
  if (sources.microphone) {
    tracks.push({
      path: resolvePath(sources.microphone.path),
      offsetMs: sources.microphone.offsetMs,
      durationMs: sources.microphone.durationMs,
      gain: edit.audio.microphoneGain,
    });
  }
  if (sources.systemAudio) {
    tracks.push({
      path: resolvePath(sources.systemAudio.path),
      offsetMs: sources.systemAudio.offsetMs,
      durationMs: sources.systemAudio.durationMs,
      gain: edit.audio.systemGain,
    });
  }
  // An imported video carries its own sound in the display track.
  const { display } = sources;
  if (display?.hasAudio) {
    tracks.push({
      path: resolvePath(display.path),
      offsetMs: display.offsetMs,
      durationMs: display.durationMs,
      gain: edit.audio.systemGain,
    });
  }
  return tracks;
};

/**
 * The audio that ffmpeg has to cut, speed up and mix: one piece per clip and
 * audio track, placed where the clip sits in the exported video. A track that
 * starts late or ends early inside a clip gives a shorter piece that starts
 * later in the output. Silent (gain 0) and muted audio gives no pieces.
 */
export const buildAudioEditList = (
  project: StudioProject,
  resolvePath: (fileName: string) => string
): AudioEditSegment[] => {
  if (project.edit.audio.muted) {
    return [];
  }
  const segments: AudioEditSegment[] = [];
  const tracks = audioTracksOf(project, resolvePath).filter(
    (track) => track.gain > 0
  );
  let clipOutputStart = 0;
  for (const clip of project.edit.clips) {
    for (const track of tracks) {
      // The part of this clip (in source time) that the track covers.
      const sourceFrom = Math.max(clip.sourceStart, track.offsetMs);
      const sourceTo = Math.min(
        clip.sourceEnd,
        track.offsetMs + track.durationMs
      );
      if (sourceTo - sourceFrom < 1) {
        continue;
      }
      segments.push({
        path: track.path,
        mediaStartMs: sourceFrom - track.offsetMs,
        mediaEndMs: sourceTo - track.offsetMs,
        outputStartMs:
          clipOutputStart + (sourceFrom - clip.sourceStart) / clip.speed,
        speed: clip.speed,
        gain: clamp(track.gain, 0, 4),
      });
    }
    clipOutputStart += clipOutputDuration(clip);
  }
  return segments;
};

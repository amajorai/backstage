// What the preview player plays: the recording's files, which of them carry
// the recording's sound, and the camera, which follows the recording time
// of the clip under the playhead.

import type { FramePlan } from "@/studio/lib/frame-plan";
import {
  createMediaElement,
  followClock,
  HAVE_CURRENT_DATA,
  holdAt,
  type MediaFile,
  releaseElement,
} from "@/studio/lib/player-media";
import {
  type AudioTrackSource,
  type CaptureInfo,
  PRIMARY_MEDIA_ID,
  PRIMARY_MICROPHONE_MEDIA_ID,
  PRIMARY_SYSTEM_AUDIO_MEDIA_ID,
  type VideoTrackSource,
} from "@/studio/types";

export interface PlayerMedia {
  display: VideoTrackSource;
  displayUrl: string;
  camera?: VideoTrackSource;
  cameraUrl?: string | null;
  microphone?: AudioTrackSource;
  microphoneUrl?: string | null;
  systemAudio?: AudioTrackSource;
  systemAudioUrl?: string | null;
  capture?: CaptureInfo;
}

export interface PlayerCallbacks {
  /** Output time while playing, once per painted frame. */
  onTime?: (outputMs: number) => void;
  /** Playback reached the end and stopped. */
  onEnded?: () => void;
  /** The screen recording could not be loaded or decoded. */
  onError?: (message: string) => void;
  /** The first frame of the screen recording is ready. */
  onReady?: () => void;
}

/**
 * The recording's sound files by media id, in the order
 * `primaryAudioMediaIds` lists them: microphone, system audio, and the
 * screen file itself when it carries sound (an imported video).
 */
export const soundFiles = (media: PlayerMedia): Map<string, MediaFile> => {
  const files = new Map<string, MediaFile>();
  if (media.microphone && media.microphoneUrl) {
    files.set(PRIMARY_MICROPHONE_MEDIA_ID, {
      url: media.microphoneUrl,
      offsetMs: media.microphone.offsetMs,
    });
  }
  if (media.systemAudio && media.systemAudioUrl) {
    files.set(PRIMARY_SYSTEM_AUDIO_MEDIA_ID, {
      url: media.systemAudioUrl,
      offsetMs: media.systemAudio.offsetMs,
    });
  }
  if (media.display.hasAudio) {
    files.set(PRIMARY_MEDIA_ID, {
      url: media.displayUrl,
      offsetMs: media.display.offsetMs,
    });
  }
  return files;
};

/** Media ids that carry the recording's sound (with or without a URL). */
export const soundSourceIds = (media: PlayerMedia): string[] => {
  const ids: string[] = [];
  if (media.microphone) {
    ids.push(PRIMARY_MICROPHONE_MEDIA_ID);
  }
  if (media.systemAudio) {
    ids.push(PRIMARY_SYSTEM_AUDIO_MEDIA_ID);
  }
  if (media.display.hasAudio) {
    ids.push(PRIMARY_MEDIA_ID);
  }
  return ids;
};

export interface CameraEvents {
  /** A seek finished: the new frame can be painted. */
  onSeeked: () => void;
  /** The first frame is decoded. */
  onLoaded: () => void;
  signal: AbortSignal;
}

/** The camera overlay's muted <video>, kept at the recording time. */
export class PlayerCamera {
  readonly element: HTMLVideoElement;
  private readonly source: VideoTrackSource;
  /** Clip the camera last followed; entering another one seeks. */
  private clipId: string | null = null;

  constructor(
    host: HTMLElement,
    source: VideoTrackSource,
    url: string,
    events: CameraEvents
  ) {
    this.source = source;
    this.element = createMediaElement(host, "video", url) as HTMLVideoElement;
    this.element.muted = true;
    const { signal } = events;
    this.element.addEventListener("seeked", events.onSeeked, { signal });
    this.element.addEventListener("loadeddata", events.onLoaded, { signal });
  }

  /** Camera file time (ms) for `plan`, or NaN when no recording shows. */
  private timeOf(plan: FramePlan): number {
    return plan.recordingMs === null
      ? Number.NaN
      : plan.recordingMs - this.source.offsetMs;
  }

  /** Follows the clock while playing, else holds the frame of `plan`. */
  sync(plan: FramePlan, playing: boolean): void {
    const clip = plan.frame.main?.clip ?? null;
    const timeMs = this.timeOf(plan);
    if (!clip || Number.isNaN(timeMs)) {
      this.clipId = null;
      this.element.pause();
      return;
    }
    if (!playing) {
      this.clipId = null;
      holdAt(this.element, timeMs / 1000);
      return;
    }
    const entered = clip.id !== this.clipId;
    this.clipId = clip.id;
    followClock(this.element, timeMs / 1000, clip.speed, entered);
  }

  /** The element when it has the frame of `plan`, else null. */
  pictureFor(plan: FramePlan): HTMLVideoElement | null {
    const timeMs = this.timeOf(plan);
    const { element } = this;
    const inside = timeMs >= 0 && timeMs <= element.duration * 1000;
    return inside && element.readyState >= HAVE_CURRENT_DATA ? element : null;
  }

  pause(): void {
    this.element.pause();
  }

  destroy(): void {
    releaseElement(this.element);
  }
}

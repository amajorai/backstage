// Playback engine of the video editor. Framework-free.
//
// The clock is OUTPUT time (the edited video). Each frame maps it to a clip
// and a source time with `outputToSource`, keeps the media elements at the
// matching media time, and paints the canvas with the one compositor
// (`layoutFrame` + `frameStateAt` + `drawFrame`), so the preview is the export.
//
// Media elements follow the clock: a drift above 80 ms is corrected by
// seeking, a small drift by nudging `playbackRate`. While paused or
// scrubbing, the canvas is repainted only once the seeked frame is decoded
// (`requestVideoFrameCallback` when present, `seeked` otherwise), so it never
// shows a stale frame.

import { type CaptionCue, cueAt } from "@/studio/ai/captions";
import {
  drawFrame,
  type FrameSources,
  frameStateAt,
  layoutFrame,
  resolveOutputSize,
} from "@/studio/lib/compositor";
import type { CursorSampler } from "@/studio/lib/cursor";
import { clamp } from "@/studio/lib/math";
import { outputDuration, outputToSource } from "@/studio/lib/timeline";
import type {
  AudioTrackSource,
  CaptureInfo,
  VideoEdit,
  VideoTrackSource,
} from "@/studio/types";

/** Drift above this is corrected by seeking (seconds). */
const HARD_DRIFT_S = 0.08;
/** Drift below this is left alone (seconds). */
const SOFT_DRIFT_S = 0.01;
/** Largest playbackRate nudge while catching up a small drift. */
const MAX_RATE_NUDGE = 0.1;
/** How strongly a small drift bends the rate (per second of drift). */
const RATE_NUDGE_GAIN = 2;
/** A seek closer than this to the current media time is skipped (seconds). */
const SEEK_EPSILON_S = 0.001;
/** `HTMLMediaElement.HAVE_CURRENT_DATA`. */
const HAVE_CURRENT_DATA = 2;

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

type FrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

interface Track {
  element: HTMLMediaElement;
  offsetMs: number;
  kind: "display" | "camera" | "microphone" | "system";
}

const mediaErrorMessage = (element: HTMLMediaElement): string => {
  const code = element.error?.code;
  if (code === 4) {
    return "This video format cannot be played here.";
  }
  if (code === 3) {
    return "The video file is damaged and could not be decoded.";
  }
  if (code === 2) {
    return "The video file could not be read.";
  }
  return "The video could not be loaded.";
};

const hideElement = (element: HTMLElement): void => {
  element.setAttribute("aria-hidden", "true");
  element.style.position = "absolute";
  element.style.width = "1px";
  element.style.height = "1px";
  element.style.opacity = "0";
  element.style.pointerEvents = "none";
  element.style.left = "0";
  element.style.top = "0";
};

export class VideoPlayer {
  private readonly canvas: HTMLCanvasElement;
  private readonly host: HTMLElement;
  private readonly media: PlayerMedia;
  private readonly sampler: CursorSampler;
  private readonly callbacks: PlayerCallbacks;
  private readonly abort = new AbortController();
  private readonly tracks: Track[] = [];
  private readonly display: FrameCallbackVideo;
  private readonly camera: HTMLVideoElement | null = null;
  private backgroundImage: HTMLImageElement | null = null;
  /** Caption lines in output time (from the transcript and the edit). */
  private captions: readonly CaptionCue[] = [];

  private edit: VideoEdit;
  private outputMs = 0;
  private playing = false;
  private clockStartOutput = 0;
  private clockStartPerf = 0;
  private activeClipIndex = -1;
  private loopHandle: number | null = null;
  private drawHandle: number | null = null;
  private frameCallbackHandle: number | null = null;
  private containerWidth = 0;
  private containerHeight = 0;
  private destroyed = false;

  constructor(
    canvas: HTMLCanvasElement,
    host: HTMLElement,
    media: PlayerMedia,
    edit: VideoEdit,
    sampler: CursorSampler,
    callbacks: PlayerCallbacks = {}
  ) {
    this.canvas = canvas;
    this.host = host;
    this.media = media;
    this.edit = edit;
    this.sampler = sampler;
    this.callbacks = callbacks;

    this.display = this.createVideo(media.displayUrl);
    this.tracks.push({
      element: this.display,
      offsetMs: media.display.offsetMs,
      kind: "display",
    });
    const { signal } = this.abort;
    this.display.addEventListener(
      "loadeddata",
      () => {
        this.seekMedia();
        this.callbacks.onReady?.();
      },
      { signal }
    );
    this.display.addEventListener(
      "error",
      () => this.callbacks.onError?.(mediaErrorMessage(this.display)),
      { signal }
    );
    this.display.addEventListener("seeked", () => this.onDisplaySeeked(), {
      signal,
    });

    if (media.camera && media.cameraUrl) {
      const camera = this.createVideo(media.cameraUrl);
      camera.muted = true;
      camera.addEventListener("seeked", () => this.requestDraw(), { signal });
      camera.addEventListener("loadeddata", () => this.seekMedia(), {
        signal,
      });
      this.camera = camera;
      this.tracks.push({
        element: camera,
        offsetMs: media.camera.offsetMs,
        kind: "camera",
      });
    }
    if (media.microphone && media.microphoneUrl) {
      this.tracks.push({
        element: this.createAudio(media.microphoneUrl),
        offsetMs: media.microphone.offsetMs,
        kind: "microphone",
      });
    }
    if (media.systemAudio && media.systemAudioUrl) {
      this.tracks.push({
        element: this.createAudio(media.systemAudioUrl),
        offsetMs: media.systemAudio.offsetMs,
        kind: "system",
      });
    }
    this.applyAudioSettings();
  }

  get currentTime(): number {
    return this.outputMs;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get duration(): number {
    return outputDuration(this.edit.clips);
  }

  /** Output frame size in pixels at the recording's own resolution. */
  get outputSize(): { width: number; height: number } {
    const { width, height } = this.media.display;
    return resolveOutputSize(
      this.edit.frame.aspect,
      width,
      height,
      Math.min(width, height)
    );
  }

  /** Sets the caption lines (output time). Repaints while paused. */
  setCaptions(cues: readonly CaptionCue[]): void {
    if (cues === this.captions) {
      return;
    }
    this.captions = cues;
    this.requestDraw();
  }

  /** Call when the edit changes. Repaints at once, also while paused. */
  setEdit(edit: VideoEdit): void {
    if (edit === this.edit) {
      return;
    }
    const aspectChanged = edit.frame.aspect !== this.edit.frame.aspect;
    this.edit = edit;
    this.applyAudioSettings();
    if (aspectChanged) {
      this.applySize();
    }
    this.outputMs = clamp(this.outputMs, 0, this.duration);
    if (this.playing) {
      // Clips may have moved under the playhead: re-anchor the clock.
      this.activeClipIndex = -1;
      this.restartClock(this.outputMs);
      return;
    }
    this.seekMedia();
  }

  /** Background image for `background.type === "image"`, or null. */
  setBackgroundImage(url: string | null): void {
    if (!url) {
      this.backgroundImage = null;
      this.requestDraw();
      return;
    }
    const image = new Image();
    image.decoding = "async";
    image.addEventListener(
      "load",
      () => {
        if (this.backgroundImage === image) {
          this.requestDraw();
        }
      },
      { signal: this.abort.signal }
    );
    image.src = url;
    this.backgroundImage = image;
  }

  /** Size of the element the canvas sits in (CSS pixels). */
  resize(containerWidth: number, containerHeight: number): void {
    this.containerWidth = Math.max(0, containerWidth);
    this.containerHeight = Math.max(0, containerHeight);
    this.applySize();
  }

  play(): void {
    if (this.playing || this.destroyed) {
      return;
    }
    if (this.outputMs >= this.duration - 1) {
      this.outputMs = 0;
    }
    this.playing = true;
    this.activeClipIndex = -1;
    this.restartClock(this.outputMs);
    this.loopHandle = requestAnimationFrame(this.tick);
  }

  pause(): void {
    if (!this.playing) {
      return;
    }
    this.playing = false;
    if (this.loopHandle !== null) {
      cancelAnimationFrame(this.loopHandle);
      this.loopHandle = null;
    }
    for (const track of this.tracks) {
      track.element.pause();
    }
    this.seekMedia();
  }

  /** Moves the playhead. While playing, playback continues from there. */
  seek(outputMs: number): void {
    const next = clamp(outputMs, 0, this.duration);
    this.outputMs = next;
    if (this.playing) {
      this.activeClipIndex = -1;
      this.restartClock(next);
      return;
    }
    this.seekMedia();
  }

  /** Stops everything and releases every media element. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.playing = false;
    if (this.loopHandle !== null) {
      cancelAnimationFrame(this.loopHandle);
    }
    if (this.drawHandle !== null) {
      cancelAnimationFrame(this.drawHandle);
    }
    if (
      this.frameCallbackHandle !== null &&
      this.display.cancelVideoFrameCallback
    ) {
      this.display.cancelVideoFrameCallback(this.frameCallbackHandle);
    }
    this.abort.abort();
    for (const track of this.tracks) {
      track.element.pause();
      track.element.removeAttribute("src");
      track.element.src = "";
      track.element.load();
      track.element.remove();
    }
    if (this.backgroundImage) {
      this.backgroundImage.src = "";
      this.backgroundImage = null;
    }
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private createVideo(url: string): FrameCallbackVideo {
    const video = document.createElement("video");
    video.preload = "auto";
    video.playsInline = true;
    video.disablePictureInPicture = true;
    hideElement(video);
    video.src = url;
    this.host.appendChild(video);
    return video;
  }

  private createAudio(url: string): HTMLAudioElement {
    const audio = document.createElement("audio");
    audio.preload = "auto";
    hideElement(audio);
    audio.src = url;
    this.host.appendChild(audio);
    return audio;
  }

  private applyAudioSettings(): void {
    const { audio } = this.edit;
    for (const track of this.tracks) {
      if (track.kind === "camera") {
        track.element.muted = true;
        continue;
      }
      if (track.kind === "display") {
        // An imported video carries its own sound; count it as system audio.
        track.element.muted = audio.muted || !this.media.display.hasAudio;
        track.element.volume = clamp(audio.systemGain, 0, 1);
        continue;
      }
      const gain =
        track.kind === "microphone" ? audio.microphoneGain : audio.systemGain;
      track.element.muted = audio.muted;
      track.element.volume = clamp(gain, 0, 1);
    }
  }

  private applySize(): void {
    const output = this.outputSize;
    if (this.containerWidth <= 0 || this.containerHeight <= 0) {
      return;
    }
    const fit = Math.min(
      this.containerWidth / output.width,
      this.containerHeight / output.height
    );
    const cssWidth = output.width * fit;
    const cssHeight = output.height * fit;
    const ratio = window.devicePixelRatio || 1;
    // Backing store: container size x devicePixelRatio, never above the output.
    const backing = Math.min(1, fit * ratio);
    const width = Math.max(2, Math.round(output.width * backing));
    const height = Math.max(2, Math.round(output.height * backing));
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.requestDraw();
  }

  private restartClock(outputMs: number): void {
    this.clockStartOutput = outputMs;
    this.clockStartPerf = performance.now();
  }

  private readonly tick = (): void => {
    this.loopHandle = null;
    if (!this.playing || this.destroyed) {
      return;
    }
    const duration = this.duration;
    const elapsed = performance.now() - this.clockStartPerf;
    const outputMs = this.clockStartOutput + elapsed;
    if (outputMs >= duration) {
      this.outputMs = duration;
      this.playing = false;
      for (const track of this.tracks) {
        track.element.pause();
      }
      this.seekMedia();
      this.callbacks.onTime?.(duration);
      this.callbacks.onEnded?.();
      return;
    }
    this.outputMs = outputMs;
    const position = outputToSource(this.edit.clips, outputMs);
    if (position) {
      const enteredClip = position.clipIndex !== this.activeClipIndex;
      this.activeClipIndex = position.clipIndex;
      for (const track of this.tracks) {
        this.followClock(
          track,
          position.sourceMs,
          position.clip.speed,
          enteredClip
        );
      }
      this.paint(position.sourceMs);
    }
    this.callbacks.onTime?.(outputMs);
    this.loopHandle = requestAnimationFrame(this.tick);
  };

  /** Keeps one media element at the clock while playing. */
  private followClock(
    track: Track,
    sourceMs: number,
    speed: number,
    enteredClip: boolean
  ): void {
    const { element } = track;
    const target = (sourceMs - track.offsetMs) / 1000;
    const mediaDuration = Number.isFinite(element.duration)
      ? element.duration
      : Number.POSITIVE_INFINITY;
    if (target < 0 || target > mediaDuration) {
      // This track has not started yet or has already ended here.
      if (!element.paused) {
        element.pause();
      }
      return;
    }
    if (element.readyState < HAVE_CURRENT_DATA && !enteredClip) {
      return;
    }
    const drift = element.currentTime - target;
    if (enteredClip || Math.abs(drift) > HARD_DRIFT_S) {
      if (!element.seeking || enteredClip) {
        element.currentTime = target;
      }
      element.playbackRate = speed;
    } else if (Math.abs(drift) > SOFT_DRIFT_S) {
      const nudge = clamp(
        1 - drift * RATE_NUDGE_GAIN,
        1 - MAX_RATE_NUDGE,
        1 + MAX_RATE_NUDGE
      );
      element.playbackRate = speed * nudge;
    } else if (element.playbackRate !== speed) {
      element.playbackRate = speed;
    }
    if (element.paused) {
      element.play().catch(() => undefined);
    }
  }

  /** While paused: put every element on the frame of the playhead, then paint. */
  private seekMedia(): void {
    if (this.destroyed) {
      return;
    }
    const position = outputToSource(this.edit.clips, this.outputMs);
    if (!position) {
      this.requestDraw();
      return;
    }
    let displayMoved = false;
    for (const track of this.tracks) {
      const target = Math.max(0, (position.sourceMs - track.offsetMs) / 1000);
      if (Math.abs(track.element.currentTime - target) > SEEK_EPSILON_S) {
        track.element.currentTime = target;
        if (track.kind === "display") {
          displayMoved = true;
        }
      }
    }
    if (displayMoved) {
      this.waitForDisplayFrame();
    } else {
      this.requestDraw();
    }
  }

  private waitForDisplayFrame(): void {
    const { display } = this;
    if (!display.requestVideoFrameCallback) {
      return; // `seeked` paints.
    }
    if (this.frameCallbackHandle !== null && display.cancelVideoFrameCallback) {
      display.cancelVideoFrameCallback(this.frameCallbackHandle);
    }
    this.frameCallbackHandle = display.requestVideoFrameCallback(() => {
      this.frameCallbackHandle = null;
      this.requestDraw();
    });
  }

  private onDisplaySeeked(): void {
    if (this.playing) {
      return;
    }
    // Without frame callbacks this is the moment the frame is ready; with
    // them, painting once more here is harmless and covers a missed callback.
    this.requestDraw();
  }

  /** Paints at the current playhead on the next animation frame (coalesced). */
  private requestDraw(): void {
    if (this.destroyed || this.playing || this.drawHandle !== null) {
      return;
    }
    this.drawHandle = requestAnimationFrame(() => {
      this.drawHandle = null;
      const position = outputToSource(this.edit.clips, this.outputMs);
      this.paint(position?.sourceMs ?? 0);
    });
  }

  private paint(sourceMs: number): void {
    // Every frame is opaque (the compositor fills it first), so the canvas
    // needs no alpha channel: cheaper to composite into the page.
    const context = this.canvas.getContext("2d", { alpha: false });
    if (!context || this.canvas.width < 2) {
      return;
    }
    const { display, camera, backgroundImage } = this;
    const cameraInRange =
      camera !== null &&
      this.media.camera !== undefined &&
      camera.readyState >= HAVE_CURRENT_DATA &&
      sourceMs >= this.media.camera.offsetMs &&
      sourceMs - this.media.camera.offsetMs <= camera.duration * 1000;
    const backgroundReady =
      backgroundImage !== null &&
      backgroundImage.complete &&
      backgroundImage.naturalWidth > 0;
    const sources: FrameSources = {
      display: display.readyState >= HAVE_CURRENT_DATA ? display : null,
      displayWidth: display.videoWidth || this.media.display.width,
      displayHeight: display.videoHeight || this.media.display.height,
      camera: cameraInRange ? camera : null,
      cameraWidth: camera?.videoWidth,
      cameraHeight: camera?.videoHeight,
      backgroundImage: backgroundReady ? backgroundImage : null,
      backgroundWidth: backgroundImage?.naturalWidth,
      backgroundHeight: backgroundImage?.naturalHeight,
    };
    const layout = layoutFrame(
      this.edit.frame,
      this.canvas.width,
      this.canvas.height,
      this.media.display.width,
      this.media.display.height,
      this.media.capture
    );
    const state = frameStateAt(this.edit, this.sampler, sourceMs);
    const caption = this.edit.captions?.enabled
      ? (cueAt(this.captions, this.outputMs)?.text ?? null)
      : null;
    drawFrame(context, layout, this.edit, sources, state, caption);
  }
}

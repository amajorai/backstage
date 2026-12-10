// Playback engine of the video editor. Framework-free.
//
// The clock is OUTPUT time (the edited video). Each frame plans what the
// timeline shows there (`planFrame`) and what plays (`playback-plan.ts`),
// keeps the media elements at the matching media times (`player-media.ts`),
// and paints the canvas with the one compositor, so the preview is the
// export. A transition shows two clips at once, each on its own element;
// every sound segment (main-track clips, detached audio, audio items) plays
// on its own element at its own volume and fades.
//
// While paused or scrubbing, the canvas is repainted only once a seeked
// frame is decoded (`requestVideoFrameCallback` when present, `seeked`
// otherwise), so it never shows a stale frame.

import { type CaptionCue, captionFrameAt } from "@/studio/ai/captions";
import { layoutFrame, resolveOutputSize } from "@/studio/lib/compositor";
import type { CursorSampler } from "@/studio/lib/cursor";
import { timelineDuration } from "@/studio/lib/editing/frame";
import type { TimelineBounds } from "@/studio/lib/editing/media";
import { type SoundSegment, soundSegments } from "@/studio/lib/editing/sound";
import {
  drawPlannedFrame,
  type FramePlan,
  type Picture,
  type PlannedPicture,
  planFrame,
} from "@/studio/lib/frame-plan";
import { clamp } from "@/studio/lib/math";
import {
  PREROLL_MS,
  pictureVoices,
  soundVoices,
} from "@/studio/lib/playback-plan";
import {
  HAVE_CURRENT_DATA,
  MediaPool,
  mediaErrorMessage,
} from "@/studio/lib/player-media";
import {
  type PlayerCallbacks,
  PlayerCamera,
  type PlayerMedia,
  soundFiles,
  soundSourceIds,
} from "@/studio/lib/player-sources";
import { PRIMARY_MEDIA_ID, type VideoEdit } from "@/studio/types";

export type { PlayerCallbacks, PlayerMedia } from "@/studio/lib/player-sources";

type FrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export class VideoPlayer {
  private readonly canvas: HTMLCanvasElement;
  private readonly media: PlayerMedia;
  private readonly sampler: CursorSampler;
  private readonly callbacks: PlayerCallbacks;
  private readonly abort = new AbortController();
  private readonly bounds: TimelineBounds;
  private readonly soundIds: readonly string[];
  private readonly pictures: MediaPool;
  private readonly sounds: MediaPool;
  private readonly camera: PlayerCamera | null = null;
  private readonly frameCallbacks = new Map<FrameCallbackVideo, number>();
  private backgroundImage: HTMLImageElement | null = null;
  /** Caption lines in output time (from the transcript and the edit). */
  private captions: readonly CaptionCue[] = [];

  private edit: VideoEdit;
  private segments: SoundSegment[];
  private outputMs = 0;
  private playing = false;
  private clockStartOutput = 0;
  private clockStartPerf = 0;
  private loopHandle: number | null = null;
  private drawHandle: number | null = null;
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
    this.media = media;
    this.edit = edit;
    this.sampler = sampler;
    this.callbacks = callbacks;
    this.bounds = { primaryDurationMs: Math.max(0, media.display.durationMs) };
    this.soundIds = soundSourceIds(media);
    this.segments = this.soundsOf(edit);

    const { signal } = this.abort;
    let first = true;
    this.pictures = new MediaPool({
      host,
      files: new Map([
        [
          PRIMARY_MEDIA_ID,
          { url: media.displayUrl, offsetMs: media.display.offsetMs },
        ],
      ]),
      sound: false,
      onCreate: (element) => {
        if (first) {
          first = false;
          element.addEventListener(
            "loadeddata",
            () => {
              this.seekMedia();
              this.callbacks.onReady?.();
            },
            { signal }
          );
        }
        element.addEventListener(
          "error",
          () => this.callbacks.onError?.(mediaErrorMessage(element)),
          { signal }
        );
        element.addEventListener("seeked", () => this.onPictureSeeked(), {
          signal,
        });
      },
    });

    if (media.camera && media.cameraUrl) {
      this.camera = new PlayerCamera(host, media.camera, media.cameraUrl, {
        onSeeked: () => this.requestDraw(),
        onLoaded: () => this.seekMedia(),
        signal,
      });
    }
    this.sounds = new MediaPool({
      host,
      files: soundFiles(media),
      sound: true,
    });
    this.seekMedia();
  }

  get currentTime(): number {
    return this.outputMs;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get duration(): number {
    return timelineDuration(this.edit);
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

  /** Paints the current frame again, as when a caption font has loaded. */
  redraw(): void {
    this.requestDraw();
  }

  /** Call when the edit changes. Repaints at once, also while paused. */
  setEdit(edit: VideoEdit): void {
    if (edit === this.edit) {
      return;
    }
    const aspectChanged = edit.frame.aspect !== this.edit.frame.aspect;
    this.edit = edit;
    this.segments = this.soundsOf(edit);
    if (aspectChanged) {
      this.applySize();
    }
    this.outputMs = clamp(this.outputMs, 0, this.duration);
    if (this.playing) {
      // Clips may have moved under the playhead: re-anchor the clock.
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
    this.pauseAll();
    this.seekMedia();
  }

  /** Moves the playhead. While playing, playback continues from there. */
  seek(outputMs: number): void {
    const next = clamp(outputMs, 0, this.duration);
    this.outputMs = next;
    if (this.playing) {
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
    for (const [video, handle] of this.frameCallbacks) {
      video.cancelVideoFrameCallback?.(handle);
    }
    this.frameCallbacks.clear();
    this.abort.abort();
    this.pictures.destroy();
    this.camera?.destroy();
    this.sounds.destroy();
    if (this.backgroundImage) {
      this.backgroundImage.src = "";
      this.backgroundImage = null;
    }
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private soundsOf(edit: VideoEdit): SoundSegment[] {
    return soundSegments(edit, {
      primaryDurationMs: this.bounds.primaryDurationMs,
      primaryAudioMediaIds: this.soundIds,
    });
  }

  private plan(): FramePlan {
    return planFrame(this.edit, this.bounds, this.sampler, this.outputMs);
  }

  private pauseAll(): void {
    this.pictures.pauseAll();
    this.camera?.pause();
    this.sounds.pauseAll();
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
    const outputMs =
      this.clockStartOutput + (performance.now() - this.clockStartPerf);
    if (outputMs >= duration) {
      this.outputMs = duration;
      this.playing = false;
      this.pauseAll();
      this.seekMedia();
      this.callbacks.onTime?.(duration);
      this.callbacks.onEnded?.();
      return;
    }
    this.outputMs = outputMs;
    const plan = this.plan();
    this.syncMedia(plan, true);
    this.paint(plan);
    this.callbacks.onTime?.(outputMs);
    this.loopHandle = requestAnimationFrame(this.tick);
  };

  /**
   * Puts every element where `plan` needs it. Returns the picture elements
   * that seeked (paused only), whose new frame is not decoded yet.
   */
  private syncMedia(plan: FramePlan, playing: boolean): FrameCallbackVideo[] {
    const preroll = playing ? PREROLL_MS : 0;
    const moved = this.pictures.sync(
      pictureVoices(this.edit, this.bounds, plan.frame, preroll),
      playing
    );
    this.sounds.sync(
      soundVoices(this.segments, plan.frame.outputMs, preroll),
      playing
    );
    this.camera?.sync(plan, playing);
    return moved as FrameCallbackVideo[];
  }

  /** While paused: put every element on the frame of the playhead, then paint. */
  private seekMedia(): void {
    if (this.destroyed) {
      return;
    }
    const moved = this.syncMedia(this.plan(), false);
    const waiting = moved.filter((video) => video.requestVideoFrameCallback);
    if (waiting.length === 0) {
      // Without frame callbacks `seeked` paints.
      this.requestDraw();
      return;
    }
    for (const video of waiting) {
      this.waitForFrame(video);
    }
  }

  private waitForFrame(video: FrameCallbackVideo): void {
    const pending = this.frameCallbacks.get(video);
    if (pending !== undefined) {
      video.cancelVideoFrameCallback?.(pending);
    }
    const handle = video.requestVideoFrameCallback?.(() => {
      this.frameCallbacks.delete(video);
      this.requestDraw();
    });
    if (handle !== undefined) {
      this.frameCallbacks.set(video, handle);
    }
  }

  private onPictureSeeked(): void {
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
      this.paint(this.plan());
    });
  }

  private readonly pictureOf = (picture: PlannedPicture): Picture | null => {
    const element = this.pictures.elementFor(
      picture.mediaId,
      picture.key
    ) as HTMLVideoElement | null;
    if (!element || element.readyState < HAVE_CURRENT_DATA) {
      return null;
    }
    return {
      image: element,
      width: element.videoWidth || this.media.display.width,
      height: element.videoHeight || this.media.display.height,
    };
  };

  private paint(plan: FramePlan): void {
    // Every frame is opaque (the compositor fills it first), so the canvas
    // needs no alpha channel: cheaper to composite into the page.
    const context = this.canvas.getContext("2d", { alpha: false });
    if (!context || this.canvas.width < 2) {
      return;
    }
    const { backgroundImage } = this;
    const camera = this.camera?.element ?? null;
    const backgroundReady =
      backgroundImage?.complete && backgroundImage.naturalWidth > 0;
    const layout = layoutFrame(
      this.edit.frame,
      this.canvas.width,
      this.canvas.height,
      this.media.display.width,
      this.media.display.height,
      this.media.capture
    );
    const caption = this.edit.captions?.enabled
      ? captionFrameAt(this.captions, plan.frame.outputMs)
      : null;
    drawPlannedFrame(
      context,
      layout,
      this.edit,
      plan,
      {
        camera: this.camera?.pictureFor(plan) ?? null,
        cameraWidth: camera?.videoWidth,
        cameraHeight: camera?.videoHeight,
        backgroundImage: backgroundReady ? backgroundImage : null,
        backgroundWidth: backgroundImage?.naturalWidth,
        backgroundHeight: backgroundImage?.naturalHeight,
      },
      this.pictureOf,
      caption
    );
  }
}

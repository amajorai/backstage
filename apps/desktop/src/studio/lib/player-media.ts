// The player's media elements: hidden <video> and <audio> elements, one per
// lane and media file (see `playback-plan.ts`), kept at the playback clock.
// Framework-free; the player owns the clock and paints.

import { clamp } from "@/studio/lib/math";
import {
  assignLanes,
  type PlaybackVoice,
  voicesByMedia,
} from "@/studio/lib/playback-plan";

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
export const HAVE_CURRENT_DATA = 2;

export const mediaErrorMessage = (element: HTMLMediaElement): string => {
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

export const createMediaElement = (
  host: HTMLElement,
  tag: "video" | "audio",
  url: string
): HTMLMediaElement => {
  const element = document.createElement(tag);
  element.preload = "auto";
  if (tag === "video") {
    const video = element as HTMLVideoElement;
    video.playsInline = true;
    video.disablePictureInPicture = true;
  }
  hideElement(element);
  element.src = url;
  host.appendChild(element);
  return element;
};

/** Stops an element, frees its decoder and takes it out of the page. */
export const releaseElement = (element: HTMLMediaElement): void => {
  element.pause();
  element.removeAttribute("src");
  element.src = "";
  element.load();
  element.remove();
};

/** Element time of a source time; negative before the file starts. */
const elementTime = (sourceMs: number, offsetMs: number): number =>
  (sourceMs - offsetMs) / 1000;

const isInside = (element: HTMLMediaElement, target: number): boolean => {
  const length = Number.isFinite(element.duration)
    ? element.duration
    : Number.POSITIVE_INFINITY;
  return target >= 0 && target <= length;
};

/**
 * Keeps one element at the clock while playing: a drift above 80 ms seeks, a
 * small one nudges `playbackRate`. `entered` forces a seek (the element just
 * took on this voice). Outside its file the element pauses.
 */
export const followClock = (
  element: HTMLMediaElement,
  target: number,
  speed: number,
  entered: boolean
): void => {
  if (!isInside(element, target)) {
    if (!element.paused) {
      element.pause();
    }
    return;
  }
  if (element.readyState < HAVE_CURRENT_DATA && !entered) {
    return;
  }
  const drift = element.currentTime - target;
  if (entered || Math.abs(drift) > HARD_DRIFT_S) {
    if (!element.seeking || entered) {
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
};

/** Pauses an element on `target` (clamped to its start). True when it seeked. */
export const holdAt = (element: HTMLMediaElement, target: number): boolean => {
  if (!element.paused) {
    element.pause();
  }
  const time = Math.max(0, target);
  if (Math.abs(element.currentTime - time) <= SEEK_EPSILON_S) {
    return false;
  }
  element.currentTime = time;
  return true;
};

/** A media file the pool can play: where it is and when it starts in source time. */
export interface MediaFile {
  url: string;
  offsetMs: number;
}

interface Lane {
  element: HTMLMediaElement;
  /** The voice the element plays, or null when it is free. */
  key: string | null;
}

export interface PoolOptions {
  host: HTMLElement;
  /** Files by media id; a voice of another media plays nowhere. */
  files: ReadonlyMap<string, MediaFile>;
  /** Sound elements play their voice's volume; picture elements stay muted. */
  sound: boolean;
  /** Called for each element as it is created. */
  onCreate?: (element: HTMLMediaElement, mediaId: string) => void;
}

/**
 * Elements for one kind of voice (pictures or sounds), by media file and
 * lane. Lane 0 of every file exists from the start; more are made when two
 * voices of one file play at once.
 */
export class MediaPool {
  private readonly options: PoolOptions;
  private readonly lanes = new Map<string, Lane[]>();
  private readonly assigned = new Map<string, Map<string, number>>();

  constructor(options: PoolOptions) {
    this.options = options;
    for (const mediaId of options.files.keys()) {
      this.lane(mediaId, 0);
    }
  }

  /** Every element, in the order they were made. */
  get elements(): HTMLMediaElement[] {
    return [...this.lanes.values()].flatMap((lanes) =>
      lanes.map((lane) => lane.element)
    );
  }

  /** The element playing `key` of `mediaId`, or null. */
  elementFor(mediaId: string, key: string): HTMLMediaElement | null {
    const lane = this.assigned.get(mediaId)?.get(key);
    if (lane === undefined) {
      return null;
    }
    return this.lanes.get(mediaId)?.[lane]?.element ?? null;
  }

  /**
   * Puts every voice on an element and the rest to rest. While `playing`,
   * running voices follow the clock; otherwise every element is paused on
   * its frame. Returns the elements that seeked while paused.
   */
  sync(voices: readonly PlaybackVoice[], playing: boolean): HTMLMediaElement[] {
    const moved: HTMLMediaElement[] = [];
    const busy = new Set<Lane>();
    const groups = voicesByMedia(voices);
    for (const [mediaId, group] of groups) {
      const file = this.options.files.get(mediaId);
      if (!file) {
        continue;
      }
      const lanes = assignLanes(
        this.assigned.get(mediaId) ?? new Map(),
        group.map((voice) => voice.key)
      );
      this.assigned.set(mediaId, lanes);
      for (const voice of group) {
        const lane = this.lane(mediaId, lanes.get(voice.key) ?? 0);
        busy.add(lane);
        if (this.play(lane, voice, file, playing)) {
          moved.push(lane.element);
        }
      }
    }
    for (const [mediaId, lanes] of this.lanes) {
      if (!groups.has(mediaId)) {
        this.assigned.delete(mediaId);
      }
      for (const lane of lanes) {
        if (!busy.has(lane)) {
          this.rest(lane);
        }
      }
    }
    return moved;
  }

  pauseAll(): void {
    for (const element of this.elements) {
      element.pause();
    }
  }

  destroy(): void {
    for (const element of this.elements) {
      releaseElement(element);
    }
    this.lanes.clear();
    this.assigned.clear();
  }

  private lane(mediaId: string, index: number): Lane {
    let lanes = this.lanes.get(mediaId);
    if (!lanes) {
      lanes = [];
      this.lanes.set(mediaId, lanes);
    }
    const file = this.options.files.get(mediaId);
    while (lanes.length <= index && file) {
      const element = createMediaElement(
        this.options.host,
        this.options.sound ? "audio" : "video",
        file.url
      );
      element.muted = true;
      lanes.push({ element, key: null });
      this.options.onCreate?.(element, mediaId);
    }
    return lanes[index];
  }

  private play(
    lane: Lane,
    voice: PlaybackVoice,
    file: MediaFile,
    playing: boolean
  ): boolean {
    const { element } = lane;
    const entered = lane.key !== voice.key;
    lane.key = voice.key;
    if (this.options.sound) {
      element.volume = clamp(voice.volume, 0, 1);
      element.muted = voice.volume <= 0;
    }
    const target = elementTime(voice.sourceMs, file.offsetMs);
    if (playing && voice.running) {
      followClock(element, target, voice.speed, entered);
      return false;
    }
    if (playing && !entered && element.seeking) {
      return false;
    }
    return holdAt(element, target);
  }

  private rest(lane: Lane): void {
    lane.key = null;
    if (!lane.element.paused) {
      lane.element.pause();
    }
    if (this.options.sound) {
      lane.element.muted = true;
    }
  }
}

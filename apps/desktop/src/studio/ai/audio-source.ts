// Which audio of a project carries the speech, and decoding it to the
// 16 kHz mono PCM every local model reads.

import type { SpeechSourceKind, StudioSources } from "@/studio/types";

export const MODEL_SAMPLE_RATE = 16_000;

export interface SpeechTrack {
  kind: SpeechSourceKind;
  /** File name inside the project folder (or an absolute path). */
  path: string;
  /** Source time of the first sample (ms). */
  offsetMs: number;
  durationMs: number;
}

/** 16 kHz mono samples of one track, and where they sit in source time. */
export interface PcmAudio {
  samples: Float32Array;
  sampleRate: number;
  offsetMs: number;
}

/**
 * The track to listen to for speech: the microphone, else the screen
 * recording's own sound (an imported video), else the system audio.
 */
export const speechTrackOf = (sources: StudioSources): SpeechTrack | null => {
  if (sources.microphone) {
    return { kind: "microphone", ...sources.microphone };
  }
  if (sources.display.hasAudio) {
    return {
      kind: "display",
      path: sources.display.path,
      offsetMs: sources.display.offsetMs,
      durationMs: sources.display.durationMs,
    };
  }
  if (sources.systemAudio) {
    return { kind: "systemAudio", ...sources.systemAudio };
  }
  return null;
};

/** Averages the channels into one. */
export const mixToMono = (channels: readonly Float32Array[]): Float32Array => {
  if (channels.length === 0) {
    return new Float32Array(0);
  }
  if (channels.length === 1) {
    return channels[0];
  }
  const length = Math.min(...channels.map((channel) => channel.length));
  const mono = new Float32Array(length);
  for (const channel of channels) {
    for (let index = 0; index < length; index++) {
      mono[index] += channel[index];
    }
  }
  const scale = 1 / channels.length;
  for (let index = 0; index < length; index++) {
    mono[index] *= scale;
  }
  return mono;
};

/**
 * Fetches a media file (audio, or a video with sound) and decodes it to
 * 16 kHz mono. The browser's decoder resamples, so any format the webview
 * plays works.
 */
export const decodeToPcm = async (
  url: string,
  offsetMs: number,
  signal?: AbortSignal
): Promise<PcmAudio> => {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`The audio could not be read (${response.status})`);
  }
  const bytes = await response.arrayBuffer();
  // The length is a placeholder: decodeAudioData only uses the sample rate.
  const context = new OfflineAudioContext(1, 1, MODEL_SAMPLE_RATE);
  let decoded: AudioBuffer;
  try {
    decoded = await context.decodeAudioData(bytes);
  } catch {
    throw new Error("This recording's sound could not be decoded");
  }
  const channels: Float32Array[] = [];
  for (let index = 0; index < decoded.numberOfChannels; index++) {
    channels.push(decoded.getChannelData(index));
  }
  return {
    samples: mixToMono(channels),
    sampleRate: decoded.sampleRate,
    offsetMs,
  };
};

/** Duration of PCM audio in ms. */
export const pcmDurationMs = (audio: PcmAudio): number =>
  (audio.samples.length / audio.sampleRate) * 1000;

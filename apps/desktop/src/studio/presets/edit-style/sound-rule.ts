// The voice of an edit as loud as a style wants it: one volume for the track
// with the speech, the other sounds stay as they are. The app has no limiter,
// so the voice is turned up only as far as its loudest moment allows. Pure.

import type { Loudness } from "@/studio/presets/edit-style/loudness";
import type { SoundRule } from "@/studio/presets/edit-style/types";
import { MAX_VOLUME, type VideoEdit } from "@/studio/types";

/** The voice of the recording, measured at full volume. */
export interface VoiceLoudness extends Loudness {
  /** The volume in `edit.audio` that sets this track. */
  volume: "microphoneGain" | "systemGain";
}

/** Room left above the loudest moment, so it does not crackle. */
const HIGHEST_PEAK = 0.84;
/** Nobody hears a smaller step. */
const TOLERANCE_LU = 1.5;

const toGain = (decibels: number): number => 10 ** (decibels / 20);

const toDecibels = (gain: number): number => 20 * Math.log10(gain);

const roundGain = (gain: number): number => Math.round(gain * 100) / 100;

/** The loudest this voice goes; a voice that is louder by itself stays. */
const highestGain = ({ peak }: VoiceLoudness): number =>
  Math.min(MAX_VOLUME, Math.max(1, peak > 0 ? HIGHEST_PEAK / peak : 1));

export const voiceGain = (rule: SoundRule, voice: VoiceLoudness): number =>
  roundGain(Math.min(toGain(rule.loudness - voice.lufs), highestGain(voice)));

export const applySoundRule = (
  edit: VideoEdit,
  rule: SoundRule,
  voice: VoiceLoudness | null
): VideoEdit =>
  voice
    ? {
        ...edit,
        audio: { ...edit.audio, [voice.volume]: voiceGain(rule, voice) },
      }
    : edit;

export interface VoiceState {
  /** LUFS; null when no voice can be heard. */
  loudness: number | null;
  matches: boolean;
  /** Turned up as far as it goes, and still quieter than the style. */
  atLimit: boolean;
}

/** How loud the voice of the edit is against the style. */
export const voiceStateOf = (
  { audio }: VideoEdit,
  rule: SoundRule,
  voice: VoiceLoudness | null
): VoiceState => {
  const gain = voice && !audio.muted ? audio[voice.volume] : 0;
  if (!voice || gain <= 0) {
    return { loudness: null, matches: false, atLimit: false };
  }
  const loudness = voice.lufs + toDecibels(gain);
  const matches = Math.abs(loudness - rule.loudness) <= TOLERANCE_LU;
  return {
    loudness,
    matches,
    atLimit:
      !matches &&
      loudness < rule.loudness &&
      gain >= roundGain(highestGain(voice)),
  };
};

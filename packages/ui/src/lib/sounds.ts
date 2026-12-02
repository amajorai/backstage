// The UI sounds of the desktop app and the website, played by Cuelume
// (https://cuelume.dev): cues synthesized live with Web Audio, no audio files.
// Each app passes its own "are sounds on" switch and may add cues only it
// uses; the shared ones are defined once here.

import { type PlayOptions, play, type SoundName, setEnabled } from "cuelume";

export type PlaySound = () => void;

/** One of our sounds: the Cuelume cue it plays and how. */
export interface Cue {
  options?: PlayOptions;
  sound: SoundName;
}

const SHARED_CUES = {
  click: { sound: "tap" },
  success: { sound: "success" },
  error: { sound: "error" },
  dialogOpen: { sound: "open" },
  dialogClose: { sound: "close" },
  switchOn: { sound: "toggle" },
  switchOff: { sound: "toggle", options: { direction: "back" } },
  download: { sound: "ready", options: { emphasis: "strong" } },
} satisfies Record<string, Cue>;

export type SharedSoundName = keyof typeof SHARED_CUES;

/**
 * `play` runs only while `isEnabled()` says sounds are on, checked per call.
 * Cuelume's own switch follows it, so turning sounds off also silences a cue
 * that is still ringing.
 */
export const guardSound =
  (isEnabled: () => boolean, playCue: PlaySound): PlaySound =>
  () => {
    const on = isEnabled();
    setEnabled(on);
    if (on) {
      playCue();
    }
  };

/**
 * The shared sounds plus the app's own `extra` ones, each muted while
 * `isEnabled()` is false. Nothing plays (and no audio context is made) until
 * a sound is called.
 */
export const createSounds = <Extra extends string = never>(
  isEnabled: () => boolean,
  extra?: Record<Extra, Cue>
): Record<SharedSoundName | Extra, PlaySound> => {
  const cues: Record<string, Cue> = { ...SHARED_CUES, ...extra };
  const sounds: Record<string, PlaySound> = {};
  for (const [name, cue] of Object.entries(cues)) {
    sounds[name] = guardSound(isEnabled, () => play(cue.sound, cue.options));
  }
  return sounds as Record<SharedSoundName | Extra, PlaySound>;
};

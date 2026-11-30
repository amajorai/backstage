// The UI sounds of the desktop app and the website. Each app passes its own
// "are sounds on" switch and may add sounds only it uses; the shared ones are
// defined once here.

import { defineSound, type SoundDefinition } from "@web-kits/audio";

export type PlaySound = () => void;

const SHARED_SOUNDS = {
  click: {
    source: { type: "sine", frequency: { start: 800, end: 500 } },
    envelope: { decay: 0.04 },
    gain: 0.18,
  },
  success: {
    layers: [
      {
        source: { type: "sine", frequency: 523 },
        envelope: { attack: 0.005, decay: 0.18, sustain: 0 },
        gain: 0.22,
      },
      {
        source: { type: "sine", frequency: 784 },
        envelope: { attack: 0.005, decay: 0.18, sustain: 0 },
        gain: 0.18,
        delay: 0.12,
      },
    ],
  },
  error: {
    source: { type: "sine", frequency: { start: 220, end: 80 } },
    envelope: { decay: 0.15 },
    gain: 0.22,
  },
  dialogOpen: {
    source: { type: "sine", frequency: { start: 350, end: 550 } },
    envelope: { attack: 0.02, decay: 0.12 },
    gain: 0.14,
  },
  dialogClose: {
    source: { type: "sine", frequency: { start: 500, end: 320 } },
    envelope: { decay: 0.09 },
    gain: 0.12,
  },
  switchOn: {
    source: { type: "sine", frequency: { start: 900, end: 1300 } },
    envelope: { decay: 0.05 },
    gain: 0.16,
  },
  switchOff: {
    source: { type: "sine", frequency: { start: 700, end: 500 } },
    envelope: { decay: 0.05 },
    gain: 0.14,
  },
  download: {
    layers: [
      {
        source: { type: "sine", frequency: { start: 420, end: 160 } },
        envelope: { decay: 0.07 },
        gain: 0.28,
      },
      {
        source: { type: "triangle", frequency: { start: 600, end: 220 } },
        envelope: { decay: 0.09 },
        gain: 0.14,
      },
    ],
  },
} satisfies Record<string, SoundDefinition>;

export type SharedSoundName = keyof typeof SHARED_SOUNDS;

/** `play` runs only while `isEnabled()` says sounds are on, checked per call. */
export const guardSound =
  (isEnabled: () => boolean, play: PlaySound): PlaySound =>
  () => {
    if (isEnabled()) {
      play();
    }
  };

/**
 * The shared sounds plus the app's own `extra` ones, each muted while
 * `isEnabled()` is false. Nothing plays (and no audio context is made) until
 * a sound is called.
 */
export const createSounds = <Extra extends string = never>(
  isEnabled: () => boolean,
  extra?: Record<Extra, SoundDefinition>
): Record<SharedSoundName | Extra, PlaySound> => {
  const definitions: Record<string, SoundDefinition> = {
    ...SHARED_SOUNDS,
    ...extra,
  };
  const sounds: Record<string, PlaySound> = {};
  for (const [name, definition] of Object.entries(definitions)) {
    sounds[name] = guardSound(isEnabled, defineSound(definition));
  }
  return sounds as Record<SharedSoundName | Extra, PlaySound>;
};

import { createSounds, type PlaySound } from "@repo/ui/sounds";
import { getSoundsEnabled } from "./sounds-prefs";

const sounds = createSounds(getSoundsEnabled);

/**
 * The first sound starts the browser's audio, which can hold a phone up for
 * half a second. So a sound comes just after the press it answers, and what
 * the press changes on the page is not kept waiting for it.
 */
const justAfter =
  (play: PlaySound): PlaySound =>
  () => {
    setTimeout(play, 0);
  };

export const click = justAfter(sounds.click);
export const success = justAfter(sounds.success);
export const error = justAfter(sounds.error);
export const dialogOpen = justAfter(sounds.dialogOpen);
export const dialogClose = justAfter(sounds.dialogClose);
export const switchOn = justAfter(sounds.switchOn);
export const switchOff = justAfter(sounds.switchOff);
export const download = justAfter(sounds.download);

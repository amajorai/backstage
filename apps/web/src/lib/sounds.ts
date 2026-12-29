import type { PlaySound, SharedSoundName } from "@repo/ui/sounds";
import { afterPress } from "./after-press";
import { getSoundsEnabled } from "./sounds-prefs";
import { whenIdle } from "./use-on-demand";

type Sounds = Record<SharedSoundName, PlaySound>;

let loading: Promise<Sounds> | undefined;

/** The code that makes the sounds, fetched once and kept. */
function loadSounds(): Promise<Sounds> {
  loading ??= import("@repo/ui/sounds").then(
    ({ createSounds }) => createSounds(getSoundsEnabled),
    (error: unknown) => {
      // The next sound may try again, for example after the network returns.
      loading = undefined;
      throw error;
    }
  );
  return loading;
}

// No page needs its sounds to show, so they come once it has gone quiet. A
// press before that fetches them itself.
if (typeof window !== "undefined") {
  whenIdle(() => {
    loadSounds().catch(() => undefined);
  });
}

/**
 * The first sound starts the browser's audio, which can hold a phone up for
 * half a second. So a sound comes just after the press it answers, and what
 * the press changes on the page is not kept waiting for it.
 */
const sound =
  (name: SharedSoundName): PlaySound =>
  () => {
    afterPress(() => {
      // A page whose sounds did not arrive works the same, in silence.
      loadSounds().then(
        (sounds) => sounds[name](),
        () => undefined
      );
    });
  };

export const click = sound("click");
export const success = sound("success");
export const error = sound("error");
export const dialogOpen = sound("dialogOpen");
export const dialogClose = sound("dialogClose");
export const switchOn = sound("switchOn");
export const switchOff = sound("switchOff");
export const download = sound("download");

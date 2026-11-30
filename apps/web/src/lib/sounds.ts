import { createSounds } from "@repo/ui/sounds";
import { getSoundsEnabled } from "./sounds-prefs";

export const {
  click,
  success,
  error,
  dialogOpen,
  dialogClose,
  switchOn,
  switchOff,
  download,
} = createSounds(getSoundsEnabled);

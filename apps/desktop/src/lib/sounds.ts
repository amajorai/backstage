import { createSounds } from "@repo/ui/sounds";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

export const {
  click,
  success,
  error,
  dialogOpen,
  dialogClose,
  switchOn,
  switchOff,
  download,
  delete_,
  select,
  hover,
} = createSounds(() => useAppSettingsStore.getState().soundsEnabled, {
  delete_: {
    source: { type: "sine", frequency: { start: 300, end: 120 } },
    envelope: { decay: 0.12 },
    gain: 0.2,
  },
  select: {
    source: { type: "sine", frequency: { start: 600, end: 750 } },
    envelope: { decay: 0.03 },
    gain: 0.12,
  },
  hover: {
    source: { type: "sine", frequency: 1200 },
    envelope: { decay: 0.02 },
    gain: 0.06,
  },
});

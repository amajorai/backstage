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
  delete_: { sound: "warning" },
  select: { sound: "select" },
  // Hover was the quietest sound; it stays a soft, short tap.
  hover: { sound: "tap", options: { emphasis: "subtle", volume: 0.35 } },
});

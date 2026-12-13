import { Toaster as DingToaster } from "@yusufceng1z/ding-react";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

/**
 * The app's one toast tray (Ding), at the bottom centre. It follows the
 * app's theme setting; the look is set in index.css under "Toasts".
 */
export function Toaster() {
  const theme = useAppSettingsStore((s) => s.theme);
  return <DingToaster position="bottom-center" theme={theme} />;
}

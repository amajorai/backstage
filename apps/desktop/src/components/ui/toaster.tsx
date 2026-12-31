import { Toaster as DingToaster } from "@yusufceng1z/ding-react";
import type { CSSProperties } from "react";
import { useToastPlace } from "@/components/ui/use-toast-place";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

/**
 * The app's one toast tray (Ding), at the bottom centre, or clear of the
 * dialog that is open (toast-place.ts). It follows the app's theme setting;
 * the look is set in index.css under "Toasts".
 */
export function Toaster() {
  const theme = useAppSettingsStore((s) => s.theme);
  const { low, position, strip } = useToastPlace();
  return (
    // An open dialog hides the rest of the app from screen readers, except
    // what is marked with `aria-live`. "off" adds no announcement of its own:
    // the status and alert lines inside the tray make them.
    <div
      aria-live="off"
      className="bs-toasts"
      data-low={low || undefined}
      data-strip={strip === null ? undefined : ""}
      style={
        strip === null
          ? undefined
          : ({ "--bs-toast-strip": `${strip}px` } as CSSProperties)
      }
    >
      <DingToaster position={position} theme={theme} />
    </div>
  );
}

import { useAppSettingsStore } from "@/stores/use-app-settings-store";

/** Whether the app shows its dark colours now. */
export function useIsDark(): boolean {
  const theme = useAppSettingsStore((s) => s.theme);
  return (
    theme === "dark" ||
    (theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches)
  );
}

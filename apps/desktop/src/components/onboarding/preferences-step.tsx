// The first choices: theme, sounds and what happens at startup.
import { Switch } from "@repo/ui/switch";
import { Monitor, Moon, Sun } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { click as playClick } from "@/lib/sounds";
import {
  type AppTheme,
  useAppSettingsStore,
} from "@/stores/use-app-settings-store";

export function PreferencesStep() {
  const { theme, setTheme } = useAppSettingsStore();

  const themes: { value: AppTheme; label: string; icon: React.ReactNode }[] = [
    { value: "light", label: "Light", icon: <Sun className="size-4" /> },
    { value: "dark", label: "Dark", icon: <Moon className="size-4" /> },
    { value: "system", label: "System", icon: <Monitor className="size-4" /> },
  ];

  return (
    <div className="flex w-full flex-col gap-6">
      <div style={{ animation: "fade-slide-up 0.38s ease-out 120ms both" }}>
        <p className="mb-3 font-medium text-muted-foreground text-xs">
          Appearance
        </p>
        <div className="flex gap-2">
          {themes.map((t) => (
            <button
              className={`flex flex-1 flex-col items-center gap-2 rounded-lg border py-4 text-sm transition-colors ${
                theme === t.value
                  ? "border-foreground bg-muted text-foreground"
                  : "border-border text-muted-foreground hover:border-foreground/40"
              }`}
              key={t.value}
              onClick={() => {
                playClick();
                setTheme(t.value);
              }}
              type="button"
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function StartupStep() {
  const {
    persistTabs,
    setPersistTabs,
    rememberWindowBounds,
    setRememberWindowBounds,
  } = useAppSettingsStore();
  const [launchAtStartup, setLaunchAtStartupState] = useState<boolean | null>(
    null
  );

  useEffect(() => {
    import("@tauri-apps/plugin-autostart").then(({ isEnabled }) => {
      isEnabled()
        .then((v) => setLaunchAtStartupState(v))
        .catch(() => setLaunchAtStartupState(false));
    });
  }, []);

  const handleLaunchAtStartup = useCallback(async (enabled: boolean) => {
    try {
      const { enable, disable } = await import("@tauri-apps/plugin-autostart");
      if (enabled) {
        await enable();
      } else {
        await disable();
      }
      setLaunchAtStartupState(enabled);
    } catch {
      // Not allowed on this computer: the switch stays as it was
    }
  }, []);

  const items = [
    {
      title: "Launch at startup",
      desc: "Open Backstage automatically when you log in to your computer",
      checked: launchAtStartup ?? false,
      disabled: launchAtStartup === null,
      onCheckedChange: handleLaunchAtStartup,
      delay: "120ms",
    },
    {
      title: "Restore tabs on startup",
      desc: "Re-open your last open projects when launching the app",
      checked: persistTabs,
      disabled: false,
      onCheckedChange: setPersistTabs,
      delay: "200ms",
    },
    {
      title: "Remember window position & size",
      desc: "Save and restore window position and size between sessions",
      checked: rememberWindowBounds,
      disabled: false,
      onCheckedChange: setRememberWindowBounds,
      delay: "280ms",
    },
  ];

  return (
    <div className="flex w-full flex-col gap-2">
      {items.map((item) => (
        <div
          className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3"
          key={item.title}
          style={{
            animation: `fade-slide-up 0.38s ease-out ${item.delay} both`,
          }}
        >
          <div className="flex-1 pr-4">
            <p className="font-medium text-sm">{item.title}</p>
            <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
              {item.desc}
            </p>
          </div>
          <Switch
            checked={item.checked}
            disabled={item.disabled}
            onCheckedChange={item.onCheckedChange}
          />
        </div>
      ))}
    </div>
  );
}

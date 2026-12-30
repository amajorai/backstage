// Appearance: theme, accent and seasonal looks.
import { Button } from "@repo/ui/button";
import { Frame, FrameHeader, FramePanel } from "@repo/ui/frame";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { Switch } from "@repo/ui/switch";
import { toast } from "@yusufceng1z/ding-react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SettingRow } from "@/components/settings/setting-row";
import { TimeZoneSetting } from "@/components/settings/time-zone-setting";
import {
  getSeasonDisplayEmoji,
  SEASONS,
  type SeasonalTheme,
} from "@/components/snow-flakes";
import {
  click as playClick,
  switchOff as playSwitchOff,
  switchOn as playSwitchOn,
} from "@/lib/sounds";
import {
  type AppTheme,
  useAppSettingsStore,
} from "@/stores/use-app-settings-store";

export function AppearanceSettings() {
  const {
    seasonalEffectsEnabled,
    setSeasonalEffectsEnabled,
    theme,
    setTheme,
    persistTabs,
    setPersistTabs,
    rememberWindowBounds,
    setRememberWindowBounds,
    previewSeasonTheme,
    setPreviewSeasonTheme,
  } = useAppSettingsStore();

  const [selectedPreviewSeason, setSelectedPreviewSeason] =
    useState<SeasonalTheme>("christmas");

  const selectedSeasonConfig = SEASONS.find(
    (s) => s.id === selectedPreviewSeason
  );

  const [previewTimer, setPreviewTimer] = useState<ReturnType<
    typeof setTimeout
  > | null>(null);

  const handlePreviewSeason = useCallback(() => {
    if (previewTimer) {
      clearTimeout(previewTimer);
    }
    setPreviewSeasonTheme(selectedPreviewSeason);
    const t = setTimeout(() => {
      setPreviewSeasonTheme(null);
      setPreviewTimer(null);
    }, 5000);
    setPreviewTimer(t);
  }, [previewTimer, setPreviewSeasonTheme, selectedPreviewSeason]);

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
      toast.error("Failed to update launch at startup");
    }
  }, []);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <SettingRow
          description="Open Backstage automatically when you log in to your computer."
          title="Launch at startup"
        >
          <Switch
            checked={launchAtStartup ?? false}
            disabled={launchAtStartup === null}
            onCheckedChange={(v) => {
              v ? playSwitchOn() : playSwitchOff();
              handleLaunchAtStartup(v);
            }}
          />
        </SettingRow>
        <SettingRow
          description="Reopen your last open projects when launching the app."
          title="Restore tabs on startup"
        >
          <Switch
            checked={persistTabs}
            onCheckedChange={(v) => {
              v ? playSwitchOn() : playSwitchOff();
              setPersistTabs(v);
            }}
          />
        </SettingRow>
        <SettingRow
          description="Save and restore window position and size between sessions."
          title="Remember window position & size"
        >
          <Switch
            checked={rememberWindowBounds}
            onCheckedChange={(v) => {
              v ? playSwitchOn() : playSwitchOff();
              setRememberWindowBounds(v);
            }}
          />
        </SettingRow>
        <TimeZoneSetting />
      </div>
      <p className="pl-2 font-medium text-muted-foreground text-xs">
        Appearance
      </p>
      <SettingRow title="Theme">
        <Select
          onValueChange={(val) => setTheme(val as AppTheme)}
          value={theme}
        >
          <SelectTrigger
            className="w-32 border-none bg-transparent shadow-none focus:bg-transparent dark:bg-transparent"
            size="sm"
          >
            <SelectValue>
              {theme === "light" && (
                <>
                  <Sun className="size-4" />
                  Light
                </>
              )}
              {theme === "dark" && (
                <>
                  <Moon className="size-4" />
                  Dark
                </>
              )}
              {theme === "system" && (
                <>
                  <Monitor className="size-4" />
                  System
                </>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="light">
              <Sun className="size-4" />
              Light
            </SelectItem>
            <SelectItem value="dark">
              <Moon className="size-4" />
              Dark
            </SelectItem>
            <SelectItem value="system">
              <Monitor className="size-4" />
              System
            </SelectItem>
          </SelectContent>
        </Select>
      </SettingRow>
      <Frame>
        <FrameHeader className="px-4 py-3">
          <div className="flex items-center justify-between">
            <div className="flex-1 pr-4">
              <p className="font-medium text-sm">Seasonal Effects</p>
              <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                Show festive effects in the title bar during special dates.
              </p>
            </div>
            <Switch
              checked={seasonalEffectsEnabled}
              onCheckedChange={(v) => {
                v ? playSwitchOn() : playSwitchOff();
                setSeasonalEffectsEnabled(v);
              }}
            />
          </div>
        </FrameHeader>
        <FramePanel className="px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <Select
                onValueChange={(v) =>
                  setSelectedPreviewSeason(v as SeasonalTheme)
                }
                value={selectedPreviewSeason}
              >
                <SelectTrigger
                  className="w-full border-none bg-transparent shadow-none focus:bg-transparent dark:bg-transparent"
                  size="sm"
                >
                  <SelectValue>
                    {selectedSeasonConfig &&
                      `${getSeasonDisplayEmoji(selectedSeasonConfig)} ${selectedSeasonConfig.label}`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {SEASONS.map((season) => (
                    <SelectItem key={season.id} value={season.id}>
                      {getSeasonDisplayEmoji(season)} {season.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              disabled={!!previewSeasonTheme}
              onClick={() => {
                playClick();
                handlePreviewSeason();
              }}
              size="sm"
              variant="secondary"
            >
              {previewSeasonTheme ? "Previewing…" : "Preview"}
            </Button>
          </div>
        </FramePanel>
      </Frame>
    </div>
  );
}

// General: explore, onboarding, sounds and privacy.
import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { Switch } from "@repo/ui/switch";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "@yusufceng1z/ding-react";
import { Check, ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { BillingSettings } from "@/components/settings/billing-settings";
import { SettingRow } from "@/components/settings/setting-row";
import { YoutubeAccountSettings } from "@/components/settings/youtube-account-settings";
import { Skeleton } from "@/components/shared/loading-skeleton";
import { isComposing } from "@/lib/shortcut-match";
import {
  click as playClick,
  delete_ as playDelete,
  success as playSuccess,
  switchOff as playSwitchOff,
  switchOn as playSwitchOn,
} from "@/lib/sounds";
import {
  getYoutubeApiKey,
  removeYoutubeApiKey,
  setYoutubeApiKey,
} from "@/lib/youtube-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

export function ExploreSettings() {
  const [youtubeKey, setYoutubeKey] = useState("");
  const [hasYoutubeKey, setHasYoutubeKey] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    getYoutubeApiKey()
      .then((key) => {
        setHasYoutubeKey(!!key);
        setYoutubeKey("");
      })
      .finally(() => setIsLoading(false));
  }, []);

  const handleSave = useCallback(async () => {
    if (!youtubeKey.trim()) {
      toast.error("Please enter an API key");
      return;
    }
    try {
      await setYoutubeApiKey(youtubeKey.trim());
      setHasYoutubeKey(true);
      setYoutubeKey("");
      toast.success("API key saved securely");
    } catch {
      toast.error("Failed to save API key");
    }
  }, [youtubeKey]);

  const handleRemove = useCallback(async () => {
    try {
      await removeYoutubeApiKey();
      setHasYoutubeKey(false);
      toast.success("API key removed");
    } catch {
      toast.error("Failed to remove API key");
    }
  }, []);

  const content = (
    <div className="space-y-6">
      <YoutubeAccountSettings />
      <div className="space-y-4">
        <p className="mb-3 pl-2 font-medium text-muted-foreground text-xs">
          API Keys
        </p>
        <div>
          <SettingRow
            description="Required for the Discovery page."
            icon={<BrandLogo name="youtube" />}
            title="YouTube"
          >
            {hasYoutubeKey ? (
              <Button
                onClick={() => {
                  playDelete();
                  handleRemove();
                }}
                size="sm"
                variant="destructive"
              >
                <Trash2 className="mr-2 size-4" />
                Remove
              </Button>
            ) : (
              <div className="flex items-center gap-2">
                <Input
                  className="w-64"
                  id="youtube-api-key"
                  onChange={(e) => setYoutubeKey(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isComposing(e)) {
                      handleSave();
                    }
                  }}
                  placeholder="Enter your API key"
                  type="password"
                  value={youtubeKey}
                />
                {youtubeKey.trim().length > 0 && (
                  <Button
                    className="size-8 text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      playSuccess();
                      handleSave();
                    }}
                    size="icon"
                    variant="ghost"
                  >
                    <Check className="size-4" />
                  </Button>
                )}
              </div>
            )}
          </SettingRow>
          <button
            className="mt-1.5 inline-flex items-center gap-1 pl-4 text-muted-foreground text-xs hover:text-foreground hover:underline"
            onClick={() => {
              playClick();
              openUrl(
                "https://console.cloud.google.com/apis/library/youtube.googleapis.com"
              );
            }}
            type="button"
          >
            <ExternalLink className="size-3" />
            Enable YouTube Data API v3 in Google Cloud Console
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <Skeleton label="Loading YouTube settings" loading={isLoading}>
      {content}
    </Skeleton>
  );
}

function OnboardingSettings() {
  const setOnboardingCompleted = useAppSettingsStore(
    (s) => s.setOnboardingCompleted
  );

  return (
    <div className="space-y-4">
      <p className="pl-2 font-medium text-muted-foreground text-xs">
        Onboarding
      </p>
      <div>
        <SettingRow
          description="Replay the getting-started tour to rediscover features."
          title="Reset onboarding"
        >
          <Button
            onClick={() => {
              playClick();
              setOnboardingCompleted(false);
            }}
            size="sm"
            variant="secondary"
          >
            <RefreshCw className="mr-1.5 size-3.5" />
            Reset
          </Button>
        </SettingRow>
      </div>
    </div>
  );
}

function SoundsSettings() {
  const { soundsEnabled, setSoundsEnabled } = useAppSettingsStore();
  return (
    <div className="space-y-4">
      <p className="pl-2 font-medium text-muted-foreground text-xs">Sound</p>
      <div className="space-y-2">
        <SettingRow
          description="Play sounds for clicks, dialogs, switches, and other interactions."
          title="Sound Effects"
        >
          <Switch
            checked={soundsEnabled}
            onCheckedChange={(v) => {
              v ? playSwitchOn() : playSwitchOff();
              setSoundsEnabled(v);
            }}
          />
        </SettingRow>
      </div>
    </div>
  );
}

export function GeneralSettings() {
  return (
    <div className="space-y-6">
      <AppearanceSettings />
      <SoundsSettings />
      <OnboardingSettings />
      <BillingSettings />
    </div>
  );
}

export function PrivacySettings() {
  const {
    analyticsEnabled,
    setAnalyticsEnabled,
    loggingEnabled,
    setLoggingEnabled,
    saveSearchHistory,
    setSaveSearchHistory,
  } = useAppSettingsStore();

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">Search</p>
        <div>
          <SettingRow
            description="Save recent searches in Home, Discovery, and Trash. Up to 10 per page."
            title="Search History"
          >
            <Switch
              checked={saveSearchHistory}
              onCheckedChange={(v) => {
                v ? playSwitchOn() : playSwitchOff();
                setSaveSearchHistory(v);
              }}
            />
          </SettingRow>
        </div>
      </div>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Analytics &amp; Telemetry
        </p>
        <div className="space-y-2">
          <SettingRow
            description="Helps us understand how you use the app so we can improve it. No personal data is collected."
            title="Product Analytics"
          >
            <Switch
              checked={analyticsEnabled}
              onCheckedChange={(v) => {
                v ? playSwitchOn() : playSwitchOff();
                setAnalyticsEnabled(v);
              }}
            />
          </SettingRow>
          <SettingRow
            description="Sends app logs and error reports to help diagnose issues."
            title="Diagnostic Logging"
          >
            <Switch
              checked={loggingEnabled}
              onCheckedChange={(v) => {
                v ? playSwitchOn() : playSwitchOff();
                setLoggingEnabled(v);
              }}
            />
          </SettingRow>
        </div>
      </div>
    </div>
  );
}

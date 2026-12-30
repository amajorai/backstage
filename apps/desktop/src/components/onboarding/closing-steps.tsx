// The last steps: privacy and feedback.
import { Button } from "@repo/ui/button";
import { Switch } from "@repo/ui/switch";
import { openUrl } from "@tauri-apps/plugin-opener";
import { MessageCircle } from "lucide-react";
import { FEEDBACK_URL } from "@/lib/feedback";
import { click as playClick } from "@/lib/sounds";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

export function PrivacyStep() {
  const {
    analyticsEnabled,
    setAnalyticsEnabled,
    loggingEnabled,
    setLoggingEnabled,
    saveSearchHistory,
    setSaveSearchHistory,
  } = useAppSettingsStore();

  return (
    <div className="flex w-full flex-col gap-4">
      <div
        className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3"
        style={{ animation: "fade-slide-up 0.38s ease-out 120ms both" }}
      >
        <div className="flex-1 pr-4">
          <p className="font-medium text-sm">Save search history</p>
          <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
            Remember recent searches so you can quickly find past work
          </p>
        </div>
        <Switch
          checked={saveSearchHistory}
          onCheckedChange={setSaveSearchHistory}
        />
      </div>

      <div className="flex flex-col gap-2">
        <div
          className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3"
          style={{ animation: "fade-slide-up 0.38s ease-out 320ms both" }}
        >
          <div className="flex-1 pr-4">
            <p className="font-medium text-sm">Product analytics</p>
            <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
              Helps us understand which features matter most. No personal data
              ever collected
            </p>
          </div>
          <Switch
            checked={analyticsEnabled}
            onCheckedChange={setAnalyticsEnabled}
          />
        </div>
        <div
          className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3"
          style={{ animation: "fade-slide-up 0.38s ease-out 390ms both" }}
        >
          <div className="flex-1 pr-4">
            <p className="font-medium text-sm">Diagnostic logs</p>
            <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
              Sends app logs and error reports, so we can fix what breaks
            </p>
          </div>
          <Switch
            checked={loggingEnabled}
            onCheckedChange={setLoggingEnabled}
          />
        </div>
      </div>
    </div>
  );
}

export function FeedbackStep() {
  // The feedback board opens in the system browser: no remote script runs
  // inside the app window.
  const openFeedback = () => {
    openUrl(FEEDBACK_URL);
  };

  return (
    <div className="flex w-full flex-col items-center gap-3">
      <Button
        className="h-14 w-full"
        onClick={() => {
          playClick();
          openFeedback();
        }}
        size="lg"
        style={{ animation: "fade-slide-up 0.38s ease-out 120ms both" }}
        variant="contrast"
      >
        <MessageCircle className="mr-2 size-4" />
        Send Feedback
      </Button>
      <p
        className="text-muted-foreground text-xs"
        style={{ animation: "fade-slide-up 0.38s ease-out 200ms both" }}
      >
        Always available from Feedback in Settings
      </p>
    </div>
  );
}

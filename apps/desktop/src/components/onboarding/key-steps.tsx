// The steps that take a key: AI providers and YouTube.
import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Check, ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { saveKey } from "@/components/onboarding/save-key";
import { Skeleton } from "@/components/shared/loading-skeleton";
import {
  PROVIDERS as AI_PROVIDERS,
  getProvider,
} from "@/lib/ai-providers/catalog";
import { hasProviderKey, setProviderKey } from "@/lib/ai-providers/keys";
import { isComposing } from "@/lib/shortcut-match";
import { click as playClick } from "@/lib/sounds";
import { getYoutubeApiKey, setYoutubeApiKey } from "@/lib/youtube-store";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";

/** Providers offered in onboarding: a key is all they need. */
const ONBOARDING_PROVIDERS = AI_PROVIDERS.filter(
  (provider) =>
    provider.authKind === "api-key" &&
    !provider.endpointField &&
    provider.capabilities.includes("text")
);

export function AiKeyStep() {
  const [providerId, setProviderId] = useState("google");
  const [apiKey, setApiKeyValue] = useState("");
  const [savedName, setSavedName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const keyAdded = useAiSettingsStore((s) => s.keyAdded);
  const provider = getProvider(providerId);

  useEffect(() => {
    // An existing Gemini key (from before providers existed) counts as done.
    hasProviderKey("google")
      .then((has: boolean) => setSavedName(has ? "Google Gemini" : null))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const save = useCallback(async () => {
    if (!apiKey.trim()) {
      return;
    }
    const name = getProvider(providerId)?.name ?? providerId;
    const saved = await saveKey(`${name} key`, () =>
      setProviderKey(providerId, apiKey.trim())
    );
    if (!saved) {
      return;
    }
    await keyAdded(providerId);
    setSavedName(name);
    setApiKeyValue("");
  }, [apiKey, providerId, keyAdded]);

  const form = (
    <div className="flex w-full flex-col gap-3">
      <Select
        onValueChange={(value) => {
          if (typeof value === "string" && value) {
            setProviderId(value);
          }
        }}
        value={providerId}
      >
        <SelectTrigger className="w-full" size="lg">
          <SelectValue>{provider?.name ?? "Choose a provider"}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {ONBOARDING_PROVIDERS.map((entry) => (
            <SelectItem key={entry.id} value={entry.id}>
              {entry.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex items-center gap-2">
        <Input
          autoFocus
          className="h-14 flex-1 text-lg"
          onChange={(e) => setApiKeyValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !isComposing(e)) {
              save();
            }
          }}
          placeholder={`${provider?.name ?? "Provider"} API key`}
          type="password"
          value={apiKey}
        />
        {apiKey.trim() && (
          <Button
            aria-label="Save key"
            className="size-14"
            onClick={save}
            size="icon"
            variant="ghost"
          >
            <Check className="size-4" />
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        You can add more providers later in Settings &gt; AI.{" "}
        {provider?.keyUrl && (
          <button
            className="inline-flex items-center gap-0.5 text-foreground hover:underline"
            onClick={() => {
              playClick();
              if (provider.keyUrl) {
                openUrl(provider.keyUrl);
              }
            }}
            type="button"
          >
            Get a {provider.name} key
            <ExternalLink className="ml-0.5 size-3" />
          </button>
        )}
      </p>
    </div>
  );

  return (
    <div
      className="w-full"
      style={{ animation: "fade-slide-up 0.38s ease-out 120ms both" }}
    >
      <Skeleton
        data={loading ? null : { savedName }}
        label="Loading AI key"
        sample={{ savedName: "Sample provider" }}
      >
        {(key) =>
          key.savedName ? (
            <div className="flex w-full flex-col gap-3">
              <div className="flex h-14 items-center gap-2 rounded-lg bg-muted/50 px-4 text-green-600 text-sm dark:text-green-400">
                <Check className="size-4" />
                {key.savedName} key saved
              </div>
              <p className="text-muted-foreground text-xs">
                Add more providers or change models anytime in Settings &gt; AI
              </p>
            </div>
          ) : (
            form
          )
        }
      </Skeleton>
    </div>
  );
}

export function YoutubeKeyStep() {
  const [youtubeKey, setYoutubeKeyValue] = useState("");
  const [hasYoutubeKey, setHasYoutubeKey] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getYoutubeApiKey()
      .then((k) => setHasYoutubeKey(!!k))
      .finally(() => setLoading(false));
  }, []);

  const save = useCallback(async () => {
    if (!youtubeKey.trim()) {
      return;
    }
    const saved = await saveKey("YouTube API key", () =>
      setYoutubeApiKey(youtubeKey.trim())
    );
    if (saved) {
      setHasYoutubeKey(true);
      setYoutubeKeyValue("");
    }
  }, [youtubeKey]);

  const form = (
    <div className="flex w-full flex-col gap-3">
      <div className="flex items-center gap-2">
        <Input
          autoFocus
          className="h-14 flex-1 text-lg"
          onChange={(e) => setYoutubeKeyValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !isComposing(e)) {
              save();
            }
          }}
          placeholder="YouTube API key"
          type="password"
          value={youtubeKey}
        />
        {youtubeKey.trim() && (
          <Button
            className="size-14"
            onClick={save}
            size="icon"
            variant="ghost"
          >
            <Check className="size-4" />
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        Free from Google Cloud Console.{" "}
        <button
          className="inline-flex items-center gap-0.5 text-foreground hover:underline"
          onClick={() => {
            playClick();
            openUrl(
              "https://console.cloud.google.com/apis/library/youtube.googleapis.com"
            );
          }}
          type="button"
        >
          Get your key
          <ExternalLink className="ml-0.5 size-3" />
        </button>
      </p>
    </div>
  );

  return (
    <div
      className="w-full"
      style={{ animation: "fade-slide-up 0.38s ease-out 120ms both" }}
    >
      <Skeleton
        data={loading ? null : hasYoutubeKey}
        label="Loading YouTube key"
        sample={true}
      >
        {(saved) =>
          saved ? (
            <div className="flex w-full flex-col gap-3">
              <div className="flex h-14 items-center gap-2 rounded-lg bg-muted/50 px-4 text-green-600 text-sm dark:text-green-400">
                <Check className="size-4" />
                YouTube API key saved
              </div>
              <p className="text-muted-foreground text-xs">
                Change it anytime in Settings
              </p>
            </div>
          ) : (
            form
          )
        }
      </Skeleton>
    </div>
  );
}

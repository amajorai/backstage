// Choosing how backgrounds are removed.
import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Check, Download, ExternalLink, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { saveKey } from "@/components/onboarding/save-key";
import { type BriaModelState, useBriaModels } from "@/hooks/use-bria-models";
import { hasHfToken, setHfToken } from "@/lib/hf-store";
import { isComposing } from "@/lib/shortcut-match";
import { click as playClick } from "@/lib/sounds";
import {
  type BgRemovalProvider,
  useAppSettingsStore,
} from "@/stores/use-app-settings-store";

const PROVIDERS: {
  value: BgRemovalProvider;
  label: string;
  desc: string;
  briaOnly?: boolean;
}[] = [
  {
    value: "imgly",
    label: "ISNet (img.ly)",
    desc: "No extra download needed",
  },
  {
    value: "briaai",
    label: "BRIA RMBG-1.4",
    desc: "Higher accuracy · one-time ~176 MB download",
    briaOnly: true,
  },
  {
    value: "briaai2",
    label: "BRIA RMBG-2.0",
    desc: "Best accuracy · one-time ~890 MB download · non-commercial license",
    briaOnly: true,
  },
];

function modelStatus({ error, status }: BriaModelState, size: string): string {
  if (error) {
    return error;
  }
  if (status === null) {
    return "Checking...";
  }
  return status.exists
    ? `Downloaded (${(status.size_bytes / 1024 / 1024).toFixed(0)} MB)`
    : `Not downloaded yet (${size})`;
}

/** One model: whether it is on this computer, and the button that gets it. */
function ModelDownload({
  isLocked = false,
  model,
  size,
  title,
}: {
  isLocked?: boolean;
  model: BriaModelState;
  size: string;
  title: string;
}) {
  const { downloading, error, percent, status } = model;
  return (
    <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3">
      <div className="flex-1 pr-4">
        <p className="font-medium text-sm">{title}</p>
        <p
          className={`mt-0.5 text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}
          role={error ? "alert" : undefined}
        >
          {modelStatus(model, size)}
        </p>
      </div>
      {!status?.exists && (
        <Button
          disabled={downloading || isLocked}
          onClick={() => model.download()}
          size="sm"
        >
          {downloading ? (
            <>
              <Loader2 className="mr-1.5 size-3 animate-spin" />
              {percent === null ? "Downloading..." : `${percent}%`}
            </>
          ) : (
            <>
              <Download className="mr-1.5 size-3" />
              Download
            </>
          )}
        </Button>
      )}
    </div>
  );
}

export function BgRemovalStep() {
  const { bgRemovalProvider, setBgRemovalProvider } = useAppSettingsStore();
  const bria = useBriaModels();
  const isBriaAvailable = bria.available;
  const [hfToken, setHfTokenValue] = useState("");
  const [hfTokenSaved, setHfTokenSaved] = useState(false);

  useEffect(() => {
    hasHfToken().then((saved) => {
      if (saved) {
        setHfTokenSaved(true);
      }
    });
  }, []);

  const handleSaveHfToken = useCallback(async () => {
    if (!hfToken.trim()) {
      return;
    }
    const saved = await saveKey("Hugging Face token", () =>
      setHfToken(hfToken.trim())
    );
    if (saved) {
      setHfTokenSaved(true);
      setHfTokenValue("");
    }
  }, [hfToken]);

  const visibleProviders = PROVIDERS.filter(
    (p) => !p.briaOnly || isBriaAvailable
  );

  return (
    <div className="flex w-full flex-col gap-3">
      {/* Provider selector */}
      <div className="flex flex-col gap-2">
        {visibleProviders.map((p, i) => (
          <button
            className={`flex items-start gap-3 rounded-lg px-4 py-3 text-left transition-colors ${
              bgRemovalProvider === p.value
                ? "bg-foreground text-background"
                : "bg-muted/50 hover:bg-muted"
            }`}
            key={p.value}
            onClick={() => {
              playClick();
              setBgRemovalProvider(p.value);
            }}
            style={{
              animation: `fade-slide-up 0.38s ease-out ${120 + i * 80}ms both`,
            }}
            type="button"
          >
            <div className="flex-1">
              <p className="font-medium text-sm">{p.label}</p>
              <p
                className={`mt-0.5 text-xs leading-snug ${bgRemovalProvider === p.value ? "text-background/60" : "text-muted-foreground"}`}
              >
                {p.desc}
              </p>
            </div>
            {bgRemovalProvider === p.value && (
              <Check className="mt-0.5 size-4 shrink-0 text-background" />
            )}
          </button>
        ))}
      </div>

      {/* BRIA RMBG-1.4 model download */}
      {isBriaAvailable && bgRemovalProvider === "briaai" && (
        <div style={{ animation: "fade-slide-up 0.38s ease-out 0ms both" }}>
          <ModelDownload
            model={bria.v1}
            size="~176 MB"
            title="BRIA RMBG-1.4 Model"
          />
        </div>
      )}

      {/* BRIA RMBG-2.0: HF token + model download */}
      {isBriaAvailable && bgRemovalProvider === "briaai2" && (
        <div
          className="flex flex-col gap-2"
          style={{ animation: "fade-slide-up 0.38s ease-out 0ms both" }}
        >
          {/* HF token row */}
          <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3">
            <div className="flex-1 pr-4">
              <p className="font-medium text-sm">HuggingFace Access Token</p>
              <p className="mt-0.5 text-muted-foreground text-xs">
                {hfTokenSaved ? (
                  "Token saved"
                ) : (
                  <>
                    RMBG-2.0 is gated.{" "}
                    <button
                      className="inline-flex items-center gap-0.5 text-foreground hover:underline"
                      onClick={() => {
                        playClick();
                        openUrl("https://huggingface.co/briaai/RMBG-2.0");
                      }}
                      type="button"
                    >
                      Agree &amp; get token
                      <ExternalLink className="ml-0.5 size-3" />
                    </button>
                  </>
                )}
              </p>
            </div>
            {hfTokenSaved ? (
              <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
                <div className="size-2 rounded-full bg-green-500" />
                Saved
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Input
                  className="h-8 w-36 text-sm"
                  onChange={(e) => setHfTokenValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isComposing(e)) {
                      handleSaveHfToken();
                    }
                  }}
                  placeholder="hf_…"
                  type="password"
                  value={hfToken}
                />
                <Button
                  disabled={!hfToken.trim()}
                  onClick={handleSaveHfToken}
                  size="sm"
                >
                  Save
                </Button>
              </div>
            )}
          </div>

          <ModelDownload
            isLocked={!hfTokenSaved}
            model={bria.v2}
            size="~890 MB"
            title="BRIA RMBG-2.0 Model"
          />
        </div>
      )}
    </div>
  );
}

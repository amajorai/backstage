// Processing: how backgrounds are removed, and with which model.
import { Button } from "@repo/ui/button";
import { Frame, FrameHeader, FramePanel } from "@repo/ui/frame";
import { Input } from "@repo/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { Switch } from "@repo/ui/switch";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "@yusufceng1z/ding-react";
import { Check, Download, ExternalLink, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { BriaModelRow } from "@/components/settings/bria-model-row";
import { ColorPicker, ColorPickerTrigger } from "@/components/ui/color-picker";
import { ColorPickerPanel } from "@/components/ui/color-picker/panel";
import { ColorPickerSwatch } from "@/components/ui/color-picker/swatch";
import { useBriaModels } from "@/hooks/use-bria-models";
import type { BriaModel } from "@/lib/bria-models";
import { HfError } from "@/lib/hf-download";
import { hasHfToken, removeHfToken, setHfToken } from "@/lib/hf-store";
import { isComposing } from "@/lib/shortcut-match";
import {
  click as playClick,
  delete_ as playDelete,
  success as playSuccess,
  switchOff as playSwitchOff,
  switchOn as playSwitchOn,
} from "@/lib/sounds";
import {
  type BgRemovalProvider,
  type BgRemovalQuality,
  useAppSettingsStore,
} from "@/stores/use-app-settings-store";

const BG_QUALITY_OPTIONS: {
  value: BgRemovalQuality;
  label: string;
  size: string;
  accuracy: number;
  speed: number;
}[] = [
  { value: "fast", label: "Fast", size: "40 MB", accuracy: 40, speed: 95 },
  {
    value: "balanced",
    label: "Balanced",
    size: "80 MB",
    accuracy: 70,
    speed: 65,
  },
  { value: "best", label: "Best", size: "160 MB", accuracy: 95, speed: 30 },
];

const BG_PROVIDER_OPTIONS: {
  value: BgRemovalProvider;
  label: string;
  description: string;
}[] = [
  {
    value: "imgly",
    label: "ISNet (img.ly)",
    description: "No extra download needed",
  },
  {
    value: "briaai",
    label: "BRIA RMBG-1.4",
    description: "Higher accuracy · one-time ~176 MB download",
  },
  {
    value: "briaai2",
    label: "BRIA RMBG-2.0",
    description:
      "Best accuracy · one-time ~890 MB download · non-commercial license",
  },
];

const GEMINI_BG_MODELS: { value: string; label: string }[] = [
  {
    value: "gemini-2.5-flash-image",
    label: "Gemini 2.5 Flash Image (Nano Banana)",
  },
  {
    value: "gemini-3.1-flash-image-preview",
    label: "Gemini 3.1 Flash Image (Nano Banana 2)",
  },
  {
    value: "gemini-3-pro-image-preview",
    label: "Gemini 3 Pro Image (Nano Banana Pro)",
  },
];

export function ProcessingSettings({
  hasGeminiKey,
}: {
  hasGeminiKey: boolean;
}) {
  const {
    bgRemovalQuality,
    setBgRemovalQuality,
    bgRemovalProvider,
    setBgRemovalProvider,
    bgRemovalGeminiEnabled,
    setBgRemovalGeminiEnabled,
    bgRemovalGeminiModel,
    setBgRemovalGeminiModel,
    bgRemovalGeminiColor,
    setBgRemovalGeminiColor,
    bgRemovalGeminiAutoRemove,
    setBgRemovalGeminiAutoRemove,
  } = useAppSettingsStore();

  // HuggingFace token (for gated models like RMBG-2.0)
  const [hfToken, setHfTokenState] = useState("");
  const [hfTokenSaved, setHfTokenSaved] = useState(false);

  useEffect(() => {
    hasHfToken().then((saved) => {
      if (saved) {
        setHfTokenSaved(true);
      }
    });
  }, []);

  const handleSaveHfToken = useCallback(async () => {
    try {
      await setHfToken(hfToken.trim());
      setHfTokenSaved(true);
      setHfTokenState("");
      toast.success("HuggingFace token saved");
    } catch (error) {
      toast.error("Failed to save token", {
        description: error instanceof HfError ? error.message : undefined,
      });
    }
  }, [hfToken]);

  const bria = useBriaModels();
  const isBriaAvailable = bria.available;
  const downloadModel = async (model: BriaModel, name: string) => {
    const failure = await bria[model].download();
    if (failure === null) {
      toast.success(`${name} model downloaded`);
    } else {
      toast.error(`${name} download failed`, { description: failure });
    }
  };

  return (
    <div className="space-y-6">
      <p className="mb-3 pl-2 font-medium text-muted-foreground text-xs">
        Background Removal
      </p>

      <div className="space-y-4">
        <Frame>
          {isBriaAvailable && (
            <FrameHeader className="px-4 py-3">
              <p className="mb-3 font-medium text-sm">Engine</p>
              <div className="flex flex-col gap-2">
                {BG_PROVIDER_OPTIONS.map((option) => {
                  const isSelected = bgRemovalProvider === option.value;
                  return (
                    <button
                      className={`flex items-center gap-4 rounded-lg p-4 text-left transition-colors ${
                        isSelected
                          ? "bg-foreground text-background"
                          : "bg-muted/50 hover:bg-muted"
                      }`}
                      key={option.value}
                      onClick={() => {
                        playClick();
                        setBgRemovalProvider(option.value);
                      }}
                      type="button"
                    >
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-sm">{option.label}</p>
                          {option.value === "imgly" && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs ${isSelected ? "bg-background/20 text-background/70" : "bg-muted text-muted-foreground"}`}
                            >
                              Default
                            </span>
                          )}
                          {isSelected && (
                            <Check className="size-3.5 shrink-0 text-background" />
                          )}
                        </div>
                        <p
                          className={`mt-0.5 text-xs leading-snug ${isSelected ? "text-background/60" : "text-muted-foreground"}`}
                        >
                          {option.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </FrameHeader>
          )}
          {bgRemovalProvider === "imgly" && (
            <FramePanel className="px-4 py-3">
              <p className="mb-1 font-medium text-sm">Quality</p>
              <p className="mb-3 text-muted-foreground text-xs">
                Higher quality uses a larger AI model downloaded on first use.
                The model is cached locally after that.
              </p>
              <div className="flex flex-col gap-2">
                {BG_QUALITY_OPTIONS.map((option) => {
                  const isSelected = bgRemovalQuality === option.value;
                  return (
                    <button
                      className={`flex items-center gap-4 rounded-lg p-3 text-left transition-colors ${
                        isSelected
                          ? "bg-foreground text-background"
                          : "bg-muted/50 hover:bg-muted"
                      }`}
                      key={option.value}
                      onClick={() => {
                        playClick();
                        setBgRemovalQuality(option.value);
                      }}
                      type="button"
                    >
                      {/* Left: label + size */}
                      <div className="flex flex-1 flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm">
                            {option.label}
                          </span>
                          {option.value === "balanced" && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs ${isSelected ? "bg-background/20 text-background/70" : "bg-muted text-muted-foreground"}`}
                            >
                              Default
                            </span>
                          )}
                          {isSelected && (
                            <Check className="size-3.5 shrink-0 text-background" />
                          )}
                        </div>
                        <div
                          className={`flex items-center gap-1 ${isSelected ? "text-background/60" : "text-muted-foreground"}`}
                        >
                          <Download className="size-3 shrink-0" />
                          <span className="text-xs">{option.size}</span>
                        </div>
                      </div>
                      {/* Right: progress bars */}
                      <div className="flex w-32 shrink-0 flex-col gap-1.5">
                        {[
                          { label: "Accuracy", value: option.accuracy },
                          { label: "Speed", value: option.speed },
                        ].map((bar) => (
                          <div
                            className="flex items-center gap-2"
                            key={bar.label}
                          >
                            <span
                              className={`w-12 shrink-0 text-xs ${isSelected ? "text-background/60" : "text-muted-foreground"}`}
                            >
                              {bar.label}
                            </span>
                            <div
                              className={`h-1 flex-1 overflow-hidden rounded-full ${isSelected ? "bg-background/20" : "bg-muted"}`}
                            >
                              <div
                                className={`h-full rounded-full transition-all ${isSelected ? "bg-background" : "bg-foreground/40"}`}
                                style={{ width: `${bar.value}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </FramePanel>
          )}
          {bgRemovalProvider === "briaai" && (
            <FramePanel className="px-4 py-3">
              <BriaModelRow
                downloadSizeMb="176 MB"
                model={bria.v1}
                onDownload={() => downloadModel("v1", "BRIA RMBG-1.4")}
                title="BRIA RMBG-1.4 Model"
              />
            </FramePanel>
          )}
          {bgRemovalProvider === "briaai2" && (
            <FramePanel className="overflow-hidden p-0">
              <div className="px-4 py-3">
                <div className="flex items-center justify-between">
                  <div className="flex-1 pr-4">
                    <p className="font-medium text-sm">
                      HuggingFace Access Token
                    </p>
                    <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                      {hfTokenSaved
                        ? "Token saved · used for gated model downloads"
                        : "RMBG-2.0 is gated. Agree to the license then enter your access token."}
                    </p>
                    {!hfTokenSaved && (
                      <button
                        className="mt-1.5 inline-flex items-center gap-1 text-muted-foreground text-xs hover:text-foreground hover:underline"
                        onClick={() =>
                          openUrl("https://huggingface.co/briaai/RMBG-2.0")
                        }
                        type="button"
                      >
                        <ExternalLink className="size-3" />
                        Agree &amp; get token
                      </button>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {hfTokenSaved ? (
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
                          <div className="size-2 rounded-full bg-green-500" />
                          Saved
                        </div>
                        <Button
                          onClick={async () => {
                            playDelete();
                            await removeHfToken();
                            setHfTokenSaved(false);
                            toast.success("Token removed");
                          }}
                          size="sm"
                          variant="ghost"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Input
                          className="w-52"
                          onChange={(e) => setHfTokenState(e.target.value)}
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
                          onClick={() => {
                            playSuccess();
                            handleSaveHfToken();
                          }}
                          size="sm"
                        >
                          Save
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="mx-4 h-px bg-border" />
              <div className="px-4 py-3">
                <BriaModelRow
                  downloadSizeMb="~890 MB"
                  model={bria.v2}
                  onDownload={() => downloadModel("v2", "BRIA RMBG-2.0")}
                  title="BRIA RMBG-2.0 Model"
                />
              </div>
            </FramePanel>
          )}
        </Frame>

        <Frame>
          <FrameHeader className="px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="flex-1 pr-4">
                <p className="font-medium text-sm">Gemini Pre-processing</p>
                <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                  {hasGeminiKey
                    ? "Replace the background with a solid color first. It gives the remover cleaner subject edges, or use it on its own for a flat backdrop"
                    : "Requires a Gemini API key"}
                </p>
              </div>
              <Switch
                checked={bgRemovalGeminiEnabled}
                disabled={!hasGeminiKey}
                onCheckedChange={(v) => {
                  v ? playSwitchOn() : playSwitchOff();
                  setBgRemovalGeminiEnabled(v);
                }}
              />
            </div>
          </FrameHeader>
          {bgRemovalGeminiEnabled && (
            <FramePanel className="overflow-hidden p-0">
              <div className="flex items-center justify-between px-4 py-3">
                <p className="font-medium text-sm">Gemini Model</p>
                <Select
                  onValueChange={(v) => v && setBgRemovalGeminiModel(v)}
                  value={bgRemovalGeminiModel}
                >
                  <SelectTrigger
                    className="w-56 border-none bg-transparent shadow-none focus:bg-transparent dark:bg-transparent"
                    size="sm"
                  >
                    <SelectValue>
                      {
                        GEMINI_BG_MODELS.find(
                          (m) => m.value === bgRemovalGeminiModel
                        )?.label
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {GEMINI_BG_MODELS.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="mx-4 h-px bg-border" />
              <div className="flex items-center justify-between px-4 py-3">
                <div className="flex-1 pr-4">
                  <p className="font-medium text-sm">Background Color</p>
                  <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                    Color Gemini fills the background with before removal
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <div className="flex gap-1.5">
                    {["#00ff00", "#000000", "#808080", "#ffffff"].map((c) => (
                      <button
                        className="h-5 w-5 rounded border border-input transition-transform hover:scale-110"
                        key={c}
                        onClick={() => {
                          playClick();
                          setBgRemovalGeminiColor(c);
                        }}
                        style={{ background: c }}
                        title={c}
                        type="button"
                      />
                    ))}
                  </div>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {bgRemovalGeminiColor}
                  </span>
                  <ColorPicker
                    onValueChange={setBgRemovalGeminiColor}
                    value={bgRemovalGeminiColor}
                  >
                    <ColorPickerTrigger className="h-9 w-12 px-1">
                      <ColorPickerSwatch className="size-full rounded" />
                    </ColorPickerTrigger>
                    <ColorPickerPanel layout="inline" />
                  </ColorPicker>
                </div>
              </div>
              <div className="mx-4 h-px bg-border" />
              <div className="flex items-center justify-between px-4 py-3">
                <div className="flex-1 pr-4">
                  <p className="font-medium text-sm">Auto-remove background</p>
                  <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                    Pass Gemini output through the background remover for a
                    transparent result
                  </p>
                </div>
                <Switch
                  checked={bgRemovalGeminiAutoRemove}
                  onCheckedChange={(v) => {
                    v ? playSwitchOn() : playSwitchOff();
                    setBgRemovalGeminiAutoRemove(v);
                  }}
                />
              </div>
            </FramePanel>
          )}
        </Frame>
      </div>
    </div>
  );
}

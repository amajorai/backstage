import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaBody,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Input } from "@repo/ui/input";
import { Label } from "@repo/ui/label";
import { Crop, Film, ImageIcon } from "lucide-react";
import { useState } from "react";
import { BrandLogo, type BrandName } from "@/components/brand-logo";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type { ProjectMode } from "@/studio/studio-actions";

export interface NewProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `mode` is where the project opens: the image editor or the timeline. */
  onCreate: (
    width: number,
    height: number,
    name: string,
    mode: ProjectMode
  ) => void;
}

interface Preset {
  brand: BrandName | null;
  description: string;
  height: number;
  id: string;
  label: string;
  width: number;
}

// Platform presets show that platform's logo, from svgl, inside the frame.
const IMAGE_PRESETS: Preset[] = [
  {
    id: "yt-thumbnail",
    label: "YouTube Thumbnail",
    width: 1280,
    height: 720,
    brand: "youtube",
    description: "16:9 • 1280×720",
  },
  {
    id: "yt-channel-art",
    label: "YouTube Channel Art",
    width: 2560,
    height: 1440,
    brand: "youtube",
    description: "16:9 • 2560×1440",
  },
  {
    id: "ig-feed",
    label: "Instagram Feed",
    width: 1080,
    height: 1080,
    brand: "instagram",
    description: "1:1 • 1080×1080",
  },
  {
    id: "ig-story",
    label: "Story / Reels / TikTok",
    width: 1080,
    height: 1920,
    brand: "tiktok",
    description: "9:16 • 1080×1920",
  },
  {
    id: "twitter",
    label: "Twitter / X Post",
    width: 1200,
    height: 675,
    brand: "x",
    description: "16:9 • 1200×675",
  },
  {
    id: "linkedin",
    label: "LinkedIn Post",
    width: 1200,
    height: 627,
    brand: "linkedin",
    description: "~16:9 • 1200×627",
  },
  {
    id: "facebook",
    label: "Facebook Post",
    width: 1200,
    height: 630,
    brand: "facebook",
    description: "~16:9 • 1200×630",
  },
  {
    id: "pinterest",
    label: "Pinterest Pin",
    width: 1000,
    height: 1500,
    brand: "pinterest",
    description: "2:3 • 1000×1500",
  },
  {
    id: "presentation",
    label: "Presentation",
    width: 1920,
    height: 1080,
    brand: null,
    description: "16:9 • 1920×1080",
  },
  {
    id: "4k",
    label: "4K / Wallpaper",
    width: 3840,
    height: 2160,
    brand: null,
    description: "16:9 • 3840×2160",
  },
  {
    id: "ig-portrait",
    label: "Instagram Portrait",
    width: 1080,
    height: 1350,
    brand: "instagram",
    description: "4:5 • 1080×1350",
  },
];

// A video project is a design that opens on the timeline: each page is a
// scene, and the size is the video's.
const VIDEO_PRESETS: Preset[] = [
  {
    id: "yt-video",
    label: "YouTube Video",
    width: 1920,
    height: 1080,
    brand: "youtube",
    description: "16:9 • 1920×1080",
  },
  {
    id: "short-video",
    label: "Shorts / Reels / TikTok",
    width: 1080,
    height: 1920,
    brand: "tiktok",
    description: "9:16 • 1080×1920",
  },
  {
    id: "ig-video",
    label: "Instagram Video",
    width: 1080,
    height: 1080,
    brand: "instagram",
    description: "1:1 • 1080×1080",
  },
  {
    id: "ig-portrait-video",
    label: "Instagram Portrait Video",
    width: 1080,
    height: 1350,
    brand: "instagram",
    description: "4:5 • 1080×1350",
  },
  {
    id: "x-video",
    label: "Twitter / X Video",
    width: 1280,
    height: 720,
    brand: "x",
    description: "16:9 • 1280×720",
  },
  {
    id: "4k-video",
    label: "4K Video",
    width: 3840,
    height: 2160,
    brand: null,
    description: "16:9 • 3840×2160",
  },
];

const PRESETS: Record<ProjectMode, Preset[]> = {
  image: IMAGE_PRESETS,
  timeline: VIDEO_PRESETS,
};

const KINDS: { value: ProjectMode; label: string; icon: typeof Film }[] = [
  { value: "image", label: "Image", icon: ImageIcon },
  { value: "timeline", label: "Video", icon: Film },
];

/** A preset is a soft fill; the chosen one turns the accent colour. */
function presetCardClass(selected: boolean) {
  return cn(
    "group flex flex-col gap-3 rounded-2xl p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
    selected
      ? "bg-primary/12 text-primary"
      : "bg-[var(--bs-option)] hover:bg-[var(--bs-option-hover)]"
  );
}

export function NewProjectDialog({
  open,
  onOpenChange,
  onCreate,
}: NewProjectDialogProps) {
  const [mode, setMode] = useState<ProjectMode>("image");
  const [selectedPreset, setSelectedPreset] = useState<string | null>(
    IMAGE_PRESETS[0].id
  );
  const [customWidth, setCustomWidth] = useState(1080);
  const [customHeight, setCustomHeight] = useState(1080);
  const [isCustom, setIsCustom] = useState(false);

  const getAspectRatioStyle = (width: number, height: number) => {
    const ratio = width / height;
    // Fit within a 56x56 box, so wide frames still hold the logo tile
    let w = 56;
    let h = 56;
    if (ratio > 1) {
      h = w / ratio;
    } else {
      w = h * ratio;
    }
    return { width: `${w}px`, height: `${h}px` };
  };

  const handleCreate = () => {
    sounds.success();
    let w = customWidth;
    let h = customHeight;
    let name = "New Project";

    if (isCustom) {
      name = `Custom (${w}x${h})`;
    } else {
      const preset = PRESETS[mode].find((p) => p.id === selectedPreset);
      if (preset) {
        w = preset.width;
        h = preset.height;
        name = preset.label;
      }
    }

    onCreate(w, h, name, mode);
    onOpenChange(false);
  };

  return (
    <Credenza onOpenChange={onOpenChange} open={open}>
      <CredenzaContent className="sm:max-w-2xl">
        <CredenzaHeader>
          <CredenzaTitle>Create New Project</CredenzaTitle>
        </CredenzaHeader>

        <CredenzaBody className="grid gap-4">
          <fieldset
            aria-label="Project type"
            className="m-0 flex min-w-0 gap-1 rounded-2xl border-0 bg-muted/60 p-1"
          >
            {KINDS.map(({ value, label, icon: Icon }) => (
              <button
                aria-pressed={mode === value}
                className={cn(
                  "flex h-9 flex-1 select-none items-center justify-center gap-2 rounded-xl text-sm transition-colors",
                  mode === value
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
                key={value}
                onClick={() => {
                  if (mode === value) {
                    return;
                  }
                  sounds.click();
                  setMode(value);
                  setSelectedPreset(PRESETS[value][0].id);
                  setIsCustom(false);
                }}
                type="button"
              >
                <Icon className="size-4" />
                {label}
              </button>
            ))}
          </fieldset>
          <p className="text-muted-foreground text-xs">
            {mode === "image"
              ? "Opens in the image editor. Switch to Timeline from its title bar at any time."
              : "Opens on the timeline. Each page is a scene, and Image mode edits the pages."}
          </p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {PRESETS[mode].map((preset) => (
              <button
                className={presetCardClass(
                  selectedPreset === preset.id && !isCustom
                )}
                data-selected={selectedPreset === preset.id && !isCustom}
                key={preset.id}
                onClick={() => {
                  sounds.click();
                  setSelectedPreset(preset.id);
                  setIsCustom(false);
                }}
                type="button"
              >
                <div className="flex flex-1 items-center justify-center py-2">
                  <div
                    className="flex items-center justify-center rounded-md bg-foreground/8 transition-colors group-data-[selected=true]:bg-primary/20"
                    style={getAspectRatioStyle(preset.width, preset.height)}
                  >
                    {preset.brand && (
                      <BrandLogo
                        className="size-6 rounded-md"
                        name={preset.brand}
                      />
                    )}
                  </div>
                </div>
                <div>
                  <div className="font-medium text-sm">{preset.label}</div>
                  <div className="text-muted-foreground text-xs group-data-[selected=true]:text-primary/70">
                    {preset.description}
                  </div>
                </div>
              </button>
            ))}

            <button
              className={presetCardClass(isCustom)}
              data-selected={isCustom}
              onClick={() => {
                sounds.click();
                setIsCustom(true);
              }}
              type="button"
            >
              <div className="flex flex-1 items-center justify-center py-2">
                <Crop className="size-8 text-muted-foreground/60 group-data-[selected=true]:text-primary" />
              </div>
              <div>
                <div className="font-medium text-sm">Custom Size</div>
                <div className="text-muted-foreground text-xs group-data-[selected=true]:text-primary/70">
                  Set dimensions
                </div>
              </div>
            </button>
          </div>

          {isCustom && (
            <div className="grid grid-cols-2 gap-4 rounded-2xl bg-[var(--bs-option)] p-4">
              <div className="space-y-2">
                <Label htmlFor="width">Width (px)</Label>
                <Input
                  id="width"
                  max={8000}
                  min={100}
                  onChange={(e) => setCustomWidth(Number(e.target.value))}
                  type="number"
                  value={customWidth}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="height">Height (px)</Label>
                <Input
                  id="height"
                  max={8000}
                  min={100}
                  onChange={(e) => setCustomHeight(Number(e.target.value))}
                  type="number"
                  value={customHeight}
                />
              </div>
            </div>
          )}
        </CredenzaBody>
        <CredenzaFooter>
          <Button onClick={handleCreate} size="lg">
            {mode === "image" ? "Create Image" : "Create Video"}
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}

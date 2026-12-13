import { Button } from "@repo/ui/button";
import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "@yusufceng1z/ding-react";
import { ImageUp } from "lucide-react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { ColorField } from "@/studio/components/ColorField";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { SegmentedField } from "@/studio/components/SegmentedField";
import { SliderField } from "@/studio/components/SliderField";
import { copyBackgroundImage } from "@/studio/lib/background-image";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import type { BackgroundStyle } from "@/studio/types";

type BackgroundType = BackgroundStyle["type"];

interface GradientPreset {
  name: string;
  from: string;
  to: string;
  angle: number;
}

const GRADIENT_PRESETS: readonly GradientPreset[] = [
  // The Backstage stage palette, shared with the landing page's editor demo.
  { name: "Velvet", from: "#5c0a1c", to: "#c21a34", angle: 160 },
  { name: "Brass", from: "#7a4f12", to: "#e0a640", angle: 150 },
  { name: "Dusk", from: "#0d1f36", to: "#2f5d8a", angle: 170 },
  { name: "Gels", from: "#0e6f78", to: "#f2b84b", angle: 135 },
  { name: "Footlights", from: "#2d2126", to: "#c2553a", angle: 180 },
  { name: "Paper", from: "#e9dcc2", to: "#fbf5e9", angle: 180 },
  { name: "Ink", from: "#141012", to: "#2d2126", angle: 180 },
  { name: "Graphite", from: "#18181b", to: "#3f3f46", angle: 160 },
];

const TYPE_OPTIONS = [
  { value: "none", label: "None" },
  { value: "color", label: "Color" },
  { value: "gradient", label: "Gradient" },
  { value: "image", label: "Image" },
] as const;

const DEFAULT_COLOR = "#0f172a";
const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];
const MAX_BLUR = 10;

const pickImage = async (): Promise<string | null> => {
  const selected = await open({
    multiple: false,
    filters: [{ name: "Images", extensions: IMAGE_EXTENSIONS }],
  });
  return typeof selected === "string" ? selected : null;
};

export const BackgroundSection = () => {
  const store = useVideoEditorStore();
  const background = useVideoEditor((state) => state.edit.frame.background);

  const setBackground = (next: BackgroundStyle, label = "Change background") =>
    store.getState().updateFrame({ background: next }, label);

  const chooseImage = async () => {
    try {
      const picked = await pickImage();
      if (!picked) {
        return;
      }
      // Into the project folder: the asset protocol serves only app folders.
      const path = await copyBackgroundImage(
        store.getState().projectDir,
        picked
      );
      const blur = background.type === "image" ? background.blur : 0;
      setBackground({ type: "image", path, blur }, "Background image");
    } catch {
      sounds.error();
      toast.error("Could not open the image");
    }
  };

  const changeType = (type: BackgroundType) => {
    if (type === "none") {
      setBackground({ type: "none" });
    } else if (type === "color") {
      setBackground({ type: "color", color: DEFAULT_COLOR });
    } else if (type === "gradient") {
      const [preset] = GRADIENT_PRESETS;
      setBackground({
        type: "gradient",
        from: preset.from,
        to: preset.to,
        angle: preset.angle,
      });
    } else {
      chooseImage().catch(() => undefined);
    }
  };

  return (
    <InspectorSection title="Background">
      <SegmentedField
        label="Type"
        onChange={changeType}
        options={TYPE_OPTIONS}
        value={background.type}
      />

      {background.type === "color" && (
        <ColorField
          historyLabel="Background color"
          label="Color"
          onChange={(color) => setBackground({ type: "color", color })}
          value={background.color}
        />
      )}

      {background.type === "gradient" && (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 flex w-full items-baseline justify-between text-muted-foreground text-xs">
              <span>Presets</span>
              <span className="text-foreground">
                {GRADIENT_PRESETS.find(
                  (preset) =>
                    preset.from === background.from &&
                    preset.to === background.to
                )?.name ?? "Custom"}
              </span>
            </legend>
            <div className="grid grid-cols-4 gap-2">
              {GRADIENT_PRESETS.map((preset) => {
                const active =
                  preset.from === background.from &&
                  preset.to === background.to;
                return (
                  <button
                    aria-label={preset.name}
                    aria-pressed={active}
                    className={cn(
                      "aspect-[4/3] rounded-md border border-foreground/10 shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] transition-transform hover:-translate-y-px",
                      active &&
                        "ring-2 ring-foreground ring-offset-2 ring-offset-background"
                    )}
                    key={preset.name}
                    onClick={() => {
                      sounds.click();
                      setBackground({
                        type: "gradient",
                        from: preset.from,
                        to: preset.to,
                        angle: preset.angle,
                      });
                    }}
                    style={{
                      backgroundImage: `linear-gradient(${preset.angle}deg, ${preset.from}, ${preset.to})`,
                    }}
                    title={preset.name}
                    type="button"
                  />
                );
              })}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <ColorField
              historyLabel="Gradient color"
              label="From"
              onChange={(from) => setBackground({ ...background, from })}
              value={background.from}
            />
            <ColorField
              historyLabel="Gradient color"
              label="To"
              onChange={(to) => setBackground({ ...background, to })}
              value={background.to}
            />
          </div>
          <SliderField
            format={(value) => `${Math.round(value)}°`}
            historyLabel="Gradient angle"
            label="Angle"
            max={360}
            min={0}
            onChange={(angle) => setBackground({ ...background, angle })}
            step={1}
            value={background.angle}
          />
        </>
      )}

      {background.type === "image" && (
        <>
          <Button
            className="w-full"
            onClick={() => {
              sounds.click();
              chooseImage().catch(() => undefined);
            }}
            size="sm"
            variant="secondary"
          >
            <ImageUp />
            Choose another image
          </Button>
          <p
            className="truncate text-muted-foreground text-xs"
            title={background.path}
          >
            {background.path}
          </p>
          <SliderField
            format={(value) => `${Math.round(value * 10)}%`}
            historyLabel="Background blur"
            label="Blur"
            max={MAX_BLUR}
            min={0}
            onChange={(blur) => setBackground({ ...background, blur })}
            step={0.1}
            value={background.blur}
          />
        </>
      )}
    </InspectorSection>
  );
};

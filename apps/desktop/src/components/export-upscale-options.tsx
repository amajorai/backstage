import { Label } from "@repo/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { Switch } from "@repo/ui/switch";
import { ExportChoiceButton } from "@/components/export-choice-button";
import { switchOff, switchOn } from "@/lib/sounds";

export type UpscaleScale = 2 | 4;

export const UPSCALE_SCALES: readonly UpscaleScale[] = [2, 4];

export const UPSCALE_MODELS = [
  { value: "realesrgan-x4plus", label: "Photo (General)" },
  { value: "realesrgan-x4plus-anime", label: "Anime / Illustration" },
] as const;

interface ExportUpscaleOptionsProps {
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  scale: UpscaleScale;
  onScaleChange: (scale: UpscaleScale) => void;
  model: string;
  onModelChange: (model: string) => void;
}

/** The AI Upscale card of the Export dialog (PNG, JPEG and WebP). */
export function ExportUpscaleOptions({
  enabled,
  onEnabledChange,
  scale,
  onScaleChange,
  model,
  onModelChange,
}: ExportUpscaleOptionsProps) {
  return (
    <div className="space-y-3 rounded-lg bg-muted/40 p-4">
      <div className="flex items-center justify-between">
        <div>
          <Label className="font-medium text-sm" htmlFor="export-upscale">
            AI Upscale
          </Label>
          <p className="text-muted-foreground text-xs">
            Real-ESRGAN, applied after rendering
          </p>
        </div>
        <Switch
          checked={enabled}
          id="export-upscale"
          onCheckedChange={(checked) => {
            if (checked) {
              switchOn();
            } else {
              switchOff();
            }
            onEnabledChange(checked);
          }}
        />
      </div>
      {enabled && (
        <div className="flex gap-2">
          <div className="flex-1 space-y-1">
            <span className="block text-muted-foreground text-xs">Scale</span>
            <div className="flex gap-1">
              {UPSCALE_SCALES.map((s) => (
                <ExportChoiceButton
                  className="flex-1"
                  key={s}
                  onSelect={() => onScaleChange(s)}
                  selected={scale === s}
                >
                  {s}x
                </ExportChoiceButton>
              ))}
            </div>
          </div>
          <div className="flex-[2] space-y-1">
            <span className="block text-muted-foreground text-xs">Model</span>
            <Select
              onValueChange={(v) => v && onModelChange(v)}
              value={model}
            >
              <SelectTrigger className="h-9 w-full">
                <SelectValue>
                  {UPSCALE_MODELS.find((m) => m.value === model)?.label}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {UPSCALE_MODELS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
    </div>
  );
}

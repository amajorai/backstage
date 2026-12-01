import { Button } from "@repo/ui/button";
import { Label } from "@repo/ui/label";
import { Switch } from "@repo/ui/switch";
import {
  type ExportFormat,
  PIXEL_RATIOS,
  type PixelRatio,
  type Size,
  supportsPixelRatio,
  supportsTransparency,
} from "@/lib/export-options";
import { click as playClick, switchOff, switchOn } from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface ExportOutputOptionsProps {
  format: ExportFormat;
  pixelRatio: PixelRatio;
  onPixelRatioChange: (ratio: PixelRatio) => void;
  transparentBackground: boolean;
  onTransparentBackgroundChange: (transparent: boolean) => void;
  /** Pixel size of the exported file for the current choices. */
  outputSize: Size;
}

/** Size (1x / 2x / 3x) and transparent background rows of the Export dialog. */
export function ExportOutputOptions({
  format,
  pixelRatio,
  onPixelRatioChange,
  transparentBackground,
  onTransparentBackgroundChange,
  outputSize,
}: ExportOutputOptionsProps) {
  const showSize = supportsPixelRatio(format);
  const showTransparency = supportsTransparency(format);
  if (!(showSize || showTransparency)) {
    return null;
  }
  return (
    <div className="space-y-4">
      {showSize && (
        <div>
          <span className="mb-2 flex justify-between font-medium text-sm">
            <span>Size</span>
            <span className="text-muted-foreground">
              {outputSize.width} × {outputSize.height} px
            </span>
          </span>
          <div className="flex gap-2">
            {PIXEL_RATIOS.map((ratio) => (
              <Button
                className={cn(
                  "flex-1",
                  pixelRatio === ratio
                    ? "bg-foreground text-background hover:bg-foreground/90"
                    : "border-0"
                )}
                key={ratio}
                onClick={() => {
                  playClick();
                  onPixelRatioChange(ratio);
                }}
                size="sm"
                variant={pixelRatio === ratio ? "secondary" : "outline"}
              >
                {ratio}x
              </Button>
            ))}
          </div>
        </div>
      )}
      {showTransparency && (
        <div className="flex items-center justify-between">
          <div>
            <Label className="font-medium text-sm" htmlFor="export-transparent">
              Transparent background
            </Label>
            <p className="text-muted-foreground text-xs">
              Leaves out the page background
            </p>
          </div>
          <Switch
            checked={transparentBackground}
            id="export-transparent"
            onCheckedChange={(checked) => {
              if (checked) {
                switchOn();
              } else {
                switchOff();
              }
              onTransparentBackgroundChange(checked);
            }}
          />
        </div>
      )}
    </div>
  );
}

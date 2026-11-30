import { useState } from "react";
import {
  ColorPicker,
  ColorPickerContent,
  ColorPickerTrigger,
} from "@/components/ui/color-picker";
import { ColorPickerArea } from "@/components/ui/color-picker/area";
import { ColorPickerEyeDropper } from "@/components/ui/color-picker/eye-dropper";
import { ColorPickerFormatSelect } from "@/components/ui/color-picker/format-select";
import { ColorPickerInput } from "@/components/ui/color-picker/input";
import { ColorPickerHueSlider } from "@/components/ui/color-picker/sliders";
import * as sounds from "@/lib/sounds";

interface ColorSwapGridProps {
  title: string;
  /** The original colors, one swatch each. */
  colors: string[];
  /** Original color to its replacement. */
  colorMap: Record<string, string>;
  onColorChange: (original: string, color: string) => void;
  /** Click sound when a swatch opens its picker. */
  openSound?: boolean;
}

/**
 * A grid of swatches, one per original color, each opening a picker for its
 * replacement. Only one picker is open at a time.
 */
export function ColorSwapGrid({
  title,
  colors,
  colorMap,
  onColorChange,
  openSound = false,
}: ColorSwapGridProps) {
  const [openColor, setOpenColor] = useState<string | null>(null);

  return (
    <div>
      <label className="mb-2 block text-muted-foreground text-xs">
        {title}
      </label>
      <div className="flex flex-wrap gap-2">
        {colors.map((original) => {
          const color = colorMap[original] ?? original;
          return (
            <ColorPicker
              key={original}
              onOpenChange={(open) => {
                if (open && openSound) {
                  sounds.click();
                }
                setOpenColor(open ? original : null);
              }}
              onValueChange={(value) => onColorChange(original, value)}
              open={openColor === original}
              value={color}
            >
              <ColorPickerTrigger
                className="size-7 rounded border border-border p-0 shadow-sm transition-transform hover:scale-110"
                title={`Change color: ${color}`}
              >
                <div
                  className="size-full rounded"
                  style={{ backgroundColor: color }}
                />
              </ColorPickerTrigger>
              <ColorPickerContent>
                <ColorPickerArea />
                <ColorPickerHueSlider />
                <div className="flex items-center gap-2">
                  <ColorPickerEyeDropper />
                  <ColorPickerInput className="flex-1" withoutAlpha />
                  <ColorPickerFormatSelect />
                </div>
              </ColorPickerContent>
            </ColorPicker>
          );
        })}
      </div>
    </div>
  );
}

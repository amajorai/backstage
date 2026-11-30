"use client";

import { ColorPickerContent } from "@/components/ui/color-picker";
import { ColorPickerArea } from "./area";
import { ColorPickerEyeDropper } from "./eye-dropper";
import { ColorPickerInput } from "./input";
import { ColorPickerAlphaSlider, ColorPickerHueSlider } from "./sliders";

/** Row classes for the slider row and the input row of the panel. */
const PANEL_LAYOUTS = {
  /** Sliders stacked, with extra space above each row (editor panels). */
  stacked: {
    sliders: "mt-4 flex flex-col gap-2",
    actions: "mt-4 flex items-center gap-2",
  },
  /** Hue and alpha sliders side by side (settings). */
  inline: { sliders: "flex gap-2", actions: "flex gap-2" },
} as const;

interface ColorPickerPanelProps {
  layout?: keyof typeof PANEL_LAYOUTS;
}

/**
 * The standard picker popover body: saturation area, hue and alpha sliders,
 * the text input and the eye dropper.
 */
export function ColorPickerPanel({
  layout = "stacked",
}: ColorPickerPanelProps) {
  const rows = PANEL_LAYOUTS[layout];
  return (
    <ColorPickerContent>
      <ColorPickerArea className="h-40 w-full rounded-md border" />
      <div className={rows.sliders}>
        <ColorPickerHueSlider />
        <ColorPickerAlphaSlider />
      </div>
      <div className={rows.actions}>
        <ColorPickerInput />
        <ColorPickerEyeDropper />
      </div>
    </ColorPickerContent>
  );
}

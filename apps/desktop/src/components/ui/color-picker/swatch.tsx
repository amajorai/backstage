"use client";

import { Slot as SlotPrimitive } from "radix-ui";
import type { CSSProperties } from "react";
import type { DivProps } from "@/components/ui/primitive-props";
import { cn } from "@/lib/utils";
import { type ColorValue, colorToString } from "./color-convert";
import {
  selectColor,
  selectFormat,
  useColorPickerContext,
  useColorPickerState,
} from "./store";

const SWATCH_NAME = "ColorPickerSwatch";

/** Solid colors fill the swatch; see-through ones sit on a checkerboard. */
function swatchBackground(color: ColorValue): CSSProperties {
  const colorString = `rgba(${color.r}, ${color.g}, ${color.b}, ${color.a})`;
  if (color.a < 1) {
    return {
      background: `linear-gradient(${colorString}, ${colorString}), repeating-conic-gradient(#ccc 0% 25%, #fff 0% 50%) 0% 50% / 8px 8px`,
    };
  }
  return { backgroundColor: colorString };
}

/** A square showing the picker's current color. */
export function ColorPickerSwatch(props: DivProps) {
  const { asChild, className, ...swatchProps } = props;

  const { disabled } = useColorPickerContext(SWATCH_NAME);
  const color = useColorPickerState(SWATCH_NAME, selectColor);
  const format = useColorPickerState(SWATCH_NAME, selectFormat);

  const SwatchPrimitive = asChild ? SlotPrimitive.Slot : "div";

  return (
    <SwatchPrimitive
      aria-label={`Current color: ${colorToString(color, format)}`}
      data-slot="color-picker-swatch"
      role="img"
      {...swatchProps}
      className={cn(
        "box-border size-8 rounded-sm border shadow-sm",
        disabled && "opacity-50",
        className
      )}
      style={{ ...swatchBackground(color), forcedColorAdjust: "none" }}
    />
  );
}

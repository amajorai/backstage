"use client";

import { Button } from "@repo/ui/button";
import { PipetteIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { hexToRgb } from "./color-convert";
import { commitRgb, useColorPickerContext } from "./store";

/**
 * @see https://gist.github.com/bkrmendy/f4582173f50fab209ddfef1377ab31e3
 */
interface EyeDropper {
  open: (options?: { signal?: AbortSignal }) => Promise<{ sRGBHex: string }>;
}

declare global {
  interface Window {
    EyeDropper?: {
      new (): EyeDropper;
    };
  }
}

/** Picks a color from the screen; renders nothing where EyeDropper is missing. */
export function ColorPickerEyeDropper(props: ComponentProps<typeof Button>) {
  const { size: sizeProp, children, disabled, ...buttonProps } = props;

  const context = useColorPickerContext("ColorPickerEyeDropper");

  if (typeof window === "undefined" || !window.EyeDropper) {
    return null;
  }
  const EyeDropperApi = window.EyeDropper;

  const onEyeDropper = async () => {
    try {
      const result = await new EyeDropperApi().open();
      if (result.sRGBHex) {
        const { store } = context;
        const alpha = store.getState().color.a ?? 1;
        commitRgb(store, hexToRgb(result.sRGBHex, alpha));
      }
    } catch (error) {
      console.warn("EyeDropper error:", error);
    }
  };

  return (
    <Button
      data-slot="color-picker-eye-dropper"
      {...buttonProps}
      disabled={disabled || context.disabled}
      onClick={onEyeDropper}
      size={sizeProp ?? (children ? "default" : "icon")}
      variant="outline"
    >
      {children ?? <PipetteIcon />}
    </Button>
  );
}

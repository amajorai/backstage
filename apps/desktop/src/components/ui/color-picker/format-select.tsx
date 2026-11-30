"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { type ColorFormat, colorFormats } from "./color-convert";
import {
  selectFormat,
  useColorPickerContext,
  useColorPickerState,
} from "./store";

const FORMAT_SELECT_NAME = "ColorPickerFormatSelect";

interface ColorPickerFormatSelectProps
  extends Omit<ComponentProps<typeof Select>, "value" | "onValueChange">,
    Pick<ComponentProps<typeof SelectTrigger>, "size" | "className"> {}

/** Switches the input between HEX, RGB, HSL and HSB. */
export function ColorPickerFormatSelect(props: ColorPickerFormatSelectProps) {
  const { size, disabled, className, ...selectProps } = props;

  const context = useColorPickerContext(FORMAT_SELECT_NAME);
  const format = useColorPickerState(FORMAT_SELECT_NAME, selectFormat);

  return (
    <Select
      data-slot="color-picker-format-select"
      {...selectProps}
      disabled={disabled || context.disabled}
      onValueChange={(value) =>
        context.store.setState("format", value as ColorFormat)
      }
      value={format}
    >
      <SelectTrigger
        className={cn(className)}
        data-slot="color-picker-format-select-trigger"
        size={size ?? "sm"}
      >
        <SelectValue>{format.toUpperCase()}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {colorFormats.map((option) => (
          <SelectItem key={option} value={option}>
            {option.toUpperCase()}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

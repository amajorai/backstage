"use client";

import { Input } from "@repo/ui/input";
import { cva, type VariantProps } from "class-variance-authority";
import type { ChangeEvent, ComponentProps } from "react";
import { cn } from "@/lib/utils";
import {
  CHANNEL_FORMATS,
  type ChannelFormat,
  parseChannelInput,
} from "./channel-formats";
import {
  type ColorValue,
  type HSVColorValue,
  parseColorString,
  rgbToHex,
} from "./color-convert";
import {
  commitRgb,
  selectColor,
  selectFormat,
  selectHsv,
  useColorPickerContext,
  useColorPickerState,
} from "./store";

const INPUT_NAME = "ColorPickerInput";

export interface ColorPickerInputProps
  extends Omit<ComponentProps<typeof Input>, "value" | "onChange" | "color"> {
  withoutAlpha?: boolean;
}

const inputGroupItemVariants = cva(
  "h-8 [-moz-appearance:textfield] focus-visible:z-10 focus-visible:ring-1 [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none",
  {
    variants: {
      position: {
        first: "rounded-e-none",
        middle: "-ms-px rounded-none border-l-0",
        last: "-ms-px rounded-s-none border-l-0",
        isolated: "",
      },
    },
    defaultVariants: {
      position: "isolated",
    },
  }
);

interface InputGroupItemProps
  extends ComponentProps<typeof Input>,
    VariantProps<typeof inputGroupItemVariants> {}

function InputGroupItem({
  className,
  position,
  ...props
}: InputGroupItemProps) {
  return (
    <Input
      className={cn(inputGroupItemVariants({ position, className }))}
      data-slot="color-picker-input"
      {...props}
    />
  );
}

type GroupPosition = "first" | "middle" | "last";

interface NumberInputProps extends ColorPickerInputProps {
  label: string;
  position: GroupPosition;
  max: number;
  placeholder: string;
  value: number;
  onValue: (value: number) => void;
}

/** One numeric field of an input group, accepting whole numbers 0 to `max`. */
function NumberInput({
  label,
  position,
  max,
  placeholder,
  value,
  onValue,
  ...inputProps
}: NumberInputProps) {
  const { disabled } = useColorPickerContext(INPUT_NAME);
  return (
    <InputGroupItem
      aria-label={label}
      position={position}
      {...inputProps}
      className="w-14"
      disabled={disabled}
      inputMode="numeric"
      max={String(max)}
      min="0"
      onChange={(event: ChangeEvent<HTMLInputElement>) => {
        const parsed = parseChannelInput(event.target.value, max);
        if (parsed !== null) {
          onValue(parsed);
        }
      }}
      pattern="[0-9]*"
      placeholder={placeholder}
      value={value}
    />
  );
}

interface FormatInputProps extends ColorPickerInputProps {
  color: ColorValue;
  hsv: HSVColorValue;
  onColorChange: (color: ColorValue) => void;
}

function HexInput({
  color,
  hsv: _hsv,
  onColorChange,
  withoutAlpha,
  className,
  ...inputProps
}: FormatInputProps) {
  const { disabled } = useColorPickerContext(INPUT_NAME);
  const hexInput = (position: "isolated" | "first", inputClass: string) => (
    <InputGroupItem
      aria-label="Hex color value"
      position={position}
      {...inputProps}
      className={inputClass}
      disabled={disabled}
      onChange={(event: ChangeEvent<HTMLInputElement>) => {
        const parsedColor = parseColorString(event.target.value);
        if (parsedColor) {
          onColorChange({ ...parsedColor, a: color.a ?? 1 });
        }
      }}
      placeholder="#000000"
      value={rgbToHex(color)}
    />
  );

  if (withoutAlpha) {
    return hexInput("isolated", cn("font-mono", className));
  }

  return (
    <div
      className={cn("flex items-center", className)}
      data-slot="color-picker-input-wrapper"
    >
      {hexInput("first", "flex-1 font-mono")}
      <NumberInput
        {...inputProps}
        label="Alpha transparency percentage"
        max={100}
        onValue={(alpha) => onColorChange({ ...color, a: alpha / 100 })}
        placeholder="100"
        position="last"
        value={Math.round((color.a ?? 1) * 100)}
      />
    </div>
  );
}

/** Three channel fields (RGB, HSL or HSB) and an optional alpha field. */
function ChannelInputs({
  format,
  color,
  hsv,
  onColorChange,
  withoutAlpha,
  className,
  ...inputProps
}: FormatInputProps & { format: ChannelFormat }) {
  const spec = CHANNEL_FORMATS[format];
  const values = spec.read(color, hsv);
  const lastChannel = spec.channels.length - 1;

  return (
    <div
      className={cn("flex items-center", className)}
      data-slot="color-picker-input-wrapper"
    >
      {spec.channels.map((channel, index) => {
        let position: GroupPosition = "middle";
        if (index === 0) {
          position = "first";
        } else if (index === lastChannel && withoutAlpha) {
          position = "last";
        }
        return (
          <NumberInput
            key={channel.key}
            {...inputProps}
            label={channel.label}
            max={channel.max}
            onValue={(value) =>
              onColorChange(spec.write(color, hsv, channel.key, value))
            }
            placeholder="0"
            position={position}
            value={values[channel.key] ?? 0}
          />
        );
      })}
      {!withoutAlpha && (
        <NumberInput
          {...inputProps}
          label="Alpha transparency percentage"
          max={100}
          onValue={(alpha) =>
            onColorChange(spec.writeAlpha(color, hsv, alpha / 100))
          }
          placeholder="100"
          position="last"
          value={Math.round(spec.readAlpha(color, hsv) * 100)}
        />
      )}
    </div>
  );
}

/** Text fields for the current format: hex, or RGB, HSL or HSB channels. */
export function ColorPickerInput(props: ColorPickerInputProps) {
  const { store } = useColorPickerContext(INPUT_NAME);
  const color = useColorPickerState(INPUT_NAME, selectColor);
  const format = useColorPickerState(INPUT_NAME, selectFormat);
  const hsv = useColorPickerState(INPUT_NAME, selectHsv);

  const shared = {
    color,
    hsv,
    onColorChange: (next: ColorValue) => commitRgb(store, next),
    ...props,
  };

  if (format === "hex") {
    return <HexInput {...shared} />;
  }
  return <ChannelInputs format={format} {...shared} />;
}

"use client";

import { Slider as SliderPrimitive } from "radix-ui";
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  useCallback,
} from "react";
import { cn } from "@/lib/utils";
import {
  commitAlpha,
  commitHsv,
  selectColor,
  selectHsv,
  useColorPickerContext,
  useColorPickerState,
} from "./store";
import { CHECKERBOARD_IMAGE } from "./swatch-style";

type SliderRootProps = ComponentProps<typeof SliderPrimitive.Root>;

const HUE_TRACK_CLASS =
  "bg-[linear-gradient(to_right,#ff0000_0%,#ffff00_16.66%,#00ff00_33.33%,#00ffff_50%,#0000ff_66.66%,#ff00ff_83.33%,#ff0000_100%)]";

const CHECKERBOARD_TRACK_STYLE: CSSProperties = {
  background: CHECKERBOARD_IMAGE,
  backgroundSize: "8px 8px",
  backgroundPosition: "0 0, 0 4px, 4px -4px, -4px 0px",
};

interface ChannelSliderProps extends SliderRootProps {
  slot: string;
  max: number;
  value: number[];
  onValueChange: (values: number[]) => void;
  trackClassName?: string;
  trackStyle?: CSSProperties;
  /** Drawn inside the track, under the range. */
  trackOverlay?: ReactNode;
}

/** The slider shell shared by the hue and alpha sliders. */
function ChannelSlider({
  slot,
  className,
  max,
  value,
  onValueChange,
  trackClassName,
  trackStyle,
  trackOverlay,
  ...sliderProps
}: ChannelSliderProps) {
  const { disabled } = useColorPickerContext(slot);
  return (
    <SliderPrimitive.Root
      data-slot={slot}
      {...sliderProps}
      className={cn(
        "relative flex w-full touch-none select-none items-center",
        className
      )}
      disabled={disabled}
      max={max}
      onValueChange={onValueChange}
      step={1}
      value={value}
    >
      <SliderPrimitive.Track
        className={cn(
          "relative h-3 w-full grow overflow-hidden rounded-full",
          trackClassName
        )}
        style={trackStyle}
      >
        {trackOverlay}
        <SliderPrimitive.Range className="absolute h-full" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb className="block size-4 rounded-full border border-primary/50 bg-background shadow transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50" />
    </SliderPrimitive.Root>
  );
}

export function ColorPickerHueSlider(props: SliderRootProps) {
  const { store } = useColorPickerContext("ColorPickerHueSlider");
  const hsv = useColorPickerState("ColorPickerHueSlider", selectHsv);

  const onValueChange = useCallback(
    (values: number[]) => commitHsv(store, { ...hsv, h: values[0] ?? 0 }),
    [hsv, store]
  );

  return (
    <ChannelSlider
      {...props}
      max={360}
      onValueChange={onValueChange}
      slot="color-picker-hue-slider"
      trackClassName={HUE_TRACK_CLASS}
      value={[hsv.h]}
    />
  );
}

export function ColorPickerAlphaSlider(props: SliderRootProps) {
  const { store } = useColorPickerContext("ColorPickerAlphaSlider");
  const color = useColorPickerState("ColorPickerAlphaSlider", selectColor);

  const onValueChange = useCallback(
    (values: number[]) => commitAlpha(store, (values[0] ?? 0) / 100),
    [store]
  );

  return (
    <ChannelSlider
      {...props}
      max={100}
      onValueChange={onValueChange}
      slot="color-picker-alpha-slider"
      trackOverlay={
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background: `linear-gradient(to right, transparent, rgb(${color.r}, ${color.g}, ${color.b}))`,
          }}
        />
      }
      trackStyle={CHECKERBOARD_TRACK_STYLE}
      value={[Math.round(color.a * 100)]}
    />
  );
}

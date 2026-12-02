"use client";

import { Slot as SlotPrimitive } from "radix-ui";
import { type PointerEvent, useCallback, useRef } from "react";
import type { DivProps } from "@/components/ui/primitive-props";
import { useAsRef } from "@/hooks/use-as-ref";
import { useComposedRefs } from "@/lib/compose-refs";
import { cn } from "@/lib/utils";
import { clamp } from "@/studio/lib/math";
import { hsvToRgb } from "./color-convert";
import {
  commitHsv,
  selectHsv,
  useColorPickerContext,
  useColorPickerState,
} from "./store";

const AREA_NAME = "ColorPickerArea";

/** Saturation (x) and value (y, bottom is 0) square for the current hue. */
export function ColorPickerArea(props: DivProps) {
  const {
    asChild,
    onPointerDown: onPointerDownProp,
    onPointerMove: onPointerMoveProp,
    onPointerUp: onPointerUpProp,
    className,
    ref,
    ...areaProps
  } = props;

  const propsRef = useAsRef({
    onPointerDown: onPointerDownProp,
    onPointerMove: onPointerMoveProp,
    onPointerUp: onPointerUpProp,
  });

  const { store, disabled } = useColorPickerContext(AREA_NAME);
  const hsv = useColorPickerState(AREA_NAME, selectHsv);

  const isDraggingRef = useRef(false);
  const areaRef = useRef<HTMLDivElement>(null);
  const composedRef = useComposedRefs(ref, areaRef);

  const updateColorFromPosition = useCallback(
    (clientX: number, clientY: number) => {
      if (!areaRef.current) {
        return;
      }
      const rect = areaRef.current.getBoundingClientRect();
      const x = clamp((clientX - rect.left) / rect.width, 0, 1);
      const y = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
      commitHsv(store, {
        h: hsv.h,
        s: Math.round(x * 100),
        v: Math.round(y * 100),
        a: hsv.a,
      });
    },
    [hsv, store]
  );

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (disabled) {
        return;
      }
      propsRef.current.onPointerDown?.(event);
      if (event.defaultPrevented) {
        return;
      }

      isDraggingRef.current = true;
      areaRef.current?.setPointerCapture(event.pointerId);
      updateColorFromPosition(event.clientX, event.clientY);
    },
    [disabled, updateColorFromPosition, propsRef]
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      propsRef.current.onPointerMove?.(event);
      if (event.defaultPrevented) {
        return;
      }
      if (isDraggingRef.current) {
        updateColorFromPosition(event.clientX, event.clientY);
      }
    },
    [updateColorFromPosition, propsRef]
  );

  const onPointerUp = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      propsRef.current.onPointerUp?.(event);
      if (event.defaultPrevented) {
        return;
      }

      isDraggingRef.current = false;
      areaRef.current?.releasePointerCapture(event.pointerId);
    },
    [propsRef]
  );

  const pureHue = hsvToRgb({ h: hsv.h, s: 100, v: 100, a: 1 });
  const AreaPrimitive = asChild ? SlotPrimitive.Slot : "div";

  return (
    <AreaPrimitive
      data-slot="color-picker-area"
      {...areaProps}
      className={cn(
        "relative h-40 w-full cursor-crosshair touch-none rounded-sm border",
        disabled && "pointer-events-none opacity-50",
        className
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      ref={composedRef}
    >
      <div className="absolute inset-0 overflow-hidden rounded-sm">
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: `rgb(${pureHue.r}, ${pureHue.g}, ${pureHue.b})`,
          }}
        />
        <div
          className="absolute inset-0"
          style={{ background: "linear-gradient(to right, #fff, transparent)" }}
        />
        <div
          className="absolute inset-0"
          style={{
            background: "linear-gradient(to bottom, transparent, #000)",
          }}
        />
      </div>
      <div
        className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm"
        style={{ left: `${hsv.s}%`, top: `${100 - hsv.v}%` }}
      />
    </AreaPrimitive>
  );
}

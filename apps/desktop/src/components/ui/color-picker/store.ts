import { type ComponentProps, createContext, useContext } from "react";
import {
  createExternalStore,
  type ExternalStore,
  useExternalStoreSelector,
} from "@/hooks/use-external-store";
import {
  type ColorFormat,
  type ColorValue,
  colorToString,
  type HSVColorValue,
  hsvToRgb,
  rgbToHsv,
} from "./color-convert";

export interface DivProps extends ComponentProps<"div"> {
  asChild?: boolean;
}

export type Direction = "ltr" | "rtl";

export interface ColorPickerState {
  color: ColorValue;
  hsv: HSVColorValue;
  open: boolean;
  format: ColorFormat;
}

export type ColorPickerStore = ExternalStore<ColorPickerState>;

export interface ColorPickerCallbacks {
  onValueChange?: (value: string) => void;
  onOpenChange?: (open: boolean) => void;
  onFormatChange?: (format: ColorFormat) => void;
}

/**
 * The picker store. A user change to `color` or `hsv` reports the color as a
 * string in the current format; `open` and `format` report themselves.
 * `getCallbacks` is read on every change so the latest props are used.
 */
export function createColorPickerStore(
  initialState: ColorPickerState,
  getCallbacks: () => ColorPickerCallbacks
): ColorPickerStore {
  const store: ColorPickerStore = createExternalStore(
    initialState,
    (key, value) => {
      const callbacks = getCallbacks();
      const { format } = store.getState();
      if (key === "color") {
        callbacks.onValueChange?.(colorToString(value as ColorValue, format));
      } else if (key === "hsv") {
        callbacks.onValueChange?.(
          colorToString(hsvToRgb(value as HSVColorValue), format)
        );
      } else if (key === "open") {
        callbacks.onOpenChange?.(value as boolean);
      } else if (key === "format") {
        callbacks.onFormatChange?.(value as ColorFormat);
      }
    }
  );
  return store;
}

/** A new RGB color (inputs, eye dropper): color first, then its HSV. */
export function commitRgb(store: ColorPickerStore, color: ColorValue) {
  store.setState("color", color);
  store.setState("hsv", rgbToHsv(color));
}

/** A new HSV color (area, hue slider): HSV first, then its RGB. */
export function commitHsv(store: ColorPickerStore, hsv: HSVColorValue) {
  store.setState("hsv", hsv);
  store.setState("color", hsvToRgb(hsv));
}

/** A new alpha (0 to 1) on both the RGB and the HSV color. */
export function commitAlpha(store: ColorPickerStore, alpha: number) {
  const { color, hsv } = store.getState();
  store.setState("color", { ...color, a: alpha });
  store.setState("hsv", { ...hsv, a: alpha });
}

export interface ColorPickerContextValue {
  store: ColorPickerStore;
  dir: Direction;
  disabled?: boolean;
  inline?: boolean;
  readOnly?: boolean;
  required?: boolean;
}

export const ColorPickerContext = createContext<ColorPickerContextValue | null>(
  null
);

export function useColorPickerContext(consumerName: string) {
  const context = useContext(ColorPickerContext);
  if (!context) {
    throw new Error(`\`${consumerName}\` must be used within \`ColorPicker\``);
  }
  return context;
}

/** Subscribes a picker part to one slice of the picker state. */
export function useColorPickerState<T>(
  consumerName: string,
  selector: (state: ColorPickerState) => T
): T {
  const { store } = useColorPickerContext(consumerName);
  return useExternalStoreSelector(store, selector);
}

export const selectColor = (state: ColorPickerState) => state.color;
export const selectHsv = (state: ColorPickerState) => state.hsv;
export const selectFormat = (state: ColorPickerState) => state.format;

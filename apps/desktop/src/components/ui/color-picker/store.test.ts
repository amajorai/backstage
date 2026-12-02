import { describe, expect, test } from "bun:test";
import { hexToRgb, rgbToHsv } from "./color-convert";
import {
  commitAlpha,
  commitHsv,
  commitRgb,
  createColorPickerStore,
} from "./store";

function setup(format: "hex" | "rgb" = "hex") {
  const calls: string[] = [];
  const color = hexToRgb("#000000");
  const store = createColorPickerStore(
    { color, hsv: rgbToHsv(color), open: false, format },
    () => ({
      onValueChange: (value) => calls.push(`value ${value}`),
      onOpenChange: (open) => calls.push(`open ${open}`),
      onFormatChange: (next) => calls.push(`format ${next}`),
    })
  );
  return { store, calls };
}

describe("createColorPickerStore", () => {
  test("reports color, hsv, open and format changes", () => {
    const { store, calls } = setup("rgb");
    store.setState("open", true);
    store.setState("color", { r: 1, g: 2, b: 3, a: 1 });
    store.setState("hsv", { h: 0, s: 100, v: 100, a: 0.5 });
    store.setState("format", "hex");
    expect(calls).toEqual([
      "open true",
      "value rgb(1, 2, 3)",
      "value rgba(255, 0, 0, 0.5)",
      "format hex",
    ]);
  });
});

describe("commit helpers", () => {
  test("commitRgb sets the color, then its hsv", () => {
    const { store, calls } = setup();
    commitRgb(store, { r: 255, g: 128, b: 0, a: 1 });
    expect(store.getState().hsv).toEqual({ h: 30, s: 100, v: 100, a: 1 });
    expect(calls).toEqual(["value #ff8000", "value #ff8000"]);
  });

  test("commitHsv sets the hsv, then its color", () => {
    const { store } = setup();
    commitHsv(store, { h: 240, s: 100, v: 100, a: 1 });
    expect(store.getState().color).toEqual({ r: 0, g: 0, b: 255, a: 1 });
  });

  test("commitAlpha sets the alpha on both colors", () => {
    const { store } = setup();
    commitAlpha(store, 0.4);
    expect(store.getState().color.a).toBe(0.4);
    expect(store.getState().hsv.a).toBe(0.4);
  });
});

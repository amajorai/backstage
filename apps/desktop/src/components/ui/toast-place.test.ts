import { describe, expect, test } from "bun:test";
import { type Box, findToastPlace, HOME } from "./toast-place";

/** A dialog in the middle of a window, as Backstage centres them. */
const centred = (
  [width, height]: [number, number],
  [wide, tall]: [number, number]
): Box => ({
  bottom: (height + tall) / 2,
  left: (width - wide) / 2,
  right: (width + wide) / 2,
  top: (height - tall) / 2,
});

const place = (
  size: [number, number],
  dialogs: Box[],
  {
    controls = [],
    trayHeight = 60,
  }: { controls?: Box[]; trayHeight?: number } = {}
) =>
  findToastPlace({
    controls: () => controls,
    dialogs,
    trayHeight,
    window: { height: size[1], width: size[0] },
  });

describe("where a toast goes", () => {
  test("the usual place without a dialog, and under a small one", () => {
    expect(place([1024, 768], [])).toEqual(HOME);
    const confirm = centred([1024, 768], [448, 200]);
    expect(place([1024, 768], [confirm])).toEqual(HOME);
  });

  test("beside the Export dialog of a 1024 x 768 window, in the room there", () => {
    const dialog = centred([1024, 768], [448, 736]);
    expect(place([1024, 768], [dialog])).toEqual({
      low: false,
      position: "bottom-left",
      strip: 268,
    });
  });

  test("still beside it in the smallest window, 900 x 600", () => {
    const dialog = centred([900, 600], [448, 568]);
    expect(place([900, 600], [dialog]).strip).toBe(206);
  });

  test("a tall message moves off a dialog that a short one clears", () => {
    const dialog = centred([1280, 800], [512, 500]);
    expect(place([1280, 800], [dialog])).toEqual(HOME);
    expect(place([1280, 800], [dialog], { trayHeight: 140 }).position).toBe(
      "bottom-left"
    );
  });

  test("under Settings, which is too wide to sit beside", () => {
    const dialog = centred([1024, 768], [860, 600]);
    expect(place([1024, 768], [dialog])).toEqual({ ...HOME, low: true });
  });

  test("on the free side when the dialog belongs to the left pane", () => {
    const dialog = { bottom: 760, left: 20, right: 468, top: 60 };
    expect(place([1024, 768], [dialog])).toEqual({
      low: false,
      position: "bottom-right",
      strip: 536,
    });
  });

  test("above a phone drawer", () => {
    const drawer = { bottom: 760, left: 8, right: 592, top: 380 };
    expect(place([600, 768], [drawer]).position).toBe("top-center");
  });

  test("off the buttons of a dialog that fills the window", () => {
    const dialog = { bottom: 590, left: 10, right: 890, top: 10 };
    const footer = { bottom: 575, left: 380, right: 870, top: 500 };
    const close = { bottom: 60, left: 840, right: 870, top: 30 };
    expect(
      place([900, 600], [dialog], { controls: [close, footer] }).position
    ).toBe("top-center");
    expect(
      place([900, 600], [dialog], {
        controls: [
          close,
          footer,
          { bottom: 60, left: 460, right: 600, top: 30 },
        ],
      }).position
    ).toBe("top-left");
  });
});

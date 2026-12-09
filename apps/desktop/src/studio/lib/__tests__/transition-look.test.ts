import { describe, expect, test } from "bun:test";
import {
  revealRect,
  type SideLook,
  sideRect,
  TRANSITION_LABELS,
  TRANSITION_TYPES,
  transitionLook,
  ZOOM_IN_START,
  ZOOM_OUT_GROWTH,
} from "@/studio/lib/transition-look";

const VIDEO = { x: 100, y: 50, width: 800, height: 400 };

const plain: SideLook = {
  alpha: 1,
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  reveal: null,
};

describe("transition list", () => {
  test("every type has a label and appears once", () => {
    expect(new Set(TRANSITION_TYPES).size).toBe(TRANSITION_TYPES.length);
    expect(Object.keys(TRANSITION_LABELS).sort()).toEqual(
      [...TRANSITION_TYPES].sort()
    );
  });

  test("every type starts on the outgoing clip and ends on the incoming one", () => {
    for (const type of TRANSITION_TYPES) {
      const start = transitionLook(type, 0);
      const end = transitionLook(type, 1);
      // At the start the outgoing picture fills the rect untouched.
      expect(start.from).toEqual(plain);
      expect(start.overlay?.alpha ?? 0).toBe(0);
      // At the end the incoming picture fills the rect untouched.
      expect(end.to.alpha).toBe(1);
      expect(sideRect(VIDEO, end.to)).toEqual(VIDEO);
      const shown = revealRect(sideRect(VIDEO, end.to), end.to);
      expect(shown === null || shown.width === VIDEO.width).toBe(true);
      expect(end.overlay?.alpha ?? 0).toBe(0);
    }
  });

  test("progress outside 0..1 or not a number is clamped", () => {
    expect(transitionLook("crossfade", -1)).toEqual(
      transitionLook("crossfade", 0)
    );
    expect(transitionLook("crossfade", 4)).toEqual(
      transitionLook("crossfade", 1)
    );
    expect(transitionLook("crossfade", Number.NaN)).toEqual(
      transitionLook("crossfade", 0)
    );
  });
});

describe("fades", () => {
  test("a crossfade fades the incoming clip in linearly over the outgoing one", () => {
    const look = transitionLook("crossfade", 0.25);
    expect(look.from).toEqual(plain);
    expect(look.to).toEqual({ ...plain, alpha: 0.25 });
    expect(look.overlay).toBeNull();
  });

  test("a dip to black darkens the outgoing clip, then lifts off the incoming one", () => {
    const quarter = transitionLook("dip-black", 0.25);
    expect(quarter.from.alpha).toBe(1);
    expect(quarter.to.alpha).toBe(0);
    expect(quarter.overlay).toEqual({ color: "#000000", alpha: 0.5 });

    const middle = transitionLook("dip-black", 0.5);
    expect(middle.from.alpha).toBe(0);
    expect(middle.to.alpha).toBe(1);
    expect(middle.overlay).toEqual({ color: "#000000", alpha: 1 });

    const late = transitionLook("dip-black", 0.75);
    expect(late.to.alpha).toBe(1);
    expect(late.overlay).toEqual({ color: "#000000", alpha: 0.5 });
  });

  test("a dip to white uses white", () => {
    expect(transitionLook("dip-white", 0.5).overlay).toEqual({
      color: "#ffffff",
      alpha: 1,
    });
  });
});

describe("motion", () => {
  test("slides push both pictures together, eased", () => {
    const cases = [
      ["slide-left", -1, 0],
      ["slide-right", 1, 0],
      ["slide-up", 0, -1],
      ["slide-down", 0, 1],
    ] as const;
    for (const [type, dx, dy] of cases) {
      const middle = transitionLook(type, 0.5);
      // easeInOutCubic(0.5) is 0.5: each picture is half way.
      expect(middle.from.offsetX).toBeCloseTo(dx * 0.5);
      expect(middle.from.offsetY).toBeCloseTo(dy * 0.5);
      expect(middle.to.offsetX).toBeCloseTo(-dx * 0.5);
      expect(middle.to.offsetY).toBeCloseTo(-dy * 0.5);
      // The two pictures touch: the gap between them is one rect.
      const from = sideRect(VIDEO, middle.from);
      const to = sideRect(VIDEO, middle.to);
      expect(Math.abs(from.x - to.x)).toBeCloseTo(Math.abs(dx) * VIDEO.width);
      expect(Math.abs(from.y - to.y)).toBeCloseTo(Math.abs(dy) * VIDEO.height);
      // Eased: a quarter of the time moves less than a quarter of the way.
      const early = transitionLook(type, 0.25);
      expect(Math.abs(early.from.offsetX + early.from.offsetY)).toBeLessThan(
        0.25
      );
    }
  });

  test("a wipe to the left uncovers the incoming clip from the right edge", () => {
    const middle = transitionLook("wipe-left", 0.5);
    expect(middle.from).toEqual(plain);
    expect(middle.to.reveal?.from).toBeCloseTo(0.5);
    expect(middle.to.reveal?.to).toBe(1);
    const shown = revealRect(sideRect(VIDEO, middle.to), middle.to);
    expect(shown).toEqual({ x: 500, y: 50, width: 400, height: 400 });
  });

  test("a wipe to the right uncovers the incoming clip from the left edge", () => {
    const middle = transitionLook("wipe-right", 0.5);
    const shown = revealRect(sideRect(VIDEO, middle.to), middle.to);
    expect(shown).toEqual({ x: 100, y: 50, width: 400, height: 400 });
    expect(transitionLook("wipe-right", 0).to.reveal?.to).toBe(0);
  });

  test("a zoom grows the outgoing clip while the incoming one grows into place", () => {
    const middle = transitionLook("zoom", 0.5);
    expect(middle.from.scale).toBeCloseTo(1 + ZOOM_OUT_GROWTH * 0.5);
    expect(middle.from.alpha).toBe(1);
    expect(middle.to.scale).toBeCloseTo(
      ZOOM_IN_START + (1 - ZOOM_IN_START) / 2
    );
    expect(middle.to.alpha).toBeCloseTo(0.5);
    // Scaled about the centre of the video rect.
    const rect = sideRect(VIDEO, middle.from);
    expect(rect.x + rect.width / 2).toBeCloseTo(500);
    expect(rect.y + rect.height / 2).toBeCloseTo(250);
  });
});

describe("rectangles", () => {
  test("a side without changes fills the video rect", () => {
    expect(sideRect(VIDEO, plain)).toEqual(VIDEO);
    expect(revealRect(VIDEO, plain)).toBeNull();
  });

  test("offsets are fractions of the rect and scale is about its centre", () => {
    expect(sideRect(VIDEO, { ...plain, offsetX: -0.5, offsetY: 0.25 })).toEqual(
      { x: -300, y: 150, width: 800, height: 400 }
    );
    expect(sideRect(VIDEO, { ...plain, scale: 0.5 })).toEqual({
      x: 300,
      y: 150,
      width: 400,
      height: 200,
    });
  });

  test("a reveal band is clamped into the picture", () => {
    expect(
      revealRect(VIDEO, { ...plain, reveal: { from: -1, to: 2 } })
    ).toEqual(VIDEO);
    expect(
      revealRect(VIDEO, { ...plain, reveal: { from: 0.8, to: 0.2 } })?.width
    ).toBe(0);
  });
});

import { describe, expect, test } from "bun:test";
import { findBorder } from "@/studio/references/measure/border";
import { findCamera } from "@/studio/references/measure/camera";
import { measureColour } from "@/studio/references/measure/colour";
import { aspectOf, measureLayout } from "@/studio/references/measure/layout";
import type { Pixels, Rgb } from "@/studio/references/measure/pixels";
import { buildStillMap } from "@/studio/references/measure/still-map";
import {
  createImage,
  fillBox,
  fillRound,
  HEIGHT,
  hexDistance,
  scene,
  WIDTH,
} from "./synthetic";

const STILLS = 12;
const RECT = { left: 60, top: 30, right: WIDTH - 60, bottom: HEIGHT - 30 };
const PLAIN: Rgb = [30, 41, 59];

const mapOf = (still: (seed: number) => Pixels) =>
  buildStillMap(Array.from({ length: STILLS }, (_, index) => still(index + 1)));

type Paint = (x: number, y: number) => Rgb;

/** A moving picture with round corners on a background that stays. */
const framed = (background: Paint, radius: number) => (seed: number) => {
  const image = createImage(background);
  fillRound(image, RECT, radius, scene(seed, { base: [150, 120, 110] }));
  return image;
};

/** A CSS linear gradient over the whole frame. */
const gradient = (from: Rgb, to: Rgb, angle: number): Paint => {
  const turn = (angle * Math.PI) / 180;
  const dx = Math.sin(turn);
  const dy = -Math.cos(turn);
  const length = Math.abs(WIDTH * dx) + Math.abs(HEIGHT * dy);
  return (x, y) => {
    const at =
      ((x + 0.5 - WIDTH / 2) * dx + (y + 0.5 - HEIGHT / 2) * dy) / length + 0.5;
    return [
      from[0] + (to[0] - from[0]) * at,
      from[1] + (to[1] - from[1]) * at,
      from[2] + (to[2] - from[2]) * at,
    ];
  };
};

describe("findBorder", () => {
  test("measures a plain border and round corners", () => {
    const border = findBorder(mapOf(framed(() => PLAIN, 30)));
    expect(border?.padding).toBeCloseTo(30 / HEIGHT, 2);
    expect(Math.abs((border?.radius ?? 0) - 0.1)).toBeLessThan(0.02);
    expect(border?.background.type).toBe("color");
    if (border?.background.type === "color") {
      expect(hexDistance(border.background.color, PLAIN)).toBeLessThan(6);
    }
    expect(border?.confidence).toBeGreaterThan(0.8);
  });

  test("tells square corners from round ones", () => {
    const border = findBorder(mapOf(framed(() => PLAIN, 0)));
    expect(border?.radius).toBe(0);
  });

  test("reads the colours and the angle of a gradient", () => {
    const from: Rgb = [64, 96, 192];
    const to: Rgb = [192, 64, 128];
    for (const angle of [180, 135]) {
      const paint = gradient(from, to, angle);
      const background = findBorder(mapOf(framed(paint, 20)))?.background;
      expect(background?.type).toBe("gradient");
      if (background?.type === "gradient") {
        expect(Math.abs(background.angle - angle)).toBeLessThanOrEqual(4);
        expect(hexDistance(background.from, from)).toBeLessThan(16);
        expect(hexDistance(background.to, to)).toBeLessThan(16);
      }
    }
  });

  test("a soft shadow does not make the border narrower", () => {
    const light: Rgb = [205, 208, 215];
    const shaded: Paint = (x, y) => {
      const outX = Math.max(RECT.left - x, x - RECT.right, 0);
      const outY = Math.max(RECT.top - y, y - RECT.bottom, 0);
      const dark = 0.3 * Math.exp(-((Math.hypot(outX, outY) / 12) ** 2));
      return [
        light[0] * (1 - dark),
        light[1] * (1 - dark),
        light[2] * (1 - dark),
      ];
    };
    const border = findBorder(mapOf(framed(shaded, 0)));
    expect(border?.padding).toBeCloseTo(30 / HEIGHT, 2);
  });

  test("black bars are a background without padding", () => {
    const border = findBorder(
      mapOf((seed) => {
        const image = createImage(scene(seed));
        const bar = { left: 0, right: WIDTH };
        fillBox(image, { ...bar, top: 0, bottom: 45 }, [0, 0, 0]);
        fillBox(image, { ...bar, top: HEIGHT - 45, bottom: HEIGHT }, [0, 0, 0]);
        return image;
      })
    );
    expect(border?.padding).toBe(0);
    expect(border?.rect.top).toBe(45);
    expect(border?.background).toEqual({ type: "color", color: "#000000" });
  });

  test("a picture that fills the frame has no border", () => {
    expect(findBorder(mapOf((seed) => createImage(scene(seed))))).toBeNull();
  });
});

const BUBBLE = 90;
const MARGIN = 13;

/** A moving picture with a brighter one in the bottom right corner. */
const withCamera =
  (radius: number, moves = true) =>
  (seed: number) => {
    const image = createImage(scene(seed));
    fillRound(
      image,
      {
        left: WIDTH - MARGIN - BUBBLE,
        top: HEIGHT - MARGIN - BUBBLE,
        right: WIDTH - MARGIN,
        bottom: HEIGHT - MARGIN,
      },
      radius,
      scene(moves ? seed + 50 : 50, { base: [235, 225, 220] })
    );
    return image;
  };

describe("findCamera", () => {
  test("finds the shape, the size and the corner", () => {
    for (const [radius, shape] of [
      [BUBBLE / 2, "circle"],
      [BUBBLE * 0.22, "rounded"],
      [BUBBLE * 0.04, "square"],
    ] as const) {
      const camera = findCamera(mapOf(withCamera(radius)));
      expect(camera?.value.shape).toBe(shape);
      expect(camera?.value.corner).toBe("bottom-right");
      expect(
        Math.abs((camera?.value.size ?? 0) - BUBBLE / HEIGHT)
      ).toBeLessThan(0.02);
    }
  }, 30_000);

  test("a panel in which nothing moves is no camera", () => {
    expect(findCamera(mapOf(withCamera(BUBBLE * 0.04, false)))).toBeNull();
  });

  test("a plain moving picture has none", () => {
    expect(findCamera(mapOf((seed) => createImage(scene(seed))))).toBeNull();
  });
});

const FRAMES = Array.from({ length: STILLS }, (_, index) => ({
  atMs: index * 1000,
  name: `f_${index}.jpg`,
  burst: 0,
}));

describe("measureLayout", () => {
  test("names the shape of the video", () => {
    expect(aspectOf(1920, 1080)).toBe("16:9");
    expect(aspectOf(1080, 1920)).toBe("9:16");
    expect(aspectOf(1080, 1350)).toBe("4:5");
    expect(aspectOf(2560, 1080)).toBe("auto");
  });

  test("gives no border and no camera when none was found", () => {
    const size = { width: 1920, height: 1080 };
    const layout = measureLayout(size, null, null, FRAMES, STILLS);
    expect(layout?.value).toEqual({
      aspect: "16:9",
      padding: 0,
      radius: 0,
      background: { type: "none" },
      camera: null,
    });
    expect(layout?.moments).toHaveLength(3);
    expect(measureLayout(size, null, null, FRAMES, 2)).toBeNull();
  });
});

describe("measureColour", () => {
  test("measures light, contrast, warmth and the used colours", () => {
    const image = createImage((x) =>
      x < WIDTH / 2 ? [255, 255, 255] : [0, 0, 0]
    );
    const grey = measureColour([image], FRAMES, null)?.value;
    expect(grey?.brightness).toBeCloseTo(0.5, 1);
    expect(grey?.contrast).toBeCloseTo(1, 1);
    expect(grey?.saturation).toBe(0);
    expect([...(grey?.palette ?? [])].sort()).toEqual(["#000000", "#ffffff"]);

    const orange = measureColour(
      [createImage(() => [240, 140, 40])],
      FRAMES,
      null
    )?.value;
    expect(orange?.warmth).toBeGreaterThan(0.5);
    expect(orange?.saturation).toBeGreaterThan(0.7);
    expect(orange?.palette).toEqual(["#f08c28"]);
  });

  test("leaves the border out", () => {
    const image = createImage(() => [0, 0, 0]);
    fillBox(image, RECT, [200, 200, 200]);
    const colour = measureColour([image], FRAMES, RECT)?.value;
    expect(colour?.palette).toEqual(["#c8c8c8"]);
    expect(measureColour([], FRAMES, null)).toBeNull();
  });
});

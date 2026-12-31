// The size of an export: no chosen size stretches a picture, and a size that
// no file can have is refused.
import { describe, expect, test } from "bun:test";
import {
  fitSize,
  getOutputSize,
  getResolutionPresets,
  linkSize,
  planOutput,
  type Size,
} from "@/lib/export-options";
import { renderPageForExport } from "@/lib/export-render";
import { FakeCanvas } from "./fake-canvas";

const size = (width: number, height: number): Size => ({ width, height });
const fitted = (shape: Size, box: Size) =>
  getOutputSize(fitSize(shape, box), 1);

describe("fit a design into a size", () => {
  test("another shape gets the largest size of its own shape", () => {
    expect(fitted(size(1000, 1000), size(1920, 1080))).toEqual(
      size(1080, 1080)
    );
    expect(fitted(size(1080, 1920), size(1920, 1080))).toEqual(size(608, 1080));
    expect(fitted(size(300, 200), size(1200, 1200))).toEqual(size(1200, 800));
  });

  test("a size that is only rounded to whole pixels stays as it is", () => {
    expect(fitted(size(1920, 1080), size(854, 480))).toEqual(size(854, 480));
    expect(fitted(size(1080, 1920), size(480, 854))).toEqual(size(480, 854));
    expect(fitted(size(5000, 100), size(1024, 20))).toEqual(size(1024, 20));
    expect(fitted(size(100, 5000), size(20, 1024))).toEqual(size(20, 1024));
  });

  test("a size that was fitted before does not change again", () => {
    for (const shape of [size(1920, 1100), size(777, 333), size(100, 5000)]) {
      for (const box of [size(1920, 1080), size(101, 57), size(480, 854)]) {
        for (const ratio of [1, 2, 3]) {
          const once = getOutputSize(fitSize(shape, box), ratio);
          expect(fitted(shape, once)).toEqual(once);
        }
      }
    }
  });
});

describe("custom size of one design", () => {
  test("the other side follows the typed one", () => {
    expect(linkSize(size(1920, 1080), "width", 1280)).toEqual(size(1280, 720));
    expect(linkSize(size(1080, 1350), "height", 675)).toEqual(size(540, 675));
  });

  test("an emptied field leaves no size, not 0 or 1", () => {
    expect(linkSize(size(1920, 1080), "width", null)).toEqual({
      width: null,
      height: null,
    });
  });
});

describe("the file of the chosen size", () => {
  const plan = (over: Partial<Parameters<typeof planOutput>[0]>) =>
    planOutput({
      box: size(1920, 1080),
      format: "png",
      pixelRatio: 1,
      shape: size(1920, 1080),
      ...over,
    });

  test("has the shape of the design, times the pixel ratio and upscale", () => {
    expect(plan({ shape: size(1920, 1100) }).fileSize).toEqual(
      size(1885, 1080)
    );
    expect(plan({ pixelRatio: 2 }).fileSize).toEqual(size(3840, 2160));
    expect(plan({ upscale: 4 }).fileSize).toEqual(size(7680, 4320));
    // 101 x 56.8: the ratio applies before the sides become whole
    expect(plan({ box: size(101, 57), pixelRatio: 3 }).fileSize).toEqual(
      size(303, 170)
    );
  });

  test("SVG and animations get whole pixels and no pixel ratio", () => {
    for (const format of ["svg", "gif", "mp4"] as const) {
      const { dims, fileSize } = plan({
        box: size(101, 57),
        format,
        pixelRatio: 3,
      });
      expect(dims).toEqual(size(101, 57));
      expect(fileSize).toEqual(size(101, 57));
    }
  });

  test("several images: the size is the box for each of them", () => {
    expect(plan({ pixelRatio: 2, shape: null })).toEqual({
      dims: size(1920, 1080),
      fileSize: size(3840, 2160),
      problem: null,
    });
  });

  test("an empty, zero, negative or broken side is refused", () => {
    for (const width of [null, 0, -5, 10.5, Number.NaN]) {
      const { dims, problem } = plan({ box: { width, height: 100 } });
      expect(dims).toBeNull();
      expect(problem).toContain("whole numbers");
    }
    expect(plan({ box: { width: 100, height: null } }).problem).not.toBeNull();
    expect(plan({ box: size(1, 1), shape: size(5, 5) }).problem).toBeNull();
  });

  test("a size no canvas can have is refused, in SVG it is fine", () => {
    const square = (side: number) => ({
      box: size(side, side),
      shape: size(1, 1),
    });
    expect(plan(square(16_384)).problem).toBeNull();
    expect(plan(square(16_385)).problem).toContain("too large");
    expect(plan({ ...square(16_385), format: "svg" }).problem).toBeNull();
    const banner = (width: number) => ({
      box: size(width, 100),
      shape: size(width, 100),
    });
    expect(plan(banner(32_767)).problem).toBeNull();
    expect(plan(banner(32_768)).problem).toContain("too large");
    // The pixel ratio and the upscale count too
    const large = { box: size(7680, 4320), shape: size(7680, 4320) };
    expect(plan({ ...large, pixelRatio: 2 }).problem).toBeNull();
    expect(plan({ ...large, pixelRatio: 3 }).problem).toContain("too large");
    expect(plan({ ...large, upscale: 4 }).problem).toContain("too large");
  });

  test("WebP ends at 16383 pixels a side", () => {
    const banner = { box: size(16_384, 100), shape: size(16_384, 100) };
    expect(plan({ ...banner, format: "webp" }).problem).toContain("WebP");
    expect(plan(banner).problem).toBeNull();
  });
});

describe("resolution presets", () => {
  test("a preset is named by the size the file gets", () => {
    // Close to 16:9, so it is offered the 16:9 presets
    const presets = getResolutionPresets(1920, 1100);
    expect(presets[2]).toEqual({
      value: "1920x1080",
      label: "1885 × 1080 (1080p)",
    });
    expect(getResolutionPresets(1920, 1100, true)[2].label).toBe(
      "1920 × 1080 (1080p)"
    );
  });
});

describe("render a page at a size of another shape", () => {
  // The export of several images gives every image the same chosen size
  const render = async (exactSize?: boolean) => {
    const canvas = await renderPageForExport({
      layers: [
        {
          id: "card",
          name: "Card",
          visible: true,
          locked: false,
          x: 40,
          y: 30,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          type: "shape",
          shapeType: "rect",
          width: 50,
          height: 50,
          fill: "#ff0000",
          stroke: "",
          strokeWidth: 0,
          cornerRadius: 0,
        },
      ],
      sourceSize: size(400, 400),
      outputSize: size(1600, 800),
      exactSize,
      format: "png",
      transparentBackground: false,
      createCanvas: (w, h) => new FakeCanvas(w, h).asElement(),
      renderOptions: { loadFonts: () => Promise.resolve() },
    });
    return canvas as unknown as FakeCanvas;
  };

  test("the picture keeps its shape and fits inside", async () => {
    const canvas = await render();
    expect([canvas.width, canvas.height]).toEqual([800, 800]);
    const [card] = canvas.ctx.ops("rect");
    expect(card.state.transform).toEqual([2, 0, 0, 2, 80, 60]);
  });

  test("a video page has exactly the size that was asked", async () => {
    const canvas = await render(true);
    expect([canvas.width, canvas.height]).toEqual([1600, 800]);
  });
});

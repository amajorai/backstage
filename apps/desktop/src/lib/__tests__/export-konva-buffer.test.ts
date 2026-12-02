/**
 * B32: the exporter draws fill-and-stroke nodes the way Konva does (through a
 * buffer canvas when translucent or shadowed), so outlined text with a shadow
 * and translucent outlined shapes match the editor canvas.
 */
import { describe, expect, test } from "bun:test";
import { renderLayersToCanvas } from "@/lib/canvas-renderer";
import type { Layer, ShapeLayer, TextLayer } from "@/stores/use-editor-store";
import { FakeCanvas } from "./fake-canvas";

const base = {
  name: "Layer",
  visible: true,
  locked: false,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  x: 10,
  y: 20,
};

const shape = (over: Partial<ShapeLayer>): ShapeLayer => ({
  ...base,
  id: "shape",
  type: "shape",
  shapeType: "rect",
  width: 100,
  height: 80,
  fill: "#ff0000",
  stroke: "#0000ff",
  strokeWidth: 6,
  cornerRadius: 0,
  ...over,
});

const text = (over: Partial<TextLayer>): TextLayer => ({
  ...base,
  id: "text",
  type: "text",
  text: "Hello",
  width: 200,
  fontSize: 20,
  fontFamily: "Inter",
  fontStyle: "normal",
  fill: "#ffffff",
  stroke: "#000000",
  strokeWidth: 3,
  shadowColor: "rgba(0,0,0,0.5)",
  shadowBlur: 6,
  shadowOffsetX: 4,
  shadowOffsetY: 4,
  ...over,
});

/** Render at `scale`, returning the page canvas and every buffer made. */
const render = async (layers: Layer[], scale = 1) => {
  const page = new FakeCanvas(300 * scale, 200 * scale);
  page.ctx.scale(scale, scale);
  const buffers: FakeCanvas[] = [];
  await renderLayersToCanvas(layers, 300, 200, page.asElement(), {
    loadFonts: () => Promise.resolve(),
    createCanvas: (w, h) => {
      const canvas = new FakeCanvas(w, h);
      buffers.push(canvas);
      return canvas.asElement();
    },
  });
  return { page, buffers };
};

describe("B32 outlined text with a shadow casts one shadow, like Konva", () => {
  test("fill and outline go to a buffer without shadow, the buffer gets the shadow", async () => {
    const { page, buffers } = await render([text({})], 2);
    expect(page.ctx.ops("fillText")).toHaveLength(0);
    expect(page.ctx.ops("strokeText")).toHaveLength(0);

    expect(buffers).toHaveLength(1);
    const buffer = buffers[0];
    expect([buffer.width, buffer.height]).toEqual([600, 400]);
    const [fill] = buffer.ctx.ops("fillText");
    const [outline] = buffer.ctx.ops("strokeText");
    expect(fill.state.shadowColor).toBe("rgba(0, 0, 0, 0)");
    expect(outline.state.shadowColor).toBe("rgba(0, 0, 0, 0)");
    // Drawn where the page would have drawn them: 2x, at the layer position
    expect(fill.state.transform).toEqual([2, 0, 0, 2, 20, 40]);

    const [draw] = page.ctx.ops("drawImage");
    expect(draw.args[0]).toBe(buffer);
    expect(draw.state.transform).toEqual([1, 0, 0, 1, 0, 0]);
    expect(draw.state.shadowColor).toBe("rgba(0,0,0,0.5)");
    expect(draw.state.shadowBlur).toBe(12);
    expect(draw.state.shadowOffsetX).toBe(8);
    expect(draw.state.shadowOffsetY).toBe(8);
    expect(draw.state.alpha).toBe(1);
  });

  test("the text background stays on the page, without shadow", async () => {
    const { page } = await render([text({ backgroundColor: "#ffff00" })]);
    const [bg] = page.ctx.ops("fill");
    expect(bg.state.fillStyle).toBe("#ffff00");
    expect(bg.state.shadowColor).toBe("rgba(0, 0, 0, 0)");
  });

  test("text with only a fill keeps drawing straight onto the page with its shadow", async () => {
    const { page, buffers } = await render([text({ strokeWidth: 0 })]);
    expect(buffers).toHaveLength(0);
    const [fill] = page.ctx.ops("fillText");
    expect(fill.state.shadowColor).toBe("rgba(0,0,0,0.5)");
  });
});

describe("B32 translucent outlined shapes are composited before the opacity", () => {
  test("fill and stroke go to a buffer drawn once at the layer opacity", async () => {
    const { page, buffers } = await render([shape({ opacity: 0.5 })]);
    expect(page.ctx.ops("fill")).toHaveLength(0);
    expect(buffers).toHaveLength(1);
    const ops = buffers[0].ctx.calls.map((c) => c.op);
    expect(ops).toContain("fill");
    expect(ops).toContain("stroke");
    expect(buffers[0].ctx.ops("fill")[0].state.alpha).toBe(1);
    const [draw] = page.ctx.ops("drawImage");
    expect(draw.state.alpha).toBe(0.5);
  });

  test("an opaque outlined shape or a translucent fill-only one draws directly", async () => {
    const { page, buffers } = await render([
      shape({ id: "a" }),
      shape({ id: "b", opacity: 0.5, strokeWidth: 0 }),
    ]);
    expect(buffers).toHaveLength(0);
    expect(page.ctx.ops("fill")).toHaveLength(2);
  });
});

describe("an empty fill draws nothing, as on canvas", () => {
  test("no fill call for a shape or text whose fill is empty", async () => {
    const { page, buffers } = await render([
      shape({ id: "first", fill: "#00ff00", strokeWidth: 0 }),
      shape({ id: "hollow", fill: "", opacity: 0.5 }),
      text({ fill: "", shadowColor: "" }),
    ]);
    expect(buffers).toHaveLength(0);
    // Only the first shape fills; the hollow one is just its outline
    expect(page.ctx.ops("fill")).toHaveLength(1);
    expect(page.ctx.ops("stroke")).toHaveLength(1);
    expect(page.ctx.ops("fillText")).toHaveLength(0);
    expect(page.ctx.ops("strokeText")).toHaveLength(1);
  });
});

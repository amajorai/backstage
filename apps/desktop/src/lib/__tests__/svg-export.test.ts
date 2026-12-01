import { describe, expect, test } from "bun:test";
import { exportPageToSvg } from "@/lib/export-documents";
import { buildSvg, escapeXml, roundedRectD, svgNumber } from "@/lib/svg-export";
import type { MeasureText } from "@/lib/text-layout";
import type {
  ImageLayer,
  Layer,
  ShapeLayer,
  SvgLayer,
  TextLayer,
} from "@/stores/use-editor-store";
import { FakeCanvas, fakeImage, patternPixels } from "./fake-canvas";

const TAG = /<(\/?)([a-zA-Z:]+)[^>]*?(\/?)>/g;

const XML_DECLARATION = /<\?xml[^>]*\?>/;

/** Problems with the tag nesting ([] when the markup is well formed). */
const nestingProblems = (svg: string): string[] => {
  const problems: string[] = [];
  const stack: string[] = [];
  for (const m of svg.replace(XML_DECLARATION, "").matchAll(TAG)) {
    const [, closing, name, selfClosing] = m;
    if (selfClosing) {
      continue;
    }
    if (!closing) {
      stack.push(name);
      continue;
    }
    const open = stack.pop();
    if (open !== name) {
      problems.push(`</${name}> closes <${open}>`);
    }
  }
  for (const name of stack) {
    problems.push(`<${name}> not closed`);
  }
  return problems;
};

const base = {
  name: "Layer",
  visible: true,
  locked: false,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
};

const shape = (over: Partial<ShapeLayer>): ShapeLayer => ({
  ...base,
  id: "s",
  type: "shape",
  shapeType: "rect",
  width: 100,
  height: 80,
  fill: "#ff0000",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
  ...over,
});

const text = (over: Partial<TextLayer>): TextLayer => ({
  ...base,
  id: "t",
  type: "text",
  text: "Hi",
  width: 200,
  fontSize: 20,
  fontFamily: "Inter",
  fontStyle: "normal",
  fill: "#111111",
  stroke: "",
  strokeWidth: 0,
  shadowColor: "",
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  ...over,
});

const image = (over: Partial<ImageLayer>): ImageLayer => ({
  ...base,
  id: "i",
  type: "image",
  dataUrl: "data:image/png;base64,AAAA",
  width: 40,
  height: 20,
  cornerRadius: 0,
  ...over,
});

/** 10 px per character, ascent 16, descent 4 (font size 20). */
const measure: MeasureText = (t) => ({
  width: t.length * 10,
  ascent: 16,
  descent: 4,
});

const svgOf = (
  layers: Layer[],
  bitmaps = new Map<string, string>(),
  transparent = false
) => {
  const svg = buildSvg(layers, 400, 300, {
    measureText: () => measure,
    bitmaps,
    transparentBackground: transparent,
  });
  const problems = nestingProblems(svg);
  if (problems.length > 0) {
    throw new Error(`Malformed SVG: ${problems.join("; ")}`);
  }
  return svg;
};

describe("vector shapes", () => {
  test("document root has the page size and view box", () => {
    const svg = svgOf([]);
    expect(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg')).toBe(
      true
    );
    expect(svg).toContain('width="400" height="300" viewBox="0 0 400 300"');
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  test("a chosen resolution scales the document, the view box stays the page", () => {
    const svg = buildSvg([], 400, 300, {
      measureText: () => measure,
      bitmaps: new Map(),
      outputSize: { width: 1200, height: 900 },
    });
    expect(svg).toContain('width="1200" height="900" viewBox="0 0 400 300"');
  });

  test("an ellipse is centred on x/y like Konva (B30)", () => {
    const svg = svgOf([
      shape({ shapeType: "ellipse", x: 300, y: 200, width: 120, height: 60 }),
    ]);
    expect(svg).toContain(
      '<g transform="translate(300 200)"><ellipse cx="0" cy="0" rx="60" ry="30" fill="#ff0000"/></g>'
    );
  });

  test("a rounded rect with a border keeps both, an empty stroke colour draws none", () => {
    const svg = svgOf([
      shape({ id: "a", cornerRadius: 12, stroke: "#00ff00", strokeWidth: 3 }),
      shape({ id: "b", cornerRadius: 0, strokeWidth: 5 }),
    ]);
    expect(svg).toContain(
      '<rect width="100" height="80" rx="12" fill="#ff0000" stroke="#00ff00" stroke-width="3"/>'
    );
    expect(svg).toContain('<rect width="100" height="80" fill="#ff0000"/>');
  });

  test("per-corner radii become a path, clamped to half the short side", () => {
    expect(roundedRectD(100, 40, [0, 30, 0, 5])).toBe(
      "M0,0 H80 A20,20 0 0 1 100,20 V40 H5 A5,5 0 0 1 0,35 V0 Z"
    );
  });

  test("polygons and stars use Konva's vertices, rotation and scale go on the group", () => {
    const svg = svgOf([
      shape({
        shapeType: "polygon",
        sides: 4,
        width: 20,
        height: 20,
        rotation: 45,
        scaleX: 2,
      }),
    ]);
    expect(svg).toContain('transform="rotate(45) scale(2 1)"');
    expect(svg).toContain('<polygon points="0,-10 10,0 0,10 -10,0"');
  });
});

describe("text", () => {
  test("one tspan per wrapped line on Konva's baselines, anchored for the alignment", () => {
    const svg = svgOf([
      text({ text: "aaaa bbbb", width: 50, align: "center", x: 10, y: 20 }),
    ]);
    expect(svg).toContain('text-anchor="middle"');
    expect(svg).toContain(
      '<tspan x="25" y="16">aaaa</tspan><tspan x="25" y="36">bbbb</tspan>'
    );
    expect(svg).toContain("translate(10 20)");
  });

  test("special characters are escaped and spaces kept", () => {
    const svg = svgOf([text({ text: 'Tom & "Jerry" <3', width: 1000 })]);
    expect(svg).toContain("Tom &amp; &quot;Jerry&quot; &lt;3");
    expect(svg).toContain('xml:space="preserve"');
  });

  test("bold italic, letter spacing, stroke", () => {
    const svg = svgOf([
      text({
        fontStyle: "bold italic",
        letterSpacing: 2,
        stroke: "#fff",
        strokeWidth: 1.5,
        fontFamily: "Open Sans",
      }),
    ]);
    expect(svg).toContain(
      'font-family="Open Sans" font-size="20" font-weight="bold" font-style="italic" letter-spacing="2" fill="#111111" stroke="#fff" stroke-width="1.5"'
    );
  });

  test("background box spans the text box, the shadow filters only the glyphs", () => {
    const svg = svgOf([
      text({
        backgroundColor: "#ffff00",
        backgroundPadding: 6,
        shadowColor: "#000000",
        shadowBlur: 8,
        shadowOffsetX: 2,
        shadowOffsetY: 3,
      }),
    ]);
    expect(svg).toContain(
      '<rect width="212" height="32" x="-6" y="-6" fill="#ffff00"/><g filter="url(#shadow-1)"><text'
    );
    expect(svg).toContain(
      '<filter id="shadow-1" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="2" dy="3" stdDeviation="4" flood-color="#000000"/></filter>'
    );
  });

  test("underline and strike-through are lines under and through each line", () => {
    const svg = svgOf([
      text({ text: "ab", textDecoration: "underline line-through" }),
    ]);
    // baseline 16, offset round(20 / 4) = 5, width 20
    expect(svg).toContain(
      '<line x1="0" y1="21" x2="20" y2="21" stroke="#111111" stroke-width="1.333"/>'
    );
    expect(svg).toContain('<line x1="0" y1="11" x2="20" y2="11"');
  });
});

describe("images", () => {
  test("bitmaps are embedded stretched to the layer box with their shadow or glow", () => {
    const svg = svgOf(
      [image({ x: 5, y: 6, glowColor: "#00ffcc", glowSize: 10, opacity: 0.5 })],
      new Map([["i", "data:image/png;base64,QUJD"]])
    );
    expect(svg).toContain(
      '<g transform="translate(5 6)" opacity="0.5"><image xlink:href="data:image/png;base64,QUJD" width="40" height="20" preserveAspectRatio="none" filter="url(#shadow-1)"/></g>'
    );
    expect(svg).toContain(
      'dx="0" dy="0" stdDeviation="5" flood-color="#00ffcc"'
    );
  });

  test("a layer whose bitmap failed to load is left out", () => {
    expect(svgOf([image({})])).not.toContain("<image");
  });

  test("the page Background rect is left out for a transparent background", () => {
    const layers = [
      shape({ name: "Background", width: 400, height: 300 }),
      shape({ id: "c" }),
    ];
    expect(svgOf(layers, new Map(), true).match(/<rect/g)).toHaveLength(1);
    expect(svgOf(layers).match(/<rect/g)).toHaveLength(2);
  });

  test("numbers and attributes are tidy", () => {
    expect(svgNumber(1 / 3)).toBe("0.333");
    expect(svgNumber(-0.0001)).toBe("0");
    expect(escapeXml("a<'b'>")).toBe("a&lt;&apos;b&apos;&gt;");
  });
});

describe("exportPageToSvg", () => {
  test("embeds the source when unchanged, the composite when the canvas changes it", async () => {
    const svgLayer: SvgLayer = {
      ...base,
      id: "v",
      type: "svg",
      svgString:
        '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#f00"/></svg>',
      colorMap: { "#f00": "#00f" },
      width: 10,
      height: 10,
    };
    const loads: string[] = [];
    const fonts: string[][] = [];
    const svg = await exportPageToSvg({
      layers: [
        image({ id: "plain", dataUrl: "img:a" }),
        image({
          id: "flipped",
          dataUrl: "img:b",
          flipHorizontal: true,
          width: 4,
          height: 2,
        }),
        svgLayer,
        text({ fontFamily: "Lobster" }),
      ],
      size: { width: 400, height: 300 },
      transparentBackground: false,
      createCanvas: (w, h) => new FakeCanvas(w, h).asElement(),
      loadImage: (src) => {
        loads.push(src);
        return Promise.resolve(fakeImage(8, 4, patternPixels(8, 4)));
      },
      loadFonts: (f) => {
        fonts.push(f);
        return Promise.resolve();
      },
    });
    expect(nestingProblems(svg)).toEqual([]);
    expect(loads).toEqual(["img:b"]);
    expect(fonts).toEqual([["normal normal 20px Lobster"]]);
    expect(svg).toContain('xlink:href="img:a"');
    // Composite at the bitmap's own resolution (8 x 4 for a 4 x 2 box)
    expect(svg).toContain('xlink:href="data:image/png;fake,8x4"');
    const recoloured = btoa(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#00f"/></svg>'
    );
    expect(svg).toContain(
      `xlink:href="data:image/svg+xml;base64,${recoloured}"`
    );
    expect(svg).toContain("<tspan");
  });
});

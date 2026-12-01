import { describe, expect, test } from "bun:test";
import { exportPagesToPdf } from "@/lib/export-documents";
import { buildPdf, pdfNumber, pdfTextString } from "@/lib/pdf-writer";
import type { Layer, ShapeLayer } from "@/stores/use-editor-store";
import { FakeCanvas } from "./fake-canvas";

const OBJECT_RE = /(\d+) 0 obj\n([\s\S]*?)\nendobj/g;
const STARTXREF_RE = /startxref\n(\d+)\n%%EOF/;
const XREF_ENTRY_RE = /(\d{10}) 00000 n /g;
const MEDIABOX_RE = /\/MediaBox \[0 0 300 375\]/g;
const IMAGE_SIZE_RE = /\/Width 800 \/Height 1000/g;

/** Latin-1 view of the bytes, so offsets in the string equal byte offsets. */
const latin1 = (bytes: Uint8Array): string => {
  let out = "";
  for (const b of bytes) {
    out += String.fromCharCode(b);
  }
  return out;
};

/** Every "N 0 obj" body by object number. */
const objects = (text: string): Map<number, string> => {
  const map = new Map<number, string>();
  for (const m of text.matchAll(OBJECT_RE)) {
    map.set(Number(m[1]), m[2]);
  }
  return map;
};

const jpegStub = (seed: number, length = 40): Uint8Array => {
  const bytes = new Uint8Array(length);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  for (let i = 2; i < length - 2; i++) {
    bytes[i] = (i * 31 + seed) % 256;
  }
  bytes[length - 2] = 0xff;
  bytes[length - 1] = 0xd9;
  return bytes;
};

describe("buildPdf", () => {
  const pages = [
    {
      widthPt: 810,
      heightPt: 1012.5,
      imageWidth: 2160,
      imageHeight: 2700,
      jpeg: jpegStub(1),
    },
    {
      widthPt: 810,
      heightPt: 1012.5,
      imageWidth: 2160,
      imageHeight: 2700,
      jpeg: jpegStub(2, 64),
    },
  ];
  const bytes = buildPdf(pages, { title: "Launch carousel" });
  const text = latin1(bytes);

  test("starts with the PDF header and a binary comment, ends with %%EOF", () => {
    expect(text.startsWith("%PDF-1.4\n%")).toBe(true);
    expect(bytes[10]).toBeGreaterThan(127);
    expect(text.endsWith("%%EOF\n")).toBe(true);
  });

  test("every xref entry points at its object, and startxref at the xref table", () => {
    const startxref = Number(STARTXREF_RE.exec(text)?.[1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    const entries = [...text.slice(startxref).matchAll(XREF_ENTRY_RE)].map(
      (m) => Number(m[1])
    );
    expect(entries).toHaveLength(9);
    for (const [i, offset] of entries.entries()) {
      expect(text.slice(offset).startsWith(`${i + 1} 0 obj\n`)).toBe(true);
    }
    expect(text).toContain("/Size 10 /Root 1 0 R /Info 3 0 R");
  });

  test("the page tree lists both pages with the right size", () => {
    const objs = objects(text);
    expect(objs.get(2)).toContain("/Kids [4 0 R 7 0 R] /Count 2");
    for (const id of [4, 7]) {
      expect(objs.get(id)).toContain("/MediaBox [0 0 810 1012.5]");
      expect(objs.get(id)).toContain(`/XObject << /Im0 ${id + 2} 0 R >>`);
      expect(objs.get(id + 1)).toContain("q 810 0 0 1012.5 0 0 cm /Im0 Do Q");
    }
  });

  test("each JPEG is embedded byte for byte with its pixel size and length", () => {
    for (const [i, id] of [6, 9].entries()) {
      const at = text.indexOf(`${id} 0 obj\n`);
      const header = text.slice(at, text.indexOf("stream\n", at));
      expect(header).toContain("/Width 2160 /Height 2700");
      expect(header).toContain("/Filter /DCTDecode");
      expect(header).toContain(`/Length ${pages[i].jpeg.length}`);
      const start = text.indexOf("stream\n", at) + "stream\n".length;
      expect([...bytes.slice(start, start + pages[i].jpeg.length)]).toEqual([
        ...pages[i].jpeg,
      ]);
      expect(
        text.slice(
          start + pages[i].jpeg.length,
          start + pages[i].jpeg.length + 10
        )
      ).toBe("\nendstream");
    }
  });

  test("the title is a UTF-16 text string, so any language survives", () => {
    expect(pdfTextString("Hé")).toBe("<FEFF004800E9>");
    expect(text).toContain(`/Title ${pdfTextString("Launch carousel")}`);
  });

  test("numbers are written plainly", () => {
    expect(pdfNumber(810)).toBe("810");
    expect(pdfNumber(1012.5)).toBe("1012.5");
    expect(pdfNumber(1 / 3)).toBe("0.3333");
  });

  test("an empty page list is refused", () => {
    expect(() => buildPdf([])).toThrow();
  });
});

describe("exportPagesToPdf", () => {
  const rect = (fill: string): ShapeLayer => ({
    id: fill,
    name: "Card",
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    type: "shape",
    shapeType: "rect",
    width: 10,
    height: 10,
    fill,
    stroke: "",
    strokeWidth: 0,
    cornerRadius: 0,
  });

  test("renders the chosen pages in order at the output size, one PDF page each", async () => {
    const rendered: { fill: string; width: number; quality: number }[] = [];
    const pages: Layer[][] = [
      [rect("#111111")],
      [rect("#222222")],
      [rect("#333333")],
    ];
    const bytes = await exportPagesToPdf({
      pages: [pages[2], pages[0]],
      sourceSize: { width: 400, height: 500 },
      outputSize: { width: 800, height: 1000 },
      quality: 0.8,
      createCanvas: (w, h) => new FakeCanvas(w, h).asElement(),
      renderOptions: { loadFonts: () => Promise.resolve() },
      encodeJpeg: (canvas, quality) => {
        const fake = canvas as unknown as FakeCanvas;
        rendered.push({
          fill: fake.ctx.ops("fill")[0].state.fillStyle,
          width: fake.width,
          quality,
        });
        return Promise.resolve(jpegStub(rendered.length));
      },
    });
    expect(rendered).toEqual([
      { fill: "#333333", width: 800, quality: 0.8 },
      { fill: "#111111", width: 800, quality: 0.8 },
    ]);
    const text = latin1(bytes);
    // 400 x 500 CSS px = 300 x 375 pt, images 800 x 1000 px
    expect(text.match(MEDIABOX_RE)).toHaveLength(2);
    expect(text.match(IMAGE_SIZE_RE)).toHaveLength(2);
  });
});

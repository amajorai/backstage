import { describe, expect, test } from "bun:test";
import { applySvgColorMap, extractSvgColors } from "./svg-color-map";

const SVG = [
  '<svg fill="none">',
  '<path fill="#ABC" stroke="#112233"/>',
  '<rect fill="url(#g)" stroke="currentColor"/>',
  '<circle style="fill: Red; stroke:#112233"/>',
  '<g style="stroke:var(--x)"/>',
  "</svg>",
].join("");

describe("extractSvgColors", () => {
  test("attribute colors first, then style colors, normalized and unique", () => {
    expect(extractSvgColors(SVG)).toEqual(["#aabbcc", "#112233", "red"]);
  });

  test("an SVG without paint gives no colors", () => {
    expect(extractSvgColors("<svg><path d='M0 0'/></svg>")).toEqual([]);
  });
});

describe("applySvgColorMap", () => {
  test("rewrites attributes and both style spacings", () => {
    const svg =
      '<path fill="#112233" stroke="#112233" style="fill:#112233;stroke: #112233"/>';
    expect(applySvgColorMap(svg, { "#112233": "#000000" })).toBe(
      '<path fill="#000000" stroke="#000000" style="fill:#000000;stroke: #000000"/>'
    );
  });

  test("skips entries that map a color to itself", () => {
    expect(applySvgColorMap(SVG, { red: "red" })).toBe(SVG);
  });
});

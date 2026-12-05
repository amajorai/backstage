import { afterEach, describe, expect, test } from "bun:test";
import {
  fetchAllLogos,
  getLogoRoute,
  parseSvgDimensions,
  type SvglLogo,
  searchLogos,
  svgUrlToDataUrl,
} from "@/lib/svgl";
import { installFakeFetch, jsonResponse } from "@/test-support/fake-fetch";

const fake = installFakeFetch();

afterEach(() => {
  fake.reset();
});

describe("parseSvgDimensions", () => {
  test("reads width and height of the root tag", () => {
    expect(
      parseSvgDimensions('<svg width="48" height="32.5" viewBox="0 0 9 9"/>')
    ).toEqual({ width: 48, height: 32.5 });
  });

  test("falls back to the viewBox, with spaces or commas", () => {
    expect(parseSvgDimensions('<svg viewBox="0 0 256 199"></svg>')).toEqual({
      width: 256,
      height: 199,
    });
    expect(parseSvgDimensions("<svg viewBox='0,0,24,12'></svg>")).toEqual({
      width: 24,
      height: 12,
    });
  });

  test("a missing side comes from the viewBox", () => {
    expect(parseSvgDimensions('<svg width="40" viewBox="0 0 80 20"/>')).toEqual(
      { width: 40, height: 20 }
    );
  });

  test("stroke-width and child sizes are not the logo size (regression)", () => {
    const svg = `<?xml version="1.0"?>
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
        <path stroke-width="2" d="M0 0h24"/>
        <rect width="4" height="6"/>
      </svg>`;
    expect(parseSvgDimensions(svg)).toEqual({ width: 24, height: 24 });
  });

  test("percentages are not pixel sizes (regression)", () => {
    expect(
      parseSvgDimensions(
        '<svg width="100%" height="100%" viewBox="0 0 300 150">'
      )
    ).toEqual({ width: 300, height: 150 });
  });

  test("nothing readable gives 128 square", () => {
    expect(parseSvgDimensions("<svg></svg>")).toEqual({
      width: 128,
      height: 128,
    });
    expect(parseSvgDimensions('<svg viewBox="0 0 10">')).toEqual({
      width: 128,
      height: 128,
    });
    expect(parseSvgDimensions("not an svg")).toEqual({
      width: 128,
      height: 128,
    });
  });
});

describe("getLogoRoute", () => {
  test("one route for both themes, or the themed one", () => {
    expect(getLogoRoute({ route: "/a.svg" }, true)).toBe("/a.svg");
    const themed = { route: { dark: "/d.svg", light: "/l.svg" } };
    expect(getLogoRoute(themed)).toBe("/l.svg");
    expect(getLogoRoute(themed, true)).toBe("/d.svg");
  });
});

describe("API", () => {
  const logo: SvglLogo = {
    id: 1,
    title: "Bun",
    category: "Runtime",
    route: "/bun.svg",
    url: "https://bun.sh",
  };

  test("fetchAllLogos reads the list", async () => {
    fake.respond = () => jsonResponse([logo]);
    expect(await fetchAllLogos()).toEqual([logo]);
    expect(fake.requests[0]?.url.href).toBe("https://api.svgl.app/");
  });

  test("searchLogos encodes the query", async () => {
    fake.respond = () => jsonResponse([logo]);
    await searchLogos("c++ & co");
    expect(fake.requests[0]?.url.searchParams.get("search")).toBe("c++ & co");
  });

  test("an error status throws with the status", async () => {
    fake.respond = () => jsonResponse({}, 503);
    await expect(fetchAllLogos()).rejects.toThrow("SVGL API error: 503");
    await expect(searchLogos("x")).rejects.toThrow("SVGL API error: 503");
    await expect(svgUrlToDataUrl("https://x/a.svg")).rejects.toThrow(
      "Failed to fetch SVG: 503"
    );
  });

  test("svgUrlToDataUrl keeps non-Latin text and reads the size", async () => {
    const svg = '<svg width="10" height="20"><title>Ölçü 名前</title></svg>';
    fake.respond = () => new Response(svg);
    const result = await svgUrlToDataUrl("https://x/a.svg");
    expect(result.width).toBe(10);
    expect(result.height).toBe(20);
    const base64 = result.dataUrl.replace("data:image/svg+xml;base64,", "");
    expect(Buffer.from(base64, "base64").toString("utf8")).toBe(svg);
  });
});

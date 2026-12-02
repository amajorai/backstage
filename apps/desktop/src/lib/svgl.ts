export interface ThemeOptions {
  dark: string;
  light: string;
}

export interface SvglLogo {
  id: number;
  title: string;
  category: string | string[];
  route: string | ThemeOptions;
  url: string;
  wordmark?: string | ThemeOptions;
  brandUrl?: string;
}

const BASE_URL = "https://api.svgl.app";

export async function fetchAllLogos(): Promise<SvglLogo[]> {
  const res = await fetch(BASE_URL);
  if (!res.ok) throw new Error(`SVGL API error: ${res.status}`);
  return res.json() as Promise<SvglLogo[]>;
}

export async function searchLogos(query: string): Promise<SvglLogo[]> {
  const res = await fetch(`${BASE_URL}?search=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error(`SVGL API error: ${res.status}`);
  return res.json() as Promise<SvglLogo[]>;
}

export function getLogoRoute(
  logo: Pick<SvglLogo, "route">,
  dark = false
): string {
  const { route } = logo;
  if (typeof route === "string") return route;
  return dark ? route.dark : route.light;
}

const SVG_OPEN_TAG = /<svg\b[^>]*>/i;
const FALLBACK_SIZE = 128;

/** An attribute of the root tag, so `stroke-width` on a path is never read. */
const rootAttribute = (tag: string, name: string): string | null =>
  new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1] ?? null;

/** A length in user units; a percentage or anything unreadable gives 0. */
const userLength = (value: string | null): number => {
  if (!value || value.trim().endsWith("%")) {
    return 0;
  }
  const length = Number.parseFloat(value);
  return Number.isFinite(length) && length > 0 ? length : 0;
};

export function parseSvgDimensions(svg: string): {
  width: number;
  height: number;
} {
  const tag = SVG_OPEN_TAG.exec(svg)?.[0] ?? "";
  let width = userLength(rootAttribute(tag, "width"));
  let height = userLength(rootAttribute(tag, "height"));
  const viewBox = rootAttribute(tag, "viewBox");

  if (!(width && height) && viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/);
    if (parts.length === 4) {
      width = width || userLength(parts[2] ?? null);
      height = height || userLength(parts[3] ?? null);
    }
  }

  return { width: width || FALLBACK_SIZE, height: height || FALLBACK_SIZE };
}

export async function svgUrlToDataUrl(
  url: string
): Promise<{ dataUrl: string; width: number; height: number }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch SVG: ${res.status}`);
  const text = await res.text();
  const encoded = btoa(unescape(encodeURIComponent(text)));
  const dataUrl = `data:image/svg+xml;base64,${encoded}`;
  const { width, height } = parseSvgDimensions(text);
  return { dataUrl, width, height };
}

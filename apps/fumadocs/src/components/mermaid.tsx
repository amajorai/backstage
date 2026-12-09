"use client";

import { useTheme } from "fumadocs-ui/provider/base";
import { use, useEffect, useId, useState } from "react";

/**
 * A ```mermaid code block, drawn in the browser (`remarkMdxMermaid` turns the
 * block into this component). The chart takes the page's own font and the
 * light or dark theme of the site.
 */
export function Mermaid({ chart }: { chart: string }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return null;
  }
  return <MermaidContent chart={chart} />;
}

/**
 * The website's palette (apps/web/src/components/landing/site/tokens.css)
 * for Mermaid's base theme: paper and warm ink, soft fills with no outlines,
 * grey lines, and the cast's yellow for notes. A diagram can still colour a
 * node with classDef; the cast colours read in both themes with ink text.
 */
const SITE_THEME = {
  light: {
    background: "#f4f2ee",
    primaryColor: "#fdfcfa",
    primaryTextColor: "#151414",
    primaryBorderColor: "#fdfcfa",
    secondaryColor: "#ebe8e2",
    tertiaryColor: "#ebe8e2",
    lineColor: "#8f8b87",
    textColor: "#151414",
    clusterBkg: "#ebe8e2",
    clusterBorder: "#ebe8e2",
    titleColor: "#151414",
    edgeLabelBackground: "#f4f2ee",
    actorBkg: "#fdfcfa",
    actorBorder: "#fdfcfa",
    actorTextColor: "#151414",
    actorLineColor: "#c9c4bd",
    signalColor: "#151414",
    signalTextColor: "#151414",
    labelBoxBkgColor: "#ebe8e2",
    labelBoxBorderColor: "#ebe8e2",
    labelTextColor: "#151414",
    loopTextColor: "#151414",
    noteBkgColor: "#ffe7a3",
    noteBorderColor: "#ffe7a3",
    noteTextColor: "#1c1a1a",
    activationBkgColor: "#ebe8e2",
    activationBorderColor: "#c9c4bd",
  },
  dark: {
    darkMode: true,
    background: "#19191b",
    primaryColor: "#2b2b2f",
    primaryTextColor: "#f4f3f0",
    primaryBorderColor: "#2b2b2f",
    secondaryColor: "#242427",
    tertiaryColor: "#242427",
    lineColor: "#8a8884",
    textColor: "#f4f3f0",
    clusterBkg: "#242427",
    clusterBorder: "#242427",
    titleColor: "#f4f3f0",
    edgeLabelBackground: "#19191b",
    actorBkg: "#2b2b2f",
    actorBorder: "#2b2b2f",
    actorTextColor: "#f4f3f0",
    actorLineColor: "#4a4a50",
    signalColor: "#f4f3f0",
    signalTextColor: "#f4f3f0",
    labelBoxBkgColor: "#242427",
    labelBoxBorderColor: "#242427",
    labelTextColor: "#f4f3f0",
    loopTextColor: "#f4f3f0",
    noteBkgColor: "#ffc83d",
    noteBorderColor: "#ffc83d",
    noteTextColor: "#1c1a1a",
    activationBkgColor: "#2b2b2f",
    activationBorderColor: "#4a4a50",
  },
} as const;

const cache = new Map<string, Promise<unknown>>();

function cachePromise<T>(key: string, create: () => Promise<T>): Promise<T> {
  const cached = cache.get(key);
  if (cached) {
    return cached as Promise<T>;
  }
  const promise = create();
  cache.set(key, promise);
  return promise;
}

function MermaidContent({ chart }: { chart: string }) {
  const id = useId();
  const { resolvedTheme } = useTheme();
  const { default: mermaid } = use(
    cachePromise("mermaid", () => import("mermaid"))
  );

  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    // The page's own text face (Instrument Sans), read from the body so
    // Mermaid measures labels with the font it draws them in.
    fontFamily: getComputedStyle(document.body).fontFamily,
    theme: "base",
    themeVariables: {
      ...(resolvedTheme === "dark" ? SITE_THEME.dark : SITE_THEME.light),
      fontSize: "15px",
    },
  });

  const { svg, bindFunctions } = use(
    cachePromise(`${chart}-${resolvedTheme}`, async () => {
      await document.fonts.ready;
      return mermaid.render(
        id.replaceAll(":", ""),
        chart.replaceAll("\\n", "\n")
      );
    })
  );

  return (
    <figure className="bs-diagram-figure not-prose">
      <div
        className="bs-diagram"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid renders the SVG with securityLevel "strict" (sanitized)
        dangerouslySetInnerHTML={{ __html: svg }}
        ref={(container) => {
          if (container) {
            bindFunctions?.(container);
          }
        }}
      />
      {/* Shown on a phone only, where the diagram scrolls sideways. */}
      <figcaption className="bs-diagram-hint">
        Swipe sideways to see the whole diagram.
      </figcaption>
    </figure>
  );
}

// llms.txt and llms-full.txt for AI answer engines, from the site's own data:
// the price from ./price (it flips by date), the features and questions the
// home page shows, and the public pages in ./site-pages.

import {
  DOCS_URL,
  FAQ_ITEMS,
  FEATURES,
  GITHUB_URL,
  SITE_URL,
} from "@/components/landing/content";
import {
  isLaunchPrice,
  LAUNCH_ENDS_AT,
  LAUNCH_ENDS_LABEL,
  LAUNCH_PRICE,
  LIST_PRICE,
  priceAt,
} from "@/components/landing/price";
import { SITE_PAGES } from "./site-pages";

const LAUNCH_YEAR = new Date(LAUNCH_ENDS_AT).getUTCFullYear();

function lifetimePrice(now: number): string {
  return isLaunchPrice(now)
    ? `$${LAUNCH_PRICE} once until ${LAUNCH_ENDS_LABEL} ${LAUNCH_YEAR} (launch price; list price $${LIST_PRICE})`
    : `$${LIST_PRICE} once`;
}

function summary(now: number): string {
  return `# Backstage

> Backstage is a modern, open-source alternative to Canva, Screen Studio and CapCut that runs on your own computer. It is an open-source desktop app for Mac, Windows and Linux that combines a screen recorder, a video editor, a layer-based image and thumbnail editor, and AI agents that use the same tools. It runs locally, works offline, and costs $${priceAt(now)} once (free to download). Made by A Major.

## What it does

- Screen recorder: record a screen, window or area, with camera bubble, microphone, countdown, pause and resume, cursor tracking and automatic zooms.
- Video editor: timeline editing, transcript and captions, silence and filler word cuts on your own computer, and fast local export.
- Image studio: layer-based editor for thumbnails and artwork, with on-device background removal and upscaling, and optional AI image generation on your own Gemini API key.
- AI agents: Claude Code, the Claude Agent SDK and Ryu connect over a local, token-protected MCP bridge and can record, edit and export.

## Key facts

- Platforms: Windows 10+, macOS 11+, Linux (AppImage, deb).
- Price: free download; Backstage Lifetime is ${lifetimePrice(now)}, includes one year of updates, no subscription, 30-day refunds.
- Privacy: recordings, edits and exports stay on your disk. AI requests go straight to the provider on your own key.
- License: AGPL-3.0.`;
}

function pageLinks(): string {
  return SITE_PAGES.map(
    (page) =>
      `- [${page.name}](${page.path === "/" ? `${SITE_URL}/` : `${SITE_URL}${page.path}`}): ${page.description}`
  ).join("\n");
}

function links(): string {
  return `## Pages

${pageLinks()}

## Docs

- [Documentation](${DOCS_URL}/docs): how to record, edit video, design images and work with AI agents, step by step.
- [Docs index for LLMs](${DOCS_URL}/llms.txt)
- [Docs full text for LLMs](${DOCS_URL}/llms-full.txt)

## Elsewhere

- [Source code](${GITHUB_URL})
- [Releases](${GITHUB_URL}/releases)
- [Issues](${GITHUB_URL}/issues)
- [A Major](https://amajor.ai)`;
}

/** The short index: what Backstage is, its price at `now`, and its pages. */
export function llmsText(now: number): string {
  return `${summary(now)}

${links()}

The full text of this site, with every feature and question, is at ${SITE_URL}/llms-full.txt.
`;
}

/** The index plus every feature and every question the home page shows. */
export function llmsFullText(now: number): string {
  const features = FEATURES.map((feature) => `- ${feature}`).join("\n");
  const questions = FAQ_ITEMS.map((item) => `### ${item.q}\n\n${item.a}`).join(
    "\n\n"
  );
  return `${summary(now)}

## Features

${features}

## Questions

${questions}

${links()}
`;
}

/** A plain-text response for an llms route. */
export function textResponse(body: string): Response {
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

import {
  isLaunchPrice,
  LAUNCH_ENDS_LABEL,
  LAUNCH_PRICE,
  LIST_PRICE,
  priceAt,
} from "@/components/landing/price";

// llms.txt for AI answer engines. A route, not a file in public/, so the price
// follows the launch discount and its end date without a deploy.
export const revalidate = 300;

function llmsText(now: number): string {
  const price = `$${priceAt(now)}`;
  const lifetime = isLaunchPrice(now)
    ? `$${LAUNCH_PRICE} once until ${LAUNCH_ENDS_LABEL} 2026 (launch price; list price $${LIST_PRICE})`
    : `$${LIST_PRICE} once`;
  return `# Backstage

> Backstage is a modern, open-source alternative to Canva, Screen Studio and CapCut that runs on your own computer. It is an open-source desktop app for Mac, Windows and Linux that combines a screen recorder, a video editor, a layer-based image and thumbnail editor, and AI agents that use the same tools. It runs locally, works offline, and costs ${price} once (free to download). Made by A Major.

## What it does

- Screen recorder: record a screen, window or area, with camera bubble, microphone, countdown, pause and resume, cursor tracking and automatic zooms.
- Video editor: timeline editing with fast local export.
- Image studio: layer-based editor for thumbnails and artwork, with on-device background removal and optional AI image generation on your own Gemini API key.
- AI agents: Claude Code, the Claude Agent SDK and Ryu connect over a local, token-protected MCP bridge and can record, edit and export.

## Key facts

- Platforms: Windows 10+, macOS 11+, Linux (AppImage, deb).
- Price: free download; Backstage Lifetime is ${lifetime}, includes one year of updates, no subscription, 30-day refunds.
- Privacy: recordings, edits and exports stay on your disk. AI requests go straight to the provider on your own key.
- License: AGPL-3.0.

## Links

- [Website](https://backstage.amajor.ai/)
- [Download](https://backstage.amajor.ai/download)
- [Source code](https://github.com/amajorai/backstage)
- [Releases](https://github.com/amajorai/backstage/releases)
- [A Major](https://amajor.ai)
`;
}

export function GET() {
  return new Response(llmsText(Date.now()), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

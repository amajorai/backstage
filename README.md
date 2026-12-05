<p align="center">
  <a href="https://backstage.amajor.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/banner-dark.png" />
      <img src=".github/banner.png" alt="The Backstage desktop app, showing a screen recording and a gallery of thumbnail designs" width="100%" />
    </picture>
  </a>
</p>

<h1 align="center">Backstage</h1>

<p align="center">
  Agentic video and image editing: an open-source desktop app that records your screen, edits the video and designs the thumbnail, by hand or through an AI agent, all on your own computer.
</p>

<p align="center">
  <a href="https://github.com/amajorai/backstage/stargazers"><img src="https://shieldcn.dev/github/stars/amajorai/backstage.svg" alt="GitHub stars" /></a>&nbsp;
  <a href="https://github.com/amajorai/backstage/releases"><img src="https://shieldcn.dev/github/release/amajorai/backstage.svg" alt="Latest release" /></a>&nbsp;
  <a href="https://github.com/amajorai/backstage/actions/workflows/checks.yml"><img src="https://shieldcn.dev/github/ci/amajorai/backstage.svg?workflow=checks.yml&branch=master" alt="Checks" /></a>&nbsp;
  <a href="https://backstage.amajor.ai/download"><img src="https://shieldcn.dev/badge/Download-free-FF5A47.svg?logo=lucide:download&logoColor=white" alt="Download free" /></a>&nbsp;
  <a href="https://x.com/amajor_ai"><img src="https://shieldcn.dev/badge/Follow-@amajor__ai.svg?logo=x" alt="Follow @amajor_ai" /></a>&nbsp;
  <a href="./LICENSE"><img src="https://shieldcn.dev/badge/License-AGPL--3.0.svg?logo=opensourceinitiative" alt="AGPL-3.0" /></a>
</p>

## Why Backstage

Making one video usually takes a screen recorder, a video editor and a design tool, each with its
own subscription and each wanting your files in its cloud. Backstage puts all three in one desktop
app that runs on your machine, and gives AI agents the same tools you have, so you can do the work
yourself or hand it over.

- **Record**: a screen, a window or an area, with a camera bubble, microphone, cursor tracking and automatic zooms.
- **Edit**: a timeline video editor with fast local export.
- **Design**: a layer-based editor for thumbnails and social images, with templates, on-device background removal, and export to PNG, JPEG, WebP, PDF and SVG.
- **Hand it to an agent**: Claude Code, the Claude Agent SDK and Ryu connect over a local, token-protected MCP bridge and can record, edit and export.
- **Keep it yours**: it works offline, your footage is never uploaded, and AI requests go straight from your machine to the provider on your own key.

## Get started

[Download Backstage](https://backstage.amajor.ai/download) for Windows 10+, macOS 11+ or Linux
(AppImage, deb), or take an installer from the
[latest release](https://github.com/amajorai/backstage/releases/latest). It is free to use, with
every feature and unlimited exports. A one-time license removes the small "Made with Backstage"
badge from exported files.

To build it yourself you need [Bun](https://bun.sh/), [Rust](https://rustup.rs/) and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

**Run the app**:

```bash
bun install
bun run dev:desktop
```

**Build an installer**:

```bash
cd apps/desktop
bun run desktop:build
```

Background removal runs on your device in every build. For sharper cutouts, add the optional
[BRIA RMBG-1.4](https://huggingface.co/briaai/RMBG-1.4) model, which is licensed for
non-commercial use only:

```bash
cd apps/desktop
bunx tauri build -- --features bria
```

To let an agent drive Backstage, switch on Experimental features in Settings, General, then start
the Agent bridge in Settings, AI. It is experimental and off by default. MCP clients that only
speak stdio can use the proxy in [`packages/mcp-server`](./packages/mcp-server).

## How Backstage compares

Backstage is one app where you would otherwise need three. It sits closest to Canva for thumbnails
and social images, Screen Studio for screen recordings with automatic zooms, and CapCut for
timeline editing. The difference is where it runs: everything happens on your own computer, the
code is open source, and there is no monthly fee. More at
[backstage.amajor.ai](https://backstage.amajor.ai).

## Repository map

- **`apps/desktop`**: the Backstage app, built with Tauri, React and Rust.
- **`apps/web`**: the website at [backstage.amajor.ai](https://backstage.amajor.ai).
- **`apps/fumadocs`**: the documentation site.
- **`packages/mcp-server`**: the stdio proxy to the app's local agent bridge.
- **`packages/ui`**: interface components shared across the apps.

## Licensing

Backstage is open source under [AGPL-3.0](./LICENSE). The optional BRIA RMBG-1.4 model is not
covered by that license: it is restricted to non-commercial use, so leave it out of anything you
sell or use commercially.

## Contributing

Issues and pull requests are welcome. Run `bun run check` before you open a pull request.

## Star History

<a href="https://www.star-history.com/#amajorai/backstage&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=amajorai/backstage&type=Date&theme=dark" />
    <img alt="Star history" src="https://api.star-history.com/svg?repos=amajorai/backstage&type=Date" />
  </picture>
</a>

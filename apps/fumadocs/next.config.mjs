import { createMDX } from "fumadocs-mdx/next";

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  // apps/fumadocs/Dockerfile ships the self-contained server in .next/standalone.
  output: "standalone",
  reactStrictMode: true,
  experimental: {
    // Build workers for page generation. Next defaults to one per CPU core less
    // one, and each worker loads the whole app. Two keep the Docker build small
    // on the deploy host.
    cpus: 2,
  },
  // Pages for developers moved under /docs/developers on 9 Dec 2026. Old
  // links keep working.
  async redirects() {
    const moved = [
      ["get-started/license", "license"],
      ["reference/build-from-source", "build-from-source"],
      ["agents/bridge-settings", "bridge-settings"],
      ["agents/mcp-tools", "mcp-tools"],
      ["agents/mcp-tools-projects", "mcp-tools-projects"],
      ["agents/mcp-tools-layers", "mcp-tools-layers"],
      ["agents/mcp-tools-video", "mcp-tools-video"],
      ["agents/mcp-protocol", "mcp-protocol"],
    ];
    return moved.map(([from, to]) => ({
      source: `/docs/${from}`,
      destination: `/docs/developers/${to}`,
      permanent: true,
    }));
  },
};

export default withMDX(config);

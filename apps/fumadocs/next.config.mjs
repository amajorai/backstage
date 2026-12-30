import { createMDX } from "fumadocs-mdx/next";

import { removedPageRedirects } from "./removed-pages.mjs";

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
    // The styles come inside the page instead of in files of their own, so the
    // text shows as soon as the page arrives, before the scripts have run.
    inlineCss: true,
  },
  headers() {
    return Promise.resolve([
      {
        // A changed font gets a new name (apps/web/scripts/display-fonts.py).
        source: "/fonts/:file*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ]);
  },
  // Pages for developers were cut on 9 Dec 2026. Each old address, before
  // and after its short stay under /docs/developers, goes straight to the
  // user page that replaces it. The list is in removed-pages.mjs.
  redirects() {
    return Promise.resolve(removedPageRedirects());
  },
};

export default withMDX(config);

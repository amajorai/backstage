import "@backstage/env/web";
import path from "node:path";
import type { NextConfig } from "next";
import { ACCOUNT_SERVER_ORIGIN } from "./src/lib/account-server";
import {
  CLIENT_MAPS_DIR,
  keepSourceMapsPrivate,
} from "./src/lib/private-source-maps";

// The account server (apps/server: better-auth, the Polar, the social, the
// Backstage Together and the download mail routes) runs on its own host. The
// site proxies /api/auth, /api/polar, /api/social, /api/together and
// /api/send-download to it, so the session cookie belongs to this origin and
// the dashboard can read it on the server. NEXT_PUBLIC_SERVER_URL is then this
// site's own address.

const nextConfig: NextConfig = {
  // The build error screens show and error reports carry (lib/build-id.ts).
  env: { SITE_BUILD_ID: (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7) },
  typedRoutes: true,
  reactCompiler: true,
  // Error stacks name source files and lines. The browser's source maps are
  // made, moved out of the public folder right after compiling, and shipped
  // only with the route that reads them (src/lib/private-source-maps.ts).
  productionBrowserSourceMaps: true,
  compiler: {
    runAfterProductionCompile: async ({ distDir, projectDir }) => {
      await keepSourceMapsPrivate(path.resolve(projectDir, distDir));
    },
  },
  outputFileTracingIncludes: {
    "/api/client-errors": [`./.next/${CLIENT_MAPS_DIR}/**/*`],
  },
  experimental: {
    // The styles come inside the page instead of in files of their own, so the
    // text shows as soon as the page arrives, before the scripts have run.
    inlineCss: true,
    serverSourceMaps: true,
  },
  headers: () =>
    Promise.resolve([
      {
        // A changed font gets a new name (scripts/display-fonts.py).
        source: "/fonts/:file*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ]),
  // The docs live on their own host. /docs here, where people type it, goes
  // there, page for page.
  redirects: () =>
    Promise.resolve([
      {
        source: "/docs",
        destination: "https://docs-backstage.amajor.ai/docs",
        permanent: false,
      },
      {
        source: "/docs/:path*",
        destination: "https://docs-backstage.amajor.ai/docs/:path*",
        permanent: false,
      },
    ]),
  rewrites: () =>
    Promise.resolve([
      {
        source: "/api/auth/:path*",
        destination: `${ACCOUNT_SERVER_ORIGIN}/api/auth/:path*`,
      },
      {
        source: "/api/polar/:path*",
        destination: `${ACCOUNT_SERVER_ORIGIN}/api/polar/:path*`,
      },
      {
        source: "/api/social/:path*",
        destination: `${ACCOUNT_SERVER_ORIGIN}/api/social/:path*`,
      },
      {
        source: "/api/together/:path*",
        destination: `${ACCOUNT_SERVER_ORIGIN}/api/together/:path*`,
      },
      {
        source: "/api/send-download",
        destination: `${ACCOUNT_SERVER_ORIGIN}/api/send-download`,
      },
    ]),
};

export default nextConfig;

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
};

export default withMDX(config);

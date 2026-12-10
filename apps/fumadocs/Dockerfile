# The docs site (docs-backstage.amajor.ai). Build context: the repository root.
# It needs no secrets at build or run time: no database, auth or API keys.
# The values below are public defaults.
FROM oven/bun:1.4.4 AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Public origin of the site, for absolute links in the Markdown copies, JSON-LD
# and MCP results (src/lib/site.ts).
ARG NEXT_PUBLIC_DOCS_URL=https://docs-backstage.amajor.ai
ENV NEXT_PUBLIC_DOCS_URL=$NEXT_PUBLIC_DOCS_URL
COPY . .
# Only the docs workspace is installed, and no install scripts run: the desktop,
# native and extension apps are not needed here.
RUN bun install --frozen-lockfile --filter fumadocs --ignore-scripts
# `postinstall` is fumadocs-mdx, which writes the .source folder the build reads.
# This image has no git and no .git, so the "last updated" dates come from the
# committed content-timestamps.json (src/lib/content-history.ts).
RUN cd apps/fumadocs && bun run postinstall && bun run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3002
ENV HOSTNAME=0.0.0.0
# --chown on COPY instead of a later `chown -R`, which would store every file twice.
COPY --from=builder --chown=node:node /app/apps/fumadocs/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/fumadocs/.next/static ./apps/fumadocs/.next/static
# The standalone server does not carry public/ itself. Without this copy the
# favicon, the touch icon and the pictures under /docs/anatomy answer 404.
COPY --from=builder --chown=node:node /app/apps/fumadocs/public ./apps/fumadocs/public
EXPOSE 3002
USER node
CMD ["node", "apps/fumadocs/server.js"]

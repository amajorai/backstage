# The account server (backstage-api.amajor.ai): better-auth and the Polar routes.
# Build context: the repository root. The build needs no secrets; every setting
# in apps/server/.env.example is read when the container starts.
FROM oven/bun:1.3.5 AS build
WORKDIR /app
COPY . .
# No install scripts run: the desktop, native, web and docs apps are not built here.
RUN bun install --frozen-lockfile --filter server --ignore-scripts
# One file with every dependency inside, so the image that runs carries no
# node_modules (about 1.3 GB with the isolated linker).
RUN cd apps/server && bun build --target=bun --outfile=/out/server.js src/index.ts \
    && bun build --target=bun --outfile=/out/find-problem.js src/find-problem.ts

FROM oven/bun:1.3.5-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=build --chown=bun:bun /out/server.js ./server.js
# Run by hand to look an error up: docker exec <container> bun find-problem.js <error id>
COPY --from=build --chown=bun:bun /out/find-problem.js ./find-problem.js
EXPOSE 3000
USER bun
# src/index.ts exports the Hono app as default, which Bun serves on $PORT.
CMD ["bun", "run", "server.js"]

# syntax=docker/dockerfile:1
# Multi-stage build for the Workbench (Next.js standalone output). Build context is the repository root so
# packages/shared is available. Same NODE_IMAGE convention (and the same unconfirmed-tag caveat) as backend/Dockerfile.
ARG NODE_IMAGE=localhost/clearview-node:26

FROM ${NODE_IMAGE} AS build
USER 0
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY agents/package.json agents/
COPY db/package.json db/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
# Build needs dev dependencies (next, typescript); they are not carried into the runtime stage.
RUN npm ci --ignore-scripts --workspace @clearview/frontend --include-workspace-root=false
COPY packages/shared packages/shared
COPY frontend frontend
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build --workspace @clearview/frontend

FROM ${NODE_IMAGE} AS runtime
USER 0
RUN rm -f /usr/bin/microdnf /usr/bin/dnf /usr/bin/yum /usr/bin/npm /usr/bin/npx /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack 2>/dev/null; \
    rm -rf /var/cache/* /usr/lib/node_modules/npm /usr/local/lib/node_modules 2>/dev/null; true
WORKDIR /app
COPY --from=build --chown=1001:0 /app/frontend/.next/standalone ./
COPY --from=build --chown=1001:0 /app/frontend/.next/static ./frontend/.next/static
COPY --from=build --chown=1001:0 /app/frontend/public ./frontend/public
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=127.0.0.1 \
    PORT=3000
USER 1001
CMD ["node", "frontend/server.js"]

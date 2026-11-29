# syntax=docker/dockerfile:1
# Multi-stage build for the backend, mocks and mcp services (one image per target stage).
# Build context is the repository root so packages/shared, agents and db are available (T119).
#
# NODE_IMAGE: UBI 9 minimal Node.js image from registry.redhat.io. The exact tag for Node 26 has NOT been confirmed
# against the registry (authenticated access was not available); see specs/001-complaints-swarm-slice/research.md open
# items. Override with --build-arg NODE_IMAGE=... once the tag is confirmed.
ARG NODE_IMAGE=registry.redhat.io/ubi9/nodejs-26-minimal:latest

FROM ${NODE_IMAGE} AS build
USER 0
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY agents/package.json agents/
COPY db/package.json db/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --omit=dev --ignore-scripts --workspace @clearview/backend --include-workspace-root=false \
 && npm install --no-save --no-package-lock --ignore-scripts tsx@4.23.15
COPY packages/shared packages/shared
COPY agents agents
COPY db db
COPY backend backend
# The context broker (MCP-T02) indexes these Clearview knowledge-base files at start-up.
COPY context-studio context-studio

# Common runtime stage: no package manager, non-root, nothing writable at runtime except tmpfs mounted by compose.
FROM ${NODE_IMAGE} AS runtime
USER 0
RUN rm -f /usr/bin/microdnf /usr/bin/dnf /usr/bin/yum /usr/bin/npm /usr/bin/npx 2>/dev/null; \
    rm -rf /var/cache/* /usr/lib/node_modules/npm 2>/dev/null; true
WORKDIR /app
COPY --from=build --chown=1001:0 /app /app
ENV NODE_ENV=production
USER 1001

FROM runtime AS backend
CMD ["node", "--import", "tsx", "backend/src/main.ts"]

FROM runtime AS mocks
CMD ["node", "--import", "tsx", "backend/src/mocks/main.ts"]

FROM runtime AS mcp
CMD ["node", "--import", "tsx", "backend/src/mcp/main.ts"]

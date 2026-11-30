# syntax=docker/dockerfile:1
# Agents are a library used in-process by the orchestrator (backend image); this image exists so the agent package can be
# type-checked and tested in isolation in CI. It holds no database credentials and exposes no port.
ARG NODE_IMAGE=localhost/clearview-node:26

FROM ${NODE_IMAGE} AS build
USER 0
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY agents/package.json agents/
RUN npm ci --ignore-scripts --workspace @clearview/agents --include-workspace-root=false
COPY packages/shared packages/shared
COPY agents agents

FROM ${NODE_IMAGE} AS runtime
USER 0
RUN rm -f /usr/bin/microdnf /usr/bin/dnf /usr/bin/yum /usr/bin/npm /usr/bin/npx /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack 2>/dev/null; \
    rm -rf /var/cache/* /usr/lib/node_modules/npm /usr/local/lib/node_modules 2>/dev/null; true
WORKDIR /app
COPY --from=build --chown=1001:0 /app /app
USER 1001
CMD ["node", "--version"]

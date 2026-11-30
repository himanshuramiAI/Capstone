# syntax=docker/dockerfile:1
# One-shot `seed` stage: applies the migration if needed, enables role logins, seeds the full 300-case suite (gold, hard-stop and generated cases).
ARG NODE_IMAGE=localhost/clearview-node:26

FROM ${NODE_IMAGE} AS build
USER 0
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY db/package.json db/
RUN npm ci --omit=dev --ignore-scripts --workspace @clearview/db --include-workspace-root=false \
 && npm install --no-save --no-package-lock --ignore-scripts tsx@4.23.15
COPY packages/shared packages/shared
COPY db db

FROM ${NODE_IMAGE} AS seed
USER 0
RUN rm -f /usr/bin/microdnf /usr/bin/dnf /usr/bin/yum /usr/bin/npm /usr/bin/npx /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack 2>/dev/null; \
    rm -rf /var/cache/* /usr/lib/node_modules/npm /usr/local/lib/node_modules 2>/dev/null; true
WORKDIR /app
COPY --from=build --chown=1001:0 /app /app
ENV NODE_ENV=production
USER 1001
CMD ["node", "--import", "tsx", "db/seed/seed-gold.ts", "--all"]

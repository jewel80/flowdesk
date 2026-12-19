# syntax=docker/dockerfile:1
# FlowDesk API — multi-stage, non-root production image.
#   deps     → production-only node_modules (no devDependencies)
#   builder  → full install, prisma generate, nest build, compiled seed
#   runtime  → prod node_modules + build output, runs as the unprivileged `node` user

ARG NODE_IMAGE=node:22.22.0-alpine3.23

# ---------- Production dependencies ----------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
# OpenSSL must be present so Prisma picks the correct musl/openssl-3 engine.
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
# The `prisma` CLI (needed at runtime for `migrate deploy`) survives
# --omit=dev: the lockfile marks it devOptional, as an optional peer of
# @prisma/client. Fail the build if that ever stops being true.
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --no-audit --no-fund
RUN test -x node_modules/.bin/prisma \
 || { echo "prisma CLI missing from production dependencies" >&2; exit 1; }
COPY prisma ./prisma
# Generate the Prisma client + engines into the production node_modules.
RUN ./node_modules/.bin/prisma generate

# ---------- Build ----------
FROM ${NODE_IMAGE} AS builder
WORKDIR /app
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund
COPY prisma ./prisma
RUN npx prisma generate
COPY tsconfig*.json nest-cli.json ./
COPY src ./src
RUN npm run build \
 # Compile the seed script to plain JS so the runtime needs no ts-node.
 && npx tsc -p prisma/tsconfig.seed.json

# ---------- Runtime ----------
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    # No outbound calls: Prisma update check/telemetry and npm update notifier.
    CHECKPOINT_DISABLE=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false

# OpenSSL is required by the Prisma query engine on Alpine.
RUN apk add --no-cache openssl

COPY --from=deps    --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node --chmod=0755 docker-entrypoint.sh ./docker-entrypoint.sh
# `npm test` entry point + dependency-free smoke test it falls back to when
# jest (a devDependency) is absent, as in this image.
COPY --chown=node:node scripts/test.mjs scripts/smoke.test.mjs ./scripts/

USER node
EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=5s --start-period=40s --retries=10 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>r.json()).then(b=>process.exit(b.status==='ok'?0:1)).catch(()=>process.exit(1))"

STOPSIGNAL SIGTERM
ENTRYPOINT ["./docker-entrypoint.sh"]

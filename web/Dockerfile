# syntax=docker/dockerfile:1
# FlowDesk Web — Vite build served by an unprivileged nginx (no Node in the final image).

ARG NODE_IMAGE=node:22.22.0-alpine3.23
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.28.1-alpine3.23

# ---------- Build ----------
FROM ${NODE_IMAGE} AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---------- Runtime (static files + same-origin /api proxy) ----------
FROM ${NGINX_IMAGE} AS runtime

# Runtime configuration, rendered by the image's entrypoint (envsubst on
# /etc/nginx/templates/*.template → /etc/nginx/conf.d/). Override via env.
ENV API_UPSTREAM=api:3000 \
    FRAME_ANCESTORS="'self' https://othe.app https://*.othe.app" \
    NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    NGINX_ENTRYPOINT_QUIET_LOGS=1

USER root
RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=builder --chown=101:101 /app/dist /usr/share/nginx/html
USER 101

EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1

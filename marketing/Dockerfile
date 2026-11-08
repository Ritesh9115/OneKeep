# =========================================================================
# WYNKIE — Public Marketing Website (wynkie.in)
# Multi-stage production container build with lightweight Nginx runtime
# Build Context: Monorepo Root (.)
# =========================================================================

# --- STAGE 1: Builder ---
FROM node:24-bookworm-slim AS builder

WORKDIR /app

# Copy package manifests across monorepo workspaces for root lockfile resolution
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY marketing/package.json ./marketing/
COPY shop/package.json ./shop/
COPY vendor/package.json ./vendor/
COPY admin/package.json ./admin/
COPY delivery/package.json ./delivery/

# Clean workspace install without running backend postinstall scripts
RUN npm ci --ignore-scripts

# Public build-time environment arguments (baked into Vite static bundle)
ARG VITE_API_BASE_URL=https://api.wynkie.in/api/v1
ARG VITE_SHOP_URL=https://shop.wynkie.in

ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_SHOP_URL=$VITE_SHOP_URL

# Copy marketing source code
COPY marketing ./marketing

# Compile production bundle
RUN npm run build:marketing

# --- STAGE 2: Production Nginx Runtime ---
FROM nginx:alpine AS runner

# Remove default nginx static assets and server configuration
RUN rm -rf /usr/share/nginx/html/* /etc/nginx/conf.d/*

# Copy unified SPA server configuration
COPY docker/nginx/spa.conf /etc/nginx/conf.d/default.conf

# Copy compiled static assets from builder stage
COPY --from=builder /app/marketing/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://localhost:80/ || exit 1

CMD ["nginx", "-g", "daemon off;"]

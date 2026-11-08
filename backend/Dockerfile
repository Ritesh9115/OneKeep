# =========================================================================
# WYNKIE — Backend API & Monolith Microservice
# Multi-stage production container build with Prisma native engine support
# Build Context: Monorepo Root (.)
# =========================================================================

# --- STAGE 1: Builder ---
FROM node:24-bookworm-slim AS builder

WORKDIR /app

# Install system dependencies needed for native builds and Prisma engine
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Copy package manifests across monorepo workspaces for root lockfile resolution
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY backend/prisma ./backend/prisma/
COPY backend/prisma.config.js ./backend/
COPY marketing/package.json ./marketing/
COPY shop/package.json ./shop/
COPY vendor/package.json ./vendor/
COPY admin/package.json ./admin/
COPY delivery/package.json ./delivery/

# Clean installation using root lockfile (runs postinstall prisma generate)
RUN npm ci

# --- STAGE 2: Production Runtime ---
FROM node:24-bookworm-slim AS runner

WORKDIR /app

# Install minimal runtime dependencies (OpenSSL is required by Prisma engine, curl for healthchecks)
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Set production environment flags
ENV NODE_ENV=production
ENV PORT=4000
ENV APP_ROLE=api

# Copy dependencies and generated Prisma client from builder
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json /app/package-lock.json ./

# Copy backend application source
COPY backend ./backend

# Non-root security user (node user uid 1000 provided by node:24-bookworm-slim)
USER node

# Expose default HTTP listener port (Render injects PORT at runtime)
EXPOSE 4000

# Container liveness / readiness health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:${PORT:-4000}/api/v1/health || exit 1

# Production entrypoint
CMD ["node", "backend/src/server.js"]

#!/usr/bin/env bash
# =========================================================================
# WYNKIE — Zero-Downtime Production Deployment Script
# Target: Ubuntu 22.04 / 24.04 LTS Single-Host Setup
# =========================================================================

set -e

APP_DIR="/var/www/wynkie"
BACKEND_DIR="${APP_DIR}/backend"

echo "=========================================================="
echo " Starting WYNKIE Soft-Launch Production Deployment"
echo " Time: $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
echo "=========================================================="

# 1. Pull Latest Verified Git Commit
cd "${APP_DIR}"
echo "[1/6] Pulling latest changes from Git repository..."
git fetch origin
git checkout main || git checkout master || git status

# 2. Synchronize Dependencies Cleanly
echo "[2/6] Running clean npm workspace installation..."
npm ci --prefer-offline --no-audit

# 3. Prisma Client Generation & Safe Forward Migration
echo "[3/6] Running Prisma Client generation and migrations..."
cd "${BACKEND_DIR}"
npx prisma generate
npx prisma migrate deploy
cd "${APP_DIR}"

# 4. Build All 5 Frontend Portals
echo "[4/6] Building production bundles for all 5 web portals..."
npm run build:marketing
npm run build:shop
npm run build:vendor
npm run build:admin
npm run build:delivery

# 5. Reload Backend Cluster with Zero Downtime
echo "[5/6] Reloading backend processes via PM2..."
if command -v pm2 &> /dev/null; then
    pm2 reload ecosystem.config.cjs --update-env || pm2 start ecosystem.config.cjs
    pm2 save
else
    echo "PM2 not found in PATH, attempting systemctl reload..."
    sudo systemctl restart wynkie-backend
fi

# 6. Test and Reload Nginx Virtual Hosts
echo "[6/6] Verifying Nginx configuration and reloading..."
sudo nginx -t
sudo systemctl reload nginx

echo "=========================================================="
echo " WYNKIE Soft-Launch Deployment Succeeded!"
echo " Testing API Health Endpoint..."
curl -sSf http://127.0.0.1:4000/api/v1/health || curl -sSf http://127.0.0.1:4000/health
echo ""
echo "=========================================================="


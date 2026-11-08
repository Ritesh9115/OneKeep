# WYNKIE — Controlled Soft-Launch & Direct Domain Deployment Guide

**Date:** November 2026  
**Status:** Soft-Launch Architecture Prepared & Verified  
**Target:** Direct Production Domains (Controlled Soft-Launch, Unannounced)

---

## 1. Domain Mapping Architecture

The platform operates as a cohesive multi-portal monorepo on a single server host, reverse-proxied by Nginx:

| Application / Portal | Production Domain | Build Output / Target | Routing Strategy |
|---|---|---|---|
| **Public Marketing Website** | `https://wynkie.in` | `/var/www/wynkie/marketing/dist` | Static SPA + 301 canonical `www` redirect |
| **Customer Social-Commerce** | `https://shop.wynkie.in` | `/var/www/wynkie/shop/dist` | Static SPA + proxy `/api/` -> `127.0.0.1:4000` |
| **Merchant Vendor Hub** | `https://vendor.wynkie.in` | `/var/www/wynkie/vendor/dist` | Static SPA + proxy `/api/` -> `127.0.0.1:4000` |
| **Admin Console & Governance** | `https://admin.wynkie.in` | `/var/www/wynkie/admin/dist` | Static SPA + proxy `/api/` -> `127.0.0.1:4000` |
| **Delivery Partner App** | `https://delivery.wynkie.in` | `/var/www/wynkie/delivery/dist` | Static SPA + proxy `/api/` -> `127.0.0.1:4000` |
| **Monolithic Backend API** | `https://api.wynkie.in` | Node.js / Express (`127.0.0.1:4000`) | Reverse proxy + WebSockets + SSE Streaming |

---

## 2. DNS Investigation & Required Records

### Current Live DNS Status (Verified via Public DNS Resolvers)
- `wynkie.in` resolves to Hostinger Parking IP `2.57.91.91` (`pixel.dns-parking.com`, `byte.dns-parking.com`).
- Subdomains `api.wynkie.in`, `shop.wynkie.in`, `vendor.wynkie.in`, `admin.wynkie.in`, and `delivery.wynkie.in` do **not** exist yet (`ENOTFOUND`).
- **Live Active Email:** Active Zoho Mail India MX records exist on `wynkie.in`.

---

### CRITICAL INVARIANT: Zoho Mail Preservation
> [!CAUTION]
> `wynkie.in` actively handles corporate email via Zoho Mail India. 
> **NEVER delete, overwrite, or replace the MX records.** 
> Deleting or changing MX records will immediately break corporate business email reception.

#### Preserve These MX Records Exactly:
```text
Type: MX    Host: @    Value: mx.zoho.in     Priority: 10
Type: MX    Host: @    Value: mx2.zoho.in    Priority: 20
Type: MX    Host: @    Value: mx3.zoho.in    Priority: 50
```

#### Merge SPF TXT Record:
- **Existing SPF:** `v=spf1 include:zoho.in ~all`
- **Updated Merged SPF (for Zoho Mail + Resend):**
```text
Type: TXT   Host: @    Value: v=spf1 include:zoho.in include:resend.com ~all
```

#### Preserve Zoho Verification TXT:
```text
Type: TXT   Host: @    Value: zoho-verification=zb80806642.zmverify.zoho.in
```

---

### DNS Records to Create at DNS Provider (Hostinger / Cloudflare)
Replace `<SERVER_PUBLIC_IP>` with the actual public IP address of your production server:

| Type | Name / Host | Points to / Target Value | TTL | Purpose |
|---|---|---|---|---|
| **A** | `@` | `<SERVER_PUBLIC_IP>` | 300 / Auto | Marketing site (`wynkie.in`) |
| **CNAME** | `www` | `wynkie.in` | 300 / Auto | Canonical `www.wynkie.in` alias |
| **A** | `api` | `<SERVER_PUBLIC_IP>` | 300 / Auto | Backend Monolith API (`api.wynkie.in`) |
| **A** | `shop` | `<SERVER_PUBLIC_IP>` | 300 / Auto | Customer Social-Commerce (`shop.wynkie.in`) |
| **A** | `vendor` | `<SERVER_PUBLIC_IP>` | 300 / Auto | Merchant Hub (`vendor.wynkie.in`) |
| **A** | `admin` | `<SERVER_PUBLIC_IP>` | 300 / Auto | Governance Console (`admin.wynkie.in`) |
| **A** | `delivery` | `<SERVER_PUBLIC_IP>` | 300 / Auto | Delivery Partner App (`delivery.wynkie.in`) |

*(Alternatively, a single wildcard A record `* -> <SERVER_PUBLIC_IP>` covers all subdomains).*

---

## 3. Soft-Launch Safeguards Implemented

1. **Search Engine Indexing Prevention:**
   - `<meta name="robots" content="noindex, nofollow" />` embedded in all 5 web portals (`index.html`).
   - `public/robots.txt` containing `User-agent: *\nDisallow: /\n` on all 5 portals.
   - `X-Robots-Tag: "noindex, nofollow, nosnippet, noarchive"` header enforced by Nginx.

2. **Customer Portal Soft-Launch Testing Disclosure:**
   - Top sticky banner on `shop.wynkie.in`:
     `WYNKIE Soft-Launch Preview • Restricted Testing Environment`
   - Checkout page payment disclosure:
     `Sandbox Test Mode: Real payment settlement is disabled. Transactions execute in Cashfree Sandbox mode.`

3. **Backend Security & Multi-Tenancy:**
   - CORS strictly restricted to the 6 WYNKIE domains:
     `https://wynkie.in`, `https://www.wynkie.in`, `https://shop.wynkie.in`, `https://vendor.wynkie.in`, `https://admin.wynkie.in`, `https://delivery.wynkie.in`, `https://api.wynkie.in`.
   - `DEMO_MODE=true` is strictly prohibited in `NODE_ENV=production` (backend crashes on startup if set).
   - Cashfree configured in `sandbox` mode with dynamic POD QR.
   - Outbox worker and reaper worker configured with dedicated connection budgets.

---

## 4. Server Provisioning & Deployment Steps

### Step 1: Base Server Setup (Ubuntu 22.04 or 24.04 LTS)
```bash
sudo apt-get update && sudo apt-get upgrade -y
sudo apt-get install -y nginx git curl ufw certbot python3-certbot-nginx

# Configure UFW Firewall
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable

# Install Node.js 24 LTS via NodeSource
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo npm install -g pm2
```

### Step 2: Clone Monorepo & Configure Production Environment
```bash
sudo mkdir -p /var/www/wynkie
sudo chown -R $USER:$USER /var/www/wynkie
git clone https://github.com/Ritesh9115/OneKeep.git /var/www/wynkie
cd /var/www/wynkie

# Create backend .env from production template
cp backend/.env.production.example backend/.env
nano backend/.env
# (Fill in DATABASE_URL, SUPABASE keys, CASHFREE sandbox keys, RESEND credentials)
```

### Step 3: Install Dependencies, Migrate Database & Build Portals
```bash
cd /var/www/wynkie

# Clean monorepo workspace install
npm ci --prefer-offline

# Prisma generate & forward-only migration
cd backend
npx prisma generate
npx prisma migrate deploy
cd /var/www/wynkie

# Build all 5 frontend portals
npm run build
```

### Step 4: Configure Nginx & Obtain SSL Certificates
```bash
# Copy production Nginx virtual hosts
sudo cp docs/deploy/wynkie-production-nginx.conf /etc/nginx/sites-available/wynkie.conf
sudo ln -s /etc/nginx/sites-available/wynkie.conf /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default

# Obtain Wildcard / Multi-Domain SSL Certificate via Certbot
sudo certbot certonly --nginx \
  -d wynkie.in \
  -d www.wynkie.in \
  -d shop.wynkie.in \
  -d vendor.wynkie.in \
  -d admin.wynkie.in \
  -d delivery.wynkie.in \
  -d api.wynkie.in

# Test and reload Nginx
sudo nginx -t
sudo systemctl reload nginx
```

### Step 5: Start Backend Monolith with PM2
```bash
cd /var/www/wynkie
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

---

## 5. Verification Test Suite (Post-DNS Propagation)

Run these curl commands to verify each endpoint returns HTTP 200 over HTTPS:

```bash
# 1. Marketing Portal
curl -Is https://wynkie.in | grep -E "HTTP|x-robots-tag"
# Expected: HTTP/2 200, x-robots-tag: noindex, nofollow...

# 2. Customer Social-Commerce Portal
curl -Is https://shop.wynkie.in | grep -E "HTTP|x-robots-tag"
# Expected: HTTP/2 200, x-robots-tag: noindex, nofollow...

# 3. Vendor Hub
curl -Is https://vendor.wynkie.in | grep -E "HTTP|x-robots-tag"
# Expected: HTTP/2 200, x-robots-tag: noindex, nofollow...

# 4. Admin Console
curl -Is https://admin.wynkie.in | grep -E "HTTP|x-robots-tag"
# Expected: HTTP/2 200, x-robots-tag: noindex, nofollow...

# 5. Delivery Partner Portal
curl -Is https://delivery.wynkie.in | grep -E "HTTP|x-robots-tag"
# Expected: HTTP/2 200, x-robots-tag: noindex, nofollow...

# 6. Backend API Health
curl -s https://api.wynkie.in/api/v1/health | jq .
# Expected: { "status": "UP", "timestamp": "...", "database": "HEALTHY", "redis": "HEALTHY" }
```


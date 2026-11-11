# WYNKIE — Production Deployment Guide
## Complete Step-by-Step Guide: Deploying Backend to Render (`api.wynkie.in`) & Shop to Vercel (`shop.wynkie.in`)

---

## 📌 Executive Architecture Summary

| Component | Target URL | Hosting Platform | Runtime | Repository Root Directory | Git Branch |
|:---|:---|:---|:---|:---|:---|
| **Backend API** | `https://api.wynkie.in` | **Render** | Docker (or Node 24) | `.` (Monorepo Root) | `main` |
| **Customer Shop** | `https://shop.wynkie.in` | **Vercel** | Vite / Static SPA | `shop` | `main` |

---

# PART 1: Deploy Backend to Render (`api.wynkie.in`)

Render will host the Node.js Express monolith API.

### Step 1: Git Push to GitHub
Pehle sure karein ki aapka local `main` branch GitHub remote par pushed hai:
```bash
git push origin main
```

---

### Step 2: Create Web Service on Render
1. [Render Dashboard](https://dashboard.render.com/) me login karein.
2. Click **New +** ➔ **Web Service**.
3. Apna GitHub repository connect karein: `onekeep local` (ya `wynkie-platform`).

---

### Step 3: Configure Render Service Settings

| Setting Field | Value to Enter / Select | Explanation |
|:---|:---|:---|
| **Name** | `wynkie-api` | Service identifier |
| **Region** | `Singapore (Southeast Asia)` | Closest to India users and AWS ap-south-1 Supabase |
| **Branch** | `main` | Canonical production branch |
| **Root Directory** | `.` *(leave blank or type `.`)* | Monorepo root is required to resolve shared lockfile |
| **Runtime** | **Docker** *(Recommended)* | Dockerfile already configured at `backend/Dockerfile` |
| **Dockerfile Path** | `backend/Dockerfile` | Multi-stage production container with Prisma engine |
| **Docker Context** | `.` | Monorepo root context |
| **Instance Type** | `Starter` ($7/mo) ya standard plan | Minimum 512MB-1GB RAM for Prisma pool & Node runtime |

*(Alternative: Agar Docker ke bina standard Node runtime use karna ho)*:
- **Runtime:** `Node`
- **Build Command:** `npm ci && npm --prefix backend run prisma:generate`
- **Start Command:** `npm --prefix backend start`

---

### Step 4: Health Check & Scaling
- Scroll down to **Advanced** ➔ **Health Check Path**.
- Enter: `/api/v1/health`
*(Render deployment tab tak live nahi karega jab tak ye endpoint HTTP 200 return na kare, ensuring zero downtime).*

---

### Step 5: Environment Variables on Render
Click on **Environment** tab in Render dashboard aur ye variables add karein:

#### Core Runtime & Networking
```env
NODE_ENV=production
PORT=10000
APP_ROLE=api
TRUST_PROXY=1
CORS_ALLOWED_ORIGINS=https://shop.wynkie.in,https://wynkie.in,https://www.wynkie.in,https://vendor.wynkie.in,https://admin.wynkie.in,https://delivery.wynkie.in
```

#### Database (Supabase PostgreSQL)
```env
DATABASE_URL=postgresql://postgres.[PROJECT_REF]:[PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true
DIRECT_URL=postgresql://postgres.[PROJECT_REF]:[PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:5432/postgres
DATABASE_SSL_MODE=require
DATABASE_SSL_REJECT_UNAUTHORIZED=true
DB_POOL_MAX=15
```

#### Supabase Auth & JWT
```env
SUPABASE_URL=https://[PROJECT_REF].supabase.co
SUPABASE_ANON_KEY=[YOUR_SUPABASE_ANON_KEY]
SUPABASE_SERVICE_ROLE_KEY=[YOUR_SUPABASE_SERVICE_ROLE_KEY]
SUPABASE_JWT_SECRET=[YOUR_SUPABASE_JWT_SECRET]
```

#### Redis (Optional / Upstash for Rate Limiting)
```env
REDIS_URL=rediss://default:[PASSWORD]@[HOST]:6379
REDIS_KEY_PREFIX=wynkie:prod:
```

#### Cashfree Payments
```env
CASHFREE_ENV=production
CASHFREE_APP_ID=[YOUR_CASHFREE_APP_ID]
CASHFREE_SECRET_KEY=[YOUR_CASHFREE_SECRET_KEY]
CASHFREE_API_VERSION=2023-08-01
CASHFREE_DIGITAL_POD_QR_ENABLED=true
CASHFREE_EASY_SPLIT_ENABLED=false
```

#### Resend (Transactional Emails & OTPs)
```env
RESEND_API_KEY=[YOUR_RESEND_API_KEY]
RESEND_OTP_FROM_EMAIL=Wynkie <no-reply@wynkie.in>
RESEND_WELCOME_FROM_EMAIL=Wynkie <welcome@wynkie.in>
RESEND_UPDATES_FROM_EMAIL=Wynkie Updates <updates@wynkie.in>
RESEND_SUPPORT_FROM_EMAIL=Wynkie Support <support@wynkie.in>
RESEND_SUPPORT_REPLY_TO=support@wynkie.in
```

#### Cloudinary (Media Storage)
```env
CLOUDINARY_CLOUD_NAME=[YOUR_CLOUD_NAME]
CLOUDINARY_API_KEY=[YOUR_API_KEY]
CLOUDINARY_API_SECRET=[YOUR_API_SECRET]
CLOUDINARY_UPLOAD_FOLDER=wynkie-prod
CLOUDINARY_SECURE=true
```

#### Gemini AI (Discovery & Semantic Search)
```env
GEMINI_API_KEY=[YOUR_GEMINI_API_KEY]
EMBEDDING_PROVIDER=GEMINI
GEMINI_EMBEDDING_MODEL=gemini-embedding-2
GEMINI_GENERATIVE_MODEL=gemini-3.5-flash-lite
GEMINI_GENERATIVE_FALLBACK_MODEL=gemini-3.8-flash
```

#### System Secrets
```env
INTERNAL_SYSTEM_KEY=[GENERATE_RANDOM_32_CHAR_STRING]
OUTBOX_WORKER_SECRET=[GENERATE_RANDOM_32_CHAR_STRING]
```

---

### Step 6: Custom Domain Setup for API (`api.wynkie.in`)
1. Render service page me **Settings** ➔ **Custom Domains** par jayein.
2. Click **Add Custom Domain** ➔ Enter `api.wynkie.in`.
3. Render aapko ek CNAME value dega (e.g. `wynkie-api.onrender.com`).
4. Apne DNS Provider (Cloudflare / GoDaddy / Namecheap) ke DNS Manager me jayein:
   - **Type:** `CNAME`
   - **Name / Host:** `api`
   - **Target / Value:** `wynkie-api.onrender.com` (Render ka CNAME)
   - **TTL:** `Auto` ya `300`
   - **Proxy Status:** DNS Only *(Agar Cloudflare use kar rahe hain to SSL handshake ke liye pehle DNS Only ya Full SSL mode use karein)*.
5. Render automatic Let's Encrypt SSL certificate issue karega.

---

# PART 2: Deploy Customer Shop to Vercel (`shop.wynkie.in`)

Vercel will host the high-performance Vite React 19 single-page application.

### Step 1: Import Project on Vercel
1. [Vercel Dashboard](https://vercel.com/dashboard) me login karein.
2. Click **Add New...** ➔ **Project**.
3. Apna GitHub repository select karein: `onekeep local` (ya `wynkie-platform`).

---

### Step 2: Configure Vercel Project Settings (CRITICAL)

Configure these exact build settings:

| Setting Field | Exact Value to Enter | Why it matters |
|:---|:---|:---|
| **Project Name** | `wynkie-shop` | Vercel project name |
| **Framework Preset** | **Vite** | Automatically detects Vite configuration |
| **Root Directory** | **`shop`** *(Click Edit ➔ Select `shop` folder)* | **Sabse zaroori step!** Root directory `shop` honi chahiye taaki sirf Shop app deploy ho |
| **Build Command** | `npm run build` | Runs `vite build` |
| **Output Directory** | `dist` | Default Vite build output |
| **Install Command** | `npm install` | Installs dependencies cleanly |

---

### Step 3: Vercel Environment Variables
In Vercel **Environment Variables** section, add:

```env
VITE_API_BASE_URL=/api/v1
VITE_SUPABASE_URL=https://[PROJECT_REF].supabase.co
VITE_SUPABASE_ANON_KEY=[YOUR_SUPABASE_ANON_KEY]
VITE_CASHFREE_ENV=production
VITE_CASHFREE_APP_ID=[YOUR_CASHFREE_APP_ID]
VITE_CASHFREE_API_VERSION=2023-08-01
```

> **Notice on `VITE_API_BASE_URL=/api/v1`:**  
> Kyunki repo ke `shop/vercel.json` me already reverse proxy rule configured hai:
> ```json
> {
>   "source": "/api/:path*",
>   "destination": "https://api.wynkie.in/api/:path*"
> }
> ```
> Jab customer `shop.wynkie.in` use karega, to browser direct `/api/v1/...` call karega aur Vercel internally use `https://api.wynkie.in/api/v1/...` par route kar dega. Isse **CORS issue zero ho jata hai** aur browser cookies/session reliably pass hote hain!

---

### Step 4: Click Deploy
Click **Deploy**. Vercel 1–2 minutes me build karke live deployment URL provide kar dega (e.g. `wynkie-shop.vercel.app`).

---

### Step 5: Custom Domain Setup for Shop (`shop.wynkie.in`)
1. Vercel Project page me jayein ➔ **Settings** ➔ **Domains**.
2. Input field me type karein: `shop.wynkie.in` ➔ Click **Add**.
3. Vercel aapko DNS instructions dega:
   - **Type:** `CNAME`
   - **Name / Host:** `shop`
   - **Target / Value:** `cname.vercel-dns.com`
4. Apne DNS Provider me ye CNAME record save karein.
5. Vercel domain ko verify karega aur SSL certificate automatically issue kar dega!

---

# PART 3: Post-Deployment Smoke Test & Verification Checklist

Deploy hone ke baad ye 5 checks verify karein:

1. **Backend Health Check:**
   Open in browser: `https://api.wynkie.in/api/v1/health`
   - Expected Output:
     ```json
     {
       "status": "UP",
       "timestamp": "...",
       "role": "api"
     }
     ```

2. **Shop Webpage Load:**
   Open: `https://shop.wynkie.in`
   - WYNKIE wordmark mobile top bar load hona chahiye.
   - Stories row and local discovery cards render hone chahiye.

3. **Proxy Connectivity Test:**
   Browser DevTools (F12) ➔ Network tab:
   - Koi bhi API call (e.g., `/api/v1/stories` ya `/api/v1/discovery`) check karein.
   - Status: HTTP 200 ya 304 aana chahiye (No `ECONNREFUSED` or `502 Bad Gateway`).

4. **Reels & Product Details:**
   Navigate to `https://shop.wynkie.in/reels`
   - Creator follow row aur 1-tap Add to Cart test karein.

5. **Public Profiles:**
   Open `https://shop.wynkie.in/u/pooja_v` and `https://shop.wynkie.in/v/theobroma`
   - Verified vendor storefront and customer public profile properly render hone chahiye.

---

## 🛠️ Quick Troubleshooting Guide

| Issue | Root Cause | Solution |
|:---|:---|:---|
| **Render: Build failed: Cannot find module `prisma`** | Monorepo root lockfile not copied | Ensure Dockerfile context is `.` (Root) or run `npm ci && npm --prefix backend run prisma:generate` |
| **Vercel: 404 Not Found on route change (e.g. `/reels`)** | SPA Client-Side Routing not rewritten | `shop/vercel.json` me `"source": "/(.*)", "destination": "/index.html"` already present hai. Ensure Root Directory is set to `shop`. |
| **CORS blocked on API requests** | Origin mismatch in backend env | Render me `CORS_ALLOWED_ORIGINS` variable me `https://shop.wynkie.in` exact match hona chahiye (no trailing slash). |
| **Database connection pool exhaustion** | Pool size too high for Supabase Nano tier | Keep `DB_POOL_MAX=15` and always connect via port `6543` with `?pgbouncer=true`. |


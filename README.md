# OneKeep — Modular Monolith Backend API

Production-ready backend platform developed for enterprise multi-tenant business management across retail, services, rentals, and restaurant verticals.

## Runtime & Engine Specifications

- **Primary Runtime:** Node.js 26 Active LTS (`.nvmrc`, `.node-version`)
- **Compatibility Target:** Node.js 24 Maintenance LTS (`>=24.11.0`)
- **Package Manager:** npm >= 10.0.0
- **Module System:** CommonJS (`"type": "commonjs"`)
- **Database / ORM:** PostgreSQL / Supabase with Prisma 7.10.x & `@prisma/adapter-pg`

## Quick Start & Local Development

```bash
# 1. Switch to supported Node LTS (v26 or v24)
nvm use || nvm install 26

# 2. Install dependencies & auto-generate Prisma Client
npm ci

# 3. Verify Prisma schema and formatting
npm run prisma:validate
npx prisma format --check

# 4. Run platform regression tests (618 Unit & Domain Tests)
npm run test:platform

# 5. Run MOD-12 dedicated test suite (102 Tests)
npm run test:mod12
```

For detailed CI workflow architecture, Prisma Client lifecycle, and testing standards, see [CI & Testing Guide](docs/architecture/ci-and-testing-guide.md).

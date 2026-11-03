# OneKeep — Modular Monolith Backend API

Production-ready backend platform developed for enterprise multi-tenant business management across retail, services, rentals, and restaurant verticals.

## Quick Start & Local Development

```bash
# Install dependencies & auto-generate Prisma Client
npm install

# Verify Prisma schema
npm run prisma:validate

# Run platform regression tests (618 Unit & Domain Tests)
npm run test:platform
```

For detailed CI workflow architecture, Prisma Client lifecycle, and testing standards, see [CI & Testing Guide](docs/architecture/ci-and-testing-guide.md).

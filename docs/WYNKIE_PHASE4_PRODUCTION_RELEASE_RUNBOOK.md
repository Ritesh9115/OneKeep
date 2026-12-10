# WYNKIE Phase 4 — Production Release Runbook & Rollback Plan

**Release Candidate Branch**: `feature/admin-phase-4-release`  
**Previous Production `main` Baseline**: `3792a933fb4292b35319037a796147aced248845`  
**Target Supabase Project Ref**: `urzdpqitwtliccgjrufh`

---

## 1. Pre-Deployment Verification Gates (Mandatory)

1. **GitHub Actions CI**: Confirm `backend-verify` (Node 24 & 26), `postgres-integration` (`prisma migrate deploy` + Phase 6A/6C PG tests), and `apps-verify` (Shop, Marketing, Vendor, Admin, Delivery on Node 24 & 26) are all **GREEN** on the exact `feature/admin-phase-4-release` commit SHA.
2. **Fresh Production Backup & Restore Verification**:
   - Supabase Free plan does not provide automatic PITR.
   - Before any production migration, take a fresh timestamped `pg_dump` custom-format backup (`public` schema + data) stored outside Git, verify with `pg_restore --list`, and test restore into a disposable PostgreSQL instance.
3. **Supabase Dashboard URL Configuration**:
   - Site URL: `https://shop.wynkie.in`
   - Redirect URLs allowlist MUST include:
     - `https://shop.wynkie.in/auth/callback`
     - `https://vendor.wynkie.in/auth/callback`
     - `https://admin.wynkie.in/auth/callback` (if OAuth enabled)
     - `https://delivery.wynkie.in/auth/callback`

---

## 2. Ordered Production Deployment Sequence (Requires Explicit Approval per Gate)

1. **Gate A — Backup**: Create & validate fresh production `pg_dump` archive.
2. **Gate B — Database Migrations** (`backend/prisma/migrations`):
   - `20261210153000_admin_phase1_employee_identity_geography_hiring`
   - `20261210164500_admin_phase2_support_tickets_disputes`
   - `20261210173000_admin_phase3_intelligence_control_center`
   - Command (with production `DATABASE_URL` verified to `urzdpqitwtliccgjrufh`):
     ```bash
     cd backend && npx prisma migrate deploy
     ```
3. **Gate C — Merge to `main` & Deploy Render (`wynkie-api` & `wynkie-outbox-worker`)**:
   - Merge `feature/admin-phase-4-release` → `main` only after Gate A & Gate B succeed.
   - Verify `https://api.wynkie.in/api/v1/health` returns `200 OK` with healthy DB/Redis status.
4. **Gate D — Root Core Admin Bootstrap** (separate explicit approval):
   - Execute bootstrap script for `admin@wynkie.in` (assigns `CORE_ADMIN`, Employee ID `01`, audit log).
   - Verify Admin login (`admin.wynkie.in`), Email OTP delivery, and AAL2 MFA enrollment.
5. **Gate E — Vercel Frontend Promotion**:
   - Promote/deploy `admin.wynkie.in`, `vendor.wynkie.in`, `shop.wynkie.in`, `delivery.wynkie.in`, and `wynkie.in` **only after** `api.wynkie.in` passes health & auth smoke checks.
6. **Gate F — Live Smoke Tests**:
   - `shop.wynkie.in` password + Google OAuth → returns to `shop.wynkie.in/auth/callback`.
   - `vendor.wynkie.in` password + Google OAuth → returns to `vendor.wynkie.in/auth/callback`.
   - `admin.wynkie.in` Employee ID `01` OTP login + AAL2 MFA + Analytics/KYC/Control Center read checks.

---

## 3. Rollback Procedures

- **Frontend (Vercel)**: Instant rollback via Vercel Dashboard → Deployments → Promote previous production deployment (`3792a93` era).
- **Backend & Worker (Render)**: Roll back `wynkie-api` and `wynkie-outbox-worker` to previous passing Render deploy for `3792a933fb4292b35319037a796147aced248845`.
- **Database Migrations**: Phase 1–3 migrations are strictly additive (`CREATE TABLE IF NOT EXISTS`, no `DROP`/`ALTER` on existing tables). Existing `main` code remains backward-compatible with these additive tables; if a forward-fix is needed, apply a new additive migration rather than destructive `DROP`.
- **OAuth / Email Hook**: Revert Supabase Redirect URLs or Send Email Hook secret in Supabase Dashboard if provider config fails.

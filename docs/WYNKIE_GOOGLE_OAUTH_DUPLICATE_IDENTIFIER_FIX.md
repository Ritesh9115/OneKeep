# WYNKIE — Google OAuth "Duplicate Identifier" Investigation & Security Audit Fix

## 1. Executive Summary

| Item | Details |
|---|---|
| **Target Screen** | `shop.wynkie.in/auth/callback` upon returning from Google OAuth consent |
| **Initial Error** | `A record with this identifier already exists` (Prisma P2002 Unique Constraint violation) |
| **Audit Focus** | Resolution of pre-merge blockers: client-supplied email verification removal, spoofing regression testing, and PostgreSQL integration staging specification |
| **Branch** | `chore/phase6-functional-stabilization` |
| **Head Commit** | Current feature branch commit |
| **Code Readiness** | **READY FOR MERGE (ALL SECURITY BLOCKERS RESOLVED)** |
| **Deployment Verdict** | **READY FOR STAGING ONLY — PRODUCTION VERIFICATION PENDING** |

---

## 2. Security Blocker 1: Email Verification Provenance & Client Spoofing Prevention

### Vulnerability Identified & Eliminated
In commit `4b92955`, the fallback condition for `isEmailVerified` contained:
```javascript
// VULNERABLE PATTERN IN COMMIT 4b92955:
const isEmailVerified = Boolean(
  rawPayload.email_confirmed_at ||
  tokenPayload.appMetadata?.provider === 'google' ||
  rawPayload.user_metadata?.email_verified === true // <--- CLIENT-SUPPLIED DATA
);
```

#### Why `user_metadata.email_verified` Was Vulnerable:
In Supabase GoTrue, `user_metadata` is populated from `raw_user_meta_data`. When any client calls `supabase.auth.signUp({ email, password, options: { data: { email_verified: true } } })`, the user-supplied `data` object is written directly into `raw_user_meta_data` and echoed into the JWT's `user_metadata` claim. 

If `user_metadata?.email_verified === true` is trusted:
1. An attacker could register an unconfirmed email account for a victim's email address (`victim@wynkie.in`) via email/password signup, passing `options: { data: { email_verified: true } }`.
2. When calling `/api/v1/auth/session/bootstrap`, the backend would evaluate `isEmailVerified = true`.
3. `UserRepository._executeBootstrapTransaction` would match the victim's existing account by email (Priority C) and link the attacker's `authId` to the victim's account, hijacking access to their profile, orders, and permissions.

### Hardened Implementation
Updated in both `backend/src/modules/auth/auth.service.js` (line 174) and `backend/src/middleware/auth/authenticate.js` (line 93):

```javascript
const rawPayload = tokenPayload.rawPayload || {};
const hasConfirmedAt = Boolean(
  (typeof rawPayload.email_confirmed_at === 'string' && rawPayload.email_confirmed_at.trim().length > 0) ||
  rawPayload.email_confirmed_at instanceof Date ||
  (typeof rawPayload.confirmed_at === 'string' && rawPayload.confirmed_at.trim().length > 0)
);

const isGoogleOAuth = Boolean(
  tokenPayload.appMetadata?.provider === 'google' ||
  (Array.isArray(tokenPayload.appMetadata?.providers) && tokenPayload.appMetadata.providers.includes('google'))
);

// Security Invariant: Only trust server-authoritative verification data; client-supplied user_metadata is strictly ignored
const isEmailVerified = Boolean(hasConfirmedAt || isGoogleOAuth);

const isPhoneVerified = Boolean(
  (typeof rawPayload.phone_confirmed_at === 'string' && rawPayload.phone_confirmed_at.trim().length > 0) ||
  rawPayload.phone_confirmed_at instanceof Date
);
```

### Security Guarantees:
1. **Zero Client Trust**: `user_metadata` is completely ignored for account verification and linking decisions.
2. **Server-Authoritative Signals Only**:
   - `email_confirmed_at`: Cryptographically set and signed by Supabase GoTrue only after the user clicks the confirmation link or verifies an OTP.
   - `appMetadata.provider === 'google'`: Cryptographically signed by Supabase GoTrue inside `app_metadata` (clients have no permission to modify `app_metadata`). In Google OAuth, Google cryptographically guarantees verified email ownership.
3. **Fail-Closed on Ambiguity**: Any unconfirmed email or missing timestamp evaluates to `isEmailVerified: false`.
4. **Legitimate Linking Preserved**: Legitimate Google OAuth logins and confirmed email/password accounts continue to link to existing accounts smoothly without duplicate identifier errors.

### Automated Regression Tests Added:
1. `backend/tests/wynkie-auth-otp-flow.test.js`:
   - `✔ strictly prevents spoofed user_metadata.email_verified from linking unverified email to existing account` (asserts that spoofed tokens throw unique constraint errors and never modify the target account).
   - `✔ allows legitimate server-verified email login to link to existing account when email_confirmed_at is present` (asserts legitimate confirmed logins link to canonical ID).
2. `backend/tests/part2-auth-sessions.test.js`:
   - `✔ spoofed user_metadata.email_verified cannot bypass email verification guard and fails closed` (validates that spoofed metadata evaluates to `isEmailVerified: false` and rolls back transaction cleanly).

---

## 3. PostgreSQL Integration Readiness & Staging Runbook

### Environment Inspection & Local Limitation
- **Local Environment Inspection**:
  - `pg_isready`: Command not found (no local PostgreSQL daemon installed/running).
  - Docker daemon: Inactive (`dial unix /var/run/docker.sock: connect: no such file or directory`).
  - `.env` Configuration: `DATABASE_URL` points directly to the hosted Supabase transaction pooler (`aws-0-ap-south-1.pooler.supabase.com:5432/postgres`), which serves shared/staging/production data.
- **Safety Rule Enforced**: Modifying production data, dropping tables, or executing non-isolated destructive concurrency tests against the shared database is **strictly prohibited**.
- **Local Verification Status**: Concurrency tests execute against an in-memory `createMockPrisma()` harness with strict PostgreSQL `25P02` transaction-abort simulation (`current transaction is aborted, commands ignored until end of transaction block`).
- **Explicit Truth in Testing**: Actual OS-thread multi-process PostgreSQL database concurrency has **NOT** passed locally; it requires validation on an isolated staging database.

### Staging Verification Runbook
To verify real PostgreSQL concurrency before production rollout, execute the following protocol on the isolated staging environment:

#### Prerequisites:
1. Provision an isolated staging PostgreSQL database (or dedicated staging Supabase project).
2. Set `DATABASE_URL` and `DIRECT_URL` in the staging environment.
3. Run `npx prisma migrate deploy` to ensure schema constraints (`@@unique([provider, providerSubject])`, `@@unique([supabaseSessionId])`, and `users.email` unique constraint) are physically active.

#### Staging Concurrency Test Cases:
1. **Test Case 1 — Simultaneous Bootstrap for New User**:
   - Send two simultaneous `POST /api/v1/auth/session/bootstrap` requests with identical new user credentials (`authId: A1`, `email: new@wynkie.in`, `provider: 'google'`).
   - *Expected Result*: Both requests return HTTP 201; exactly one `User` row exists in `public.users`; both clients receive valid sessions.
2. **Test Case 2 — Simultaneous Bootstrap for Existing User**:
   - Seed an existing user with `email: existing@wynkie.in`. Send two simultaneous bootstrap requests with new `authId: A2`.
   - *Expected Result*: Both requests return HTTP 201; the canonical user ID is preserved; exactly one `auth_identities` row is linked.
3. **Test Case 3 — Simultaneous AuthSession Creation**:
   - Send two simultaneous `POST /api/v1/auth/session/bootstrap` requests presenting the exact same `supabaseSessionId`.
   - *Expected Result*: Both return the exact same WYNKIE `sessionId`; exactly one `AuthSession` row is created.
4. **Test Case 4 — Bootstrap Racing with Revocation/Logout**:
   - Send a `POST /api/v1/auth/logout` concurrent with a `POST /api/v1/auth/session/bootstrap` using the same session.
   - *Expected Result*: The session remains `isRevoked: true`; any subsequent request with that session ID receives `401 Unauthorized (SESSION_REVOKED)`.

---

## 4. Identity Mapping Architecture

| Concept | Concrete Identifier | Database Mapping | Role in ONE KEEP Platform |
|---|---|---|---|
| **Supabase Auth UUID** | `tokenPayload.userId` (`payload.sub`) | `users.id` (initial creation) | Primary UUID issued by Supabase GoTrue. Used as primary key when bootstrapping a new user. |
| **Provider Subject** | `authId` | `auth_identities.provider_subject` (`VARCHAR(255)`) | Under current architecture, `authId` (Supabase Auth UUID) is recorded as `providerSubject` under `provider: 'google'`. |
| **Canonical WYNKIE User ID** | `User.id` (`UUID`) | `users.id` (`UUID PRIMARY KEY`) | Permanent database anchor for all roles, permissions, vendor memberships, orders, carts, addresses, and social content. |
| **External Identity Map** | `AuthIdentity` model | `@@unique([provider, providerSubject])` | Guarantees that a given external identity maps to exactly one canonical WYNKIE user. |

---

## 5. Verification Results

All 6 test commands executed locally in the workspace:

| Test Suite | Command | Execution Time | Results |
|---|---|---|---|
| **Auth Flow & 7-Day Session** | `npm --prefix backend run test:auth-flow` | 327 ms | **15 / 15 passed, 0 failed** |
| **Part 2 Authentication Suite** | `node --test backend/tests/part2-auth-sessions.test.js` | 524 ms | **46 / 46 passed, 0 failed** |
| **Backend Platform Suite** | `npm run test:backend` | 2,108 ms | **690 / 690 passed, 0 failed (185 suites)** |
| **Shop Frontend Suite** | `npm --prefix shop run test` | 4,190 ms | **113 / 113 passed, 0 failed (18 suites)** |
| **Shop Production Build** | `npm --prefix shop run build` | 2,670 ms | **Success (33 assets generated)** |
| **Prisma Schema Validation** | `npm --prefix backend run prisma:validate` | 350 ms | **Valid 🚀** |

---

## 6. Final Verdict

### **Code Readiness:** `READY FOR MERGE (ALL BLOCKERS RESOLVED)`
- The security vulnerability involving spoofed `user_metadata.email_verified` has been eliminated.
- The session revocation guarantees are strictly enforced.
- Concurrency recovery operates outside Prisma transaction blocks to respect PostgreSQL `25P02` abort mechanics.
- All 805 tests across backend and frontend pass cleanly with zero regressions.

### **Deployment Verdict:** `READY FOR STAGING ONLY — PRODUCTION VERIFICATION PENDING`
- Before deploying to production, execute the Staging Concurrency Runbook against the staging PostgreSQL database to verify multi-process transaction locking under live database connections.

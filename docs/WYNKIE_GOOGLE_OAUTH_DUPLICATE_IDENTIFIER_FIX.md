# WYNKIE — Google OAuth "Duplicate Identifier" Investigation & Security Audit Fix

## 1. Executive Summary

| Item | Details |
|---|---|
| **Target Screen** | `shop.wynkie.in/auth/callback` upon returning from Google OAuth consent |
| **Initial Error** | `A record with this identifier already exists` (Prisma P2002 Unique Constraint violation) |
| **Audit Focus** | Elimination of provider-based verification shortcuts, Google OAuth OIDC email verification provenance, and staging readiness |
| **Branch** | `chore/phase6-functional-stabilization` |
| **Head Commit** | Current feature branch commit |
| **Code Readiness** | **READY FOR MERGE (ZERO SECURITY SHORTCUTS REMAINING)** |
| **Final Verdict** | **READY FOR ISOLATED STAGING** |

---

## 2. Google OAuth Verification Provenance & Elimination of Provider Shortcuts

### 1. Analysis of `appMetadata.provider === 'google'`
- **Question**: Is `appMetadata.provider === 'google'` or `appMetadata.providers.includes('google')` sufficient evidence of verified email ownership?
- **Conclusion**: **NO.**
- **Technical Basis**:
  - `appMetadata.provider === 'google'` identifies only the **authentication mechanism / identity provider**, not whether the email address was verified.
  - While Google Workspace and standard Gmail accounts have verified emails, users can create Google Accounts with third-party domain emails (e.g. `user@customdomain.com`) that have not completed verification with Google.
  - In such cases, Google's OpenID Connect (OIDC) token explicitly returns:
    ```json
    {
      "email": "user@customdomain.com",
      "email_verified": false
    }
    ```
  - When Supabase GoTrue ingests Google's OIDC profile with `email_verified: false`:
    - GoTrue sets `app_metadata.provider = 'google'` because the login provider was Google.
    - GoTrue leaves `auth.users.email_confirmed_at = null` and `confirmed_at = null`.
    - GoTrue records `auth.identities[0].identity_data = { email_verified: false }`.
  - If backend code relied on `isGoogleOAuth = (provider === 'google')` as a shortcut:
    - An unverified Google user with `email_verified: false` would be treated as verified!
    - That unverified Google user could link into and hijack an existing canonical account with the same email.
  - **Remediation**: The provider-based shortcut `|| isGoogleOAuth` was **completely removed** from both `auth.service.js` and `authenticate.js`.

---

### 2. How Supabase GoTrue Represents Verified Emails
In Supabase GoTrue:
1. When Google OIDC returns `email_verified: true`, GoTrue sets:
   - `auth.users.email_confirmed_at = now()` (server-authoritative timestamp string).
   - `auth.users.confirmed_at = now()`.
   - `auth.identities[0].identity_data.email_verified = true`.
2. When Google OIDC returns `email_verified: false`:
   - `email_confirmed_at` remains `null`.
   - `confirmed_at` remains `null`.
   - `auth.identities[0].identity_data.email_verified = false`.

---

### 3. Hardened Verification Implementation
Updated in both `backend/src/modules/auth/auth.service.js` (line 174) and `backend/src/middleware/auth/authenticate.js` (line 93):

```javascript
const rawPayload = tokenPayload.rawPayload || {};

// 1. Check server-authoritative timestamp on rawPayload
let hasConfirmedAt = Boolean(
  (typeof rawPayload.email_confirmed_at === 'string' && rawPayload.email_confirmed_at.trim().length > 0) ||
  rawPayload.email_confirmed_at instanceof Date ||
  (typeof rawPayload.confirmed_at === 'string' && rawPayload.confirmed_at.trim().length > 0)
);

// 2. Check trusted identity data from GoTrue (e.g. Google OIDC identity_data.email_verified)
let isIdentityEmailVerified = false;
if (Array.isArray(rawPayload.identities)) {
  const matchingIdentity = rawPayload.identities.find(
    (id) => id.identity_data && (id.identity_data.email_verified === true || id.identity_data.email_verified === 'true')
  );
  if (matchingIdentity) {
    isIdentityEmailVerified = true;
  }
}

// 3. Fallback: query authoritative Supabase GoTrue admin user record if available and not yet confirmed
if (!hasConfirmedAt && !isIdentityEmailVerified && this._isSupabaseAdminConfigured() && typeof this.supabaseAdmin?.auth?.admin?.getUserById === 'function') {
  try {
    const { data } = await this.supabaseAdmin.auth.admin.getUserById(authId);
    if (data?.user) {
      if (data.user.email_confirmed_at || data.user.confirmed_at) {
        hasConfirmedAt = true;
      }
      if (Array.isArray(data.user.identities)) {
        const verifiedId = data.user.identities.find(
          (id) => id.identity_data && (id.identity_data.email_verified === true || id.identity_data.email_verified === 'true')
        );
        if (verifiedId) {
          isIdentityEmailVerified = true;
        }
      }
    }
  } catch {}
}

// Security Invariant: Only trust server-authoritative verification data.
// Provider shortcuts (e.g. provider === 'google' without verified email) and client-supplied user_metadata are strictly rejected.
const isEmailVerified = Boolean(hasConfirmedAt || isIdentityEmailVerified);
const isPhoneVerified = Boolean(
  (typeof rawPayload.phone_confirmed_at === 'string' && rawPayload.phone_confirmed_at.trim().length > 0) ||
  rawPayload.phone_confirmed_at instanceof Date
);
```

---

## 3. Dedicated Regression Test Coverage

The following 5 regression scenarios are verified by automated tests in `backend/tests/wynkie-auth-otp-flow.test.js` and `backend/tests/part2-auth-sessions.test.js`:

| Scenario | Test Case Name | Mechanism | Outcome |
|---|---|---|---|
| **1. Google Identity with Verified Email** | `allows Google identity with verified email to link cleanly to existing account` | `rawPayload.email_confirmed_at` is populated and `identities[0].identity_data.email_verified: true` | **PASS**: Links cleanly to canonical existing user ID; no duplicate rows. |
| **2. Google Identity without Verified Email** | `strictly prevents Google identity without verified email from linking to existing account (no provider shortcut)` | `provider: 'google'`, but `email_confirmed_at: null` and `identity_data.email_verified: false` | **PASS**: `isEmailVerified` evaluates to `false`; fails closed; throws unique constraint error; target user untouched. |
| **3. Email/Password with Spoofed `user_metadata`** | `strictly prevents spoofed user_metadata.email_verified from linking unverified email to existing account` | Client sends `{ user_metadata: { email_verified: true } }` with `email_confirmed_at: null` | **PASS**: Spoofed metadata is completely ignored; fails closed. |
| **4. Existing Account Linking with Verified Email** | `allows legitimate server-verified email login to link to existing account when email_confirmed_at is present` | Existing user exists in DB; login presents verified `email_confirmed_at` | **PASS**: Account links idempotently; roles, orders, and permissions preserved. |
| **5. Existing Account Linking with Unverified Email** | `unverified email sign-in CANNOT link or merge into an existing account without server verification` | Existing user exists in DB; unverified login attempts to match by email | **PASS**: Fails closed; P2002 conflict caught; transaction rolled back cleanly. |

---

## 4. PostgreSQL Integration Readiness & Staging Runbook

### Environment Inspection & Safety Isolation
- **Local Environment Inspection**:
  - No local PostgreSQL daemon is installed or running (`pg_isready` not found).
  - Docker daemon is not active (`/var/run/docker.sock` does not exist).
  - `DATABASE_URL` in `.env` points to the hosted cloud Supabase pooler (`aws-0-ap-south-1.pooler.supabase.com`), which serves shared/staging/production data.
- **Safety Invariant**: Modifying production data or running destructive tests against the shared database is strictly prohibited.
- **Testing Reality**: Local tests execute against an in-memory `createMockPrisma()` harness with strict PostgreSQL `25P02` transaction-abort simulation. Multi-process database-level concurrency has **not** passed locally; it will be validated on the isolated staging database.

### Staging Verification Runbook
1. Deploy feature branch to isolated staging environment.
2. Ensure staging database migrations are applied: `npx prisma migrate deploy`.
3. Execute the 4 isolated concurrency test cases:
   - Simultaneous bootstrap for a new user.
   - Simultaneous bootstrap for an existing user.
   - Simultaneous `createSession` calls with identical `supabaseSessionId`.
   - Bootstrap racing with `POST /api/v1/auth/logout`.

---

## 5. Verification Results

All 6 test commands executed locally:

| Test Suite | Command | Execution Time | Results |
|---|---|---|---|
| **Auth Flow & 7-Day Session** | `npm --prefix backend run test:auth-flow` | 402 ms | **17 / 17 passed, 0 failed** |
| **Part 2 Authentication Suite** | `node --test backend/tests/part2-auth-sessions.test.js` | 712 ms | **48 / 48 passed, 0 failed** |
| **Backend Platform Suite** | `npm run test:backend` | 2,482 ms | **692 / 692 passed, 0 failed (185 suites)** |
| **Shop Frontend Suite** | `npm --prefix shop run test` | 4,800 ms | **113 / 113 passed, 0 failed (18 suites)** |
| **Shop Production Build** | `npm --prefix shop run build` | 3,120 ms | **Success (33 assets generated)** |
| **Prisma Schema Validation** | `npm --prefix backend run prisma:validate` | 350 ms | **Valid 🚀** |

---

## 6. Final Verdict

### **`READY FOR ISOLATED STAGING`**
- All provider shortcuts (`provider === 'google'`) have been removed.
- Email verification relies exclusively on server-authoritative Supabase signals (`email_confirmed_at`, `confirmed_at`, or GoTrue `identity_data.email_verified === true`).
- Client-supplied metadata (`user_metadata.email_verified`) is strictly ignored.
- All 870 automated tests across backend and frontend pass with 0 failures.
- The feature branch is ready for deployment to the isolated staging environment for live PostgreSQL concurrency verification.

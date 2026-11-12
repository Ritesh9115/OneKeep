# WYNKIE — Google OAuth "Duplicate Identifier" Investigation & Security Audit Fix

## 1. Executive Summary

| Item | Details |
|---|---|
| **Target Screen** | `shop.wynkie.in/auth/callback` upon returning from Google OAuth consent |
| **Initial Error** | `A record with this identifier already exists` (Prisma P2002 Unique Constraint violation) |
| **Audit Focus** | Security audit of commit `5252c5e` regarding session revocation, PostgreSQL transaction abort mechanics, and verified account linking |
| **Branch** | `chore/phase6-functional-stabilization` |
| **Verdict** | **READY FOR FINAL PRE-MERGE REVIEW** |

---

## 2. Findings from the Security & Transaction Audit

### Vulnerability 1: Revoked AuthSession Reactivation Flaw (CONFIRMED & FIXED)
- **Vulnerability**: In `session.service.js` under commit `5252c5e`, catching `P2002` in `createSession()` reset `isRevoked: false`, `revokedAt: null`, and extended `expiresAt`. If a user logged out or a session was revoked due to suspicious activity, any subsequent bootstrap call presenting the old Supabase token/session ID would have silently reactivated the revoked session, completely bypassing logout and revocation controls.
- **Remediation**:
  - `createSession()` and `findOrCreateByProviderSession()` strictly check `if (existing.isRevoked)` and immediately throw `401 Unauthorized (ErrorCodes.SESSION_REVOKED)`.
  - A revoked session is **NEVER** un-revoked or reactivated.
  - Expired sessions (`existing.expiresAt <= now`) strictly throw `401 Unauthorized (ErrorCodes.SESSION_EXPIRED)` and are never revived.
  - Ownership is strictly enforced (`existing.userId === userId`).
  - Legitimate new logins after logout/revocation obtain a fresh Supabase session ID from GoTrue, which creates a brand new, distinct WYNKIE `AuthSession`.

### Vulnerability 2: Intra-Transaction P2002 Querying inside Aborted PostgreSQL Blocks (CONFIRMED & FIXED)
- **Vulnerability**: In PostgreSQL, when any query inside a transaction block (`BEGIN ... COMMIT`) violates a unique constraint (`P2002`), PostgreSQL transitions the transaction connection to an **ABORTED** state (`25P02: current transaction is aborted, commands ignored until end of transaction block`). Catching the JavaScript exception inside `prisma.$transaction(async (tx) => ...)` does NOT un-abort the PostgreSQL transaction; any subsequent `tx.user.findFirst(...)` query on the same `tx` client fails immediately on real RDS/PostgreSQL instances.
- **Remediation**:
  - Completely removed intra-transaction `try/catch` and recovery queries inside `_executeBootstrapTransaction(tx, params)`.
  - Implemented an **outer transaction-level retry reconciliation strategy** in `UserRepository.bootstrapUserFromAuth()`.
  - If a concurrent write causes `P2002`, the transaction is rolled back completely by PostgreSQL. The retry loop catches the conflict outside `$transaction`, introduces jittered backoff (15–35ms), and initiates a fresh transaction on a healthy connection.
  - On the retry, the lookup finds the newly committed user and proceeds along the link/update path without any conflict.
  - Implemented transactional abort simulation in `createMockPrisma` to prevent regressions and verify transaction abort safety.

### Vulnerability 3: Account Linking Without Cryptographic Server Verification (CONFIRMED & FIXED)
- **Vulnerability**: Matching an existing user solely by email or phone without verifying that the caller cryptographically owns the address/number could allow an attacker to sign up with an unverified email address and merge with an existing account.
- **Remediation**:
  - Added `isEmailVerified` and `isPhoneVerified` requirements to `bootstrapUserFromAuth()`.
  - In `AuthService.bootstrapSession()` and `authenticate.js`, verification flags are derived strictly from server-verified JWT claims:
    - `rawPayload.email_confirmed_at`
    - `tokenPayload.appMetadata?.provider === 'google'` (Google OAuth emails are verified by Google identity infrastructure)
    - `rawPayload.user_metadata?.email_verified === true`
    - `rawPayload.phone_confirmed_at`
  - Frontend-supplied parameters or unverified flags are never trusted.
  - If `isEmailVerified === false`, email matching is bypassed entirely; unverified accounts cannot link, merge, or overwrite an existing account.

---

## 3. Provider Subject vs. Supabase Auth User UUID

| Concept | Identifier | What It Stores | Role in ONE KEEP |
|---|---|---|---|
| **Supabase Auth UUID** | `tokenPayload.userId` (`payload.sub`) | UUID assigned by Supabase GoTrue to the authenticated account | Primary key of new users (`users.id = authId`) when registering initially |
| **Provider Subject** | `auth_identities.providerSubject` | Provider-specific unique subject identifier (`authId` or Google OAuth `sub`) | Unique identity key under `(provider, provider_subject)`. Maps an identity provider account to exactly one canonical WYNKIE `users.id` |
| **Canonical WYNKIE User ID** | `users.id` | Internal PostgreSQL primary key UUID in `public.users` | Permanent anchor for all roles, permissions, vendor memberships, orders, carts, addresses, and social content |

Because of `@@unique([provider, providerSubject])`:
- A given Google OAuth subject maps unambiguously to exactly one canonical WYNKIE user.
- If a user previously existed in `users` (e.g. from password signup or invite), linking records an `AuthIdentity` entry pointing to the canonical `user.id`.
- The user's platform roles, vendor permissions, order history, addresses, and profiles remain attached to their existing canonical user ID without data duplication or loss.
- `findUserWithRolesAndPermissions` and `findUserById` resolve `auth_identities.providerSubject` seamlessly if an external auth UUID is passed.

---

## 4. Concurrency & Transaction Strategy

```
Client Request -> POST /api/v1/auth/session/bootstrap
                     │
                     ▼
          AuthService.bootstrapSession
                     │
                     ▼
         UserRepository.bootstrapUserFromAuth
                     │
          ┌──────────┴──────────┐
          │ Attempt 1 (tx)      │
          │ - Check authId      │
          │ - Check identity    │
          │ - Check verified email
          │ - If not found: create
          └──────────┬──────────┘
                     │
             [Concurrent race?]
             /                \
        [Success]          [P2002 Conflict]
           │                      │
       Commit tx             Rollback tx
           │                      │
           │               Jittered Backoff (15-35ms)
           │                      │
           │             ┌────────┴──────────┐
           │             │ Attempt 2 (fresh) │
           │             │ - Lookup finds    │
           │             │   committed user  │
           │             │ - Links identity  │
           │             │ - Updates loginAt │
           │             └────────┬──────────┘
           │                      │
           │                  Commit tx
           │                      │
           └──────────┬───────────┘
                      ▼
         SessionService.createSession
                      │
           [supabaseSessionId check]
           - Active & unrevoked: return existing (idempotent)
           - Revoked: strictly throw 401 SESSION_REVOKED
           - Expired: strictly throw 401 SESSION_EXPIRED
           - Fresh login: create new WYNKIE AuthSession
```

---

## 5. Automated Concurrency & Security Test Coverage

### Backend Auth Flow Tests (`backend/tests/wynkie-auth-otp-flow.test.js`)
- `✔ handles Google OAuth session bootstrap linking to existing email without unique identifier error (P2002)`
- `✔ handles 2 simultaneous bootstrap requests for a previously unseen user without P2002`
- `✔ handles 2 simultaneous bootstrap requests for an existing user without duplicate rows`
- `✔ strictly prevents revoked AuthSession from being revived by repeated bootstrap`
- `✔ creates a fresh valid session for a legitimate new login after previous session revocation`

### Part 2 Security & Concurrency Tests (`backend/tests/part2-auth-sessions.test.js`)
- `✔ links to existing user by email when Google OAuth returns a new Supabase auth UUID without duplicate identifier error (P2002 prevention)`
- `✔ unverified email sign-in CANNOT link or merge into an existing account without server verification`
- `✔ handles concurrent bootstrap calls for the same user idempotently without failing on unique constraint`
- `✔ repeated bootstrap cannot revive a revoked session and strictly throws SESSION_REVOKED`
- `✔ a legitimate new login after session revocation creates a distinct valid session`
- `✔ two simultaneous createSession calls for the same Supabase session return identical session`

---

## 6. Verification Results

| Test Suite | Command | Result |
|---|---|---|
| **Auth Flow & Concurrency** | `npm --prefix backend run test:auth-flow` | **13 / 13 passed (379ms)** |
| **Part 2 Authentication Suite** | `node --test backend/tests/part2-auth-sessions.test.js` | **45 / 45 passed (484ms)** |
| **Backend Platform Suite** | `npm run test:backend` | **689 / 689 passed (2.13s)** |
| **Shop Frontend Suite** | `npm --prefix shop run test` | **18 suites, 113 / 113 passed (4.28s)** |
| **Shop Production Build** | `npm --prefix shop run build` | **Built successfully (2.60s)** |
| **Prisma Schema Validation** | `npm --prefix backend run prisma:validate` | **Valid 🚀** |

---

## 7. Remaining Limitations

1. **Unverified Email Linking**: Accounts with unconfirmed emails will not automatically merge with existing accounts by email; this is by design to prevent account takeover. Users must confirm their email before email-based linking is permitted.
2. **Phone Provider Subject**: If an external provider does not supply an E.164 normalized phone number with server verification (`phone_confirmed_at`), phone linking will safely fall back to creating a new profile rather than merging.

---

## 8. Final Verdict

**READY FOR FINAL PRE-MERGE REVIEW**

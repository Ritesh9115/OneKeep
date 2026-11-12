# WYNKIE — Google OAuth "Duplicate Identifier" Investigation & Root-Cause Fix

## 1. Executive Summary

| Issue | Details |
|---|---|
| **Observed UI Error** | `A record with this identifier already exists` |
| **Trigger Screen** | `shop.wynkie.in/auth/callback` upon returning from Google OAuth consent |
| **Root Cause** | Prisma error `P2002` (Unique constraint failed) on `users.email` (`User_email_key`) and/or `auth_sessions.supabase_session_id` (`auth_sessions_supabase_session_id_key`) during `/api/v1/auth/session/bootstrap` |
| **Target Branch** | `chore/phase6-functional-stabilization` |
| **Status** | Resolved, verified with comprehensive automated tests, 0 regressions |

---

## 2. Complete Authentication & Lifecycle Trace

```
1. User clicks "Continue with Google" on shop.wynkie.in
2. Supabase GoTrue generates PKCE code_verifier, stores in browser memory/session
3. Browser redirects to accounts.google.com -> user grants consent
4. Google redirects to shop.wynkie.in/auth/callback?code=...
5. AuthCallbackPage exchanges authorization code for Supabase session:
   - Supabase returns: { user: { id: "google-auth-uuid", email: "user@example.com" }, session: { access_token, session_id } }
6. Shop client calls:
   POST /api/v1/auth/session/bootstrap
   Headers: Authorization: Bearer <supabaseToken>
   Body: { deviceType: "WEB", refreshToken: "..." }
7. Backend Express app routes to AuthController.bootstrapSession
8. Backend verifies Supabase JWT via asymmetric JWKS / token verifier
9. AuthService.bootstrapSession executes:
   a. UserRepository.bootstrapUserFromAuth({ authId: tokenPayload.userId, email: tokenPayload.email, ... })
   b. SessionService.createSession({ userId: user.id, supabaseSessionId: tokenPayload.sessionId, ... })
10. If step (a) or (b) encounters a duplicate key violation in PostgreSQL:
    - Prisma catches the database error and wraps it as PrismaClientKnownRequestError with code "P2002"
    - The error bubbles up to errorHandler.js lines 65-72:
      message = "A record with this identifier already exists"
    - HTTP 409 Conflict is returned to shop frontend
    - AuthCallbackPage renders: "A record with this identifier already exists"
```

---

## 3. Root Cause Analysis

### Root Cause 1: Prisma P2002 Mapping in `errorHandler.js`
In `backend/src/middleware/error-handler/errorHandler.js` (lines 65–72):
```javascript
case 'P2002': {
  statusCode = 409;
  errorCode = ERROR_CODES.CONFLICT;
  const target = err.meta?.target ? ` on field(s): ${Array.isArray(err.meta.target) ? err.meta.target.join(', ') : err.meta.target}` : '';
  message = `A record with this identifier already exists${target}`;
  details = { target: err.meta?.target };
  break;
}
```
When `err.meta?.target` is stripped or undefined, `message` is verbatim:
`"A record with this identifier already exists"`.

### Root Cause 2: Non-Idempotent Email Linking in `UserRepository.bootstrapUserFromAuth`
In `backend/src/repositories/UserRepository.js`:
The previous implementation performed:
```javascript
let existingUser = await tx.user.findUnique({
  where: { id: authId },
});
if (!existingUser) {
  existingUser = await tx.user.create({
    data: { id: authId, email: normalizedEmail, ... }
  });
}
```
- If a user previously existed in `users` with `email: "founder@wynkie.in"` or `"user@example.com"` under a different primary key `id` (e.g. from password signup, database seed, or vendor invitation), `tx.user.findUnique({ where: { id: authId } })` returned `null`.
- It then attempted `tx.user.create({ data: { id: authId, email: normalizedEmail } })`.
- Because `email` has a unique constraint (`@unique @map("email")`), PostgreSQL rejected the insert with:
  `ERROR: duplicate key value violates unique constraint "users_email_key"`.
- Prisma threw `P2002`, producing the exact error observed on the live callback screen.

### Root Cause 3: Unique Constraint on `auth_sessions.supabase_session_id`
In `backend/src/modules/auth/session.service.js`:
`schema.prisma` declares:
```prisma
supabaseSessionId String @unique @map("supabase_session_id") @db.VarChar(255)
```
When Google OAuth returned, Supabase issued a JWT containing a specific `session_id`. If `createSession` was called multiple times with that `supabaseSessionId` (e.g. multi-tab callback or immediate retry), `authSession.create` threw `P2002`. While `session.service.js` caught `P2002`, it did not re-activate revoked sessions, update expiration timestamps, or update user linkage.

### Root Cause 4: Concurrent Insert Race Conditions
If two bootstrap requests occurred concurrently (e.g. React StrictMode or multiple tabs), both passed `findUnique` and both attempted `tx.user.create` or `tx.authIdentity.create`, causing the second transaction to fail with `P2002`.

---

## 4. Remediation & Implementation

### A. Idempotent User Resolution & Email Account Linking
Updated `backend/src/repositories/UserRepository.js`:
1. **Multi-Stage Lookup**:
   - Priority A: Primary UUID match (`id: authId`).
   - Priority B: `auth_identities` mapping (`providerSubject: authId`).
   - Priority C: Verified email match (`email: normalizedEmail`).
   - Priority D: Verified phone number match (`phoneNumber: normalizedPhone`).
2. **Safe Account Linking**:
   - If an existing user matches by email/phone, link to their canonical `User` record (`existingUser.id`) without attempting duplicate user creation.
   - Idempotently create or update `AuthIdentity` mapping `(provider, providerSubject) -> existingUser.id`.
3. **P2002 Race Handling**:
   - Wrap `tx.user.create` in a catch block for `P2002`. If a concurrent request won the race, re-query the winner via `findFirst` (`OR: [{ id: authId }, { email }, { phoneNumber }]`) and proceed safely.
4. **Idempotent UserProfile & AuthIdentity**:
   - User profiles and auth identities are checked and upserted cleanly without failing on unique constraint races.
5. **Canonical User Resolution**:
   - `findUserWithRolesAndPermissions` and `findUserById` now check `auth_identities.providerSubject` if not found by primary key, ensuring that looking up by Supabase `authId` always resolves to the canonical `User` record.

### B. Session Idempotency & Reactivation
Updated `backend/src/modules/auth/session.service.js`:
- In `createSession`, when catching `P2002` on `supabaseSessionId`, re-query the existing session, un-revoke it if revoked, refresh its activity and expiration timestamps, update the user association if needed, and return the valid session.

### C. Authentication Middleware Alignment
Updated `backend/src/middleware/auth/authenticate.js`:
- Use `bootstrappedUser.id` when resolving `findUserWithRolesAndPermissions`.
- Allow session validation against both `userContext.user.id` and `authId` to prevent false mismatches.

### D. User-Facing Error Message Mapping
Updated `shop/src/features/auth/AuthCallbackPage.jsx`:
- Added user-friendly formatting for any residual account conflict strings:
  `"An account with this email address already exists. Please sign in using your existing account credentials."`

---

## 5. Verification & Test Suite Results

### 1. Backend Auth Flow Suite
```bash
npm --prefix backend run test:auth-flow
```
Output:
- `✔ disables Phone OTP login completely when no SMS provider is configured`
- `✔ seals and unseals HttpOnly refresh session cookies cleanly`
- `✔ persists >= 7-day sessions (30 days), rotates Supabase tokens on refresh, and blocks revoked sessions`
- `✔ handles unverified email sign-in errors and duplicate email signup cleanly`
- `✔ handles Password Reset request and confirmation with security notification`
- `✔ discovers public auth provider readiness without exposing secrets and disables phoneOtp`
- `✔ coalesces simultaneous /auth/refresh calls to prevent multi-tab rotation races and allows cookie-backed logout`
- `✔ verifies Standard Webhooks signatures for both v1,whsec_ and whsec_ secret formats`
- `✔ handles Google OAuth session bootstrap linking to existing email without unique identifier error (P2002)`
**Result: 9 / 9 passed (308ms)**

### 2. Full Authentication & Session Suite
```bash
node --test backend/tests/part2-auth-sessions.test.js
```
Output:
- `✔ links to existing user by email when Google OAuth returns a new Supabase auth UUID without duplicate identifier error (P2002 prevention)`
- `✔ handles concurrent bootstrap calls for the same user idempotently without failing on unique constraint`
**Result: 41 / 41 passed (474ms)**

### 3. Backend Platform Test Suite
```bash
npm run test:backend
```
**Result: 685 / 685 passed (2.09s)**

### 4. Shop Frontend Test Suite
```bash
npm --prefix shop run test
```
**Result: 18 test files passed, 113 / 113 tests passed (4.62s)**

### 5. Frontend Production Build
```bash
npm --prefix shop run build
```
**Result: Built successfully in 2.67s**

### 6. Prisma Schema Validation
```bash
npm --prefix backend run prisma:validate
```
**Result: Valid 🚀**

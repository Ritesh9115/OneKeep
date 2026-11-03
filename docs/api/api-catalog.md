# ONE KEEP — Central API Catalogue (Master Specification)

**Single Authoritative Human-Readable API Catalogue for the ONE KEEP Modular Monolith**  
*Maintained continuously across all 13 Backend Engineering Roadmap Parts.*

---

## 1. Architectural Standards & Response Envelopes

All client applications (React Web Storefront, React Native Mobile App, Vendor Portal, Admin Dashboard) interface with the backend via the unified `/api/v1` namespace.

### Standard Success Envelope
All successful HTTP responses return HTTP `200 OK` or `201 CREATED` with the following structure:
```json
{
  "success": true,
  "data": { ... },
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 142
  }
}
```

### Standard Error Envelope
All error responses return standard HTTP error status codes (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`, `503`) with a standardized error structure:
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE_STRING",
    "message": "Human readable error description",
    "details": { ... }
  }
}
```

### Standard Headers & Security Controls
- **`X-Request-ID`**: Unique UUID assigned or propagated on every incoming request and mirrored in response headers for end-to-end tracing.
- **`X-Monitoring-Secret`**: Privileged header used by authorized infrastructure monitoring tools (Datadog, Prometheus, CloudWatch) to retrieve detailed runtime diagnostic metrics on health probes.
- **`X-Content-Type-Options: nosniff`**: Enforces strict MIME typing.
- **`X-Frame-Options: DENY`**: Protects against clickjacking.
- **`Referrer-Policy: strict-origin-when-cross-origin`**: Protects user privacy across cross-origin transitions.
- **`Access-Control-Allow-Origin`**: Managed dynamically via backend CORS configuration. Strict domain allowlist in production; permits non-browser native mobile clients without an `Origin` header.

---

## 2. API Module Directory & Status Overview

| Module ID | Domain Module | Roadmap Part | Total APIs | Implemented | Status |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **MOD-01** | **Health & Readiness** | **Part 1** | **3** | **3** | `IMPLEMENTED (TESTED)` |
| **MOD-02** | **Auth & Session Management** | **Part 2** | **6** | **6** | `IMPLEMENTED (TESTED)` |
| **MOD-03** | **Users, RBAC, Vendors, Branches & Compliance** | **Part 3** | **31** | **31** | `IMPLEMENTED (TESTED)` |
| **MOD-04** | Categories, Catalogue & PostGIS Discovery | Part 4 | 18 | 0 | `PLANNED` |
| **MOD-05** | Inventory, Transfers & POS | Part 5 | 12 | 0 | `PLANNED` |
| **MOD-06** | Carts, Checkout & Orders | Part 6 | 15 | 0 | `PLANNED` |
| **MOD-07** | Payments, Invoices, Ledger & Refunds | Part 7 | 14 | 0 | `PLANNED` |
| **MOD-08** | Delivery, Shipments & 3PL | Part 8 | 12 | 0 | `PLANNED` |
| **MOD-09** | Restaurant Menus & KOT | Part 9 | 10 | 0 | `PLANNED` |
| **MOD-10** | **Service Appointments & Rentals** | **Part 10** | **14** | **14** | `IMPLEMENTED (TESTED)` |
| **MOD-11** | **Subscriptions, Leads & Monetization** | **Part 11** | **12** | **12** | `IMPLEMENTED (TESTED)` |
| **MOD-12** | **Social Feed, Reviews & Messaging** | **Part 12** | **16** | **16** | `IMPLEMENTED (TESTED)` |
| **MOD-13** | **Notifications, Outbox & System Ops** | **Part 13** | **12** | **12** | `IMPLEMENTED (TESTED)` |

---

## 3. Module 01: Health & System Readiness APIs

### API-HLTH-01: Health Overview

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-HLTH-01` |
| **Module** | `MOD-01` (Health & Readiness) |
| **API Name** | Basic Health Overview |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/health` (also aliased at `/health`) |
| **Purpose** | Returns basic service operational health and ISO timestamp. When called by authorized infrastructure monitoring with `X-Monitoring-Secret`, returns detailed process metrics. |
| **Authentication**| `Public` (No credentials required for basic response; `X-Monitoring-Secret` header for privileged diagnostics) |
| **Permission** | None |
| **Resource Scope**| Global platform instance |
| **Path Parameters**| None |
| **Query Parameters**| None |
| **Request Body** | None |
| **Success Response (Public)**| `200 OK`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "status": "UP",<br>    "timestamp": "2026-11-01T03:00:00.000Z"<br>  }<br>}<br>``` |
| **Success Response (Authorized Monitoring)**| `200 OK`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "status": "UP",<br>    "timestamp": "2026-11-01T03:00:00.000Z",<br>    "uptimeSeconds": 142,<br>    "pid": 32339,<br>    "environment": "development",<br>    "version": "1.0.0",<br>    "memory": {<br>      "rssMb": 68,<br>      "heapUsedMb": 14,<br>      "heapTotalMb": 20<br>    }<br>  }<br>}<br>``` |
| **Error Responses**| None under normal execution |
| **Side Effects** | None (read-only) |
| **Transaction Behaviour** | None |
| **Idempotency** | Naturally idempotent |
| **Rate Limits** | 60 requests/minute per IP |
| **Validation** | None |
| **Source Files** | `src/modules/health/health.routes.js`<br>`src/modules/health/health.controller.js`<br>`src/modules/health/health.service.js` |
| **Tests** | `tests/backend-foundation.test.js` (`public GET /health returns minimal UP status without process diagnostics`, `internal monitoring GET /health with X-Monitoring-Secret returns detailed metrics`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-HLTH-02: Process Liveness Check

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-HLTH-02` |
| **Module** | `MOD-01` (Health & Readiness) |
| **API Name** | Process Liveness Probe |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/health/liveness` |
| **Purpose** | Kubernetes / ECS container liveness probe to verify Node.js event loop responsiveness without leaking internal process details to public callers. |
| **Authentication**| `Public` (Sanitized minimal response; detailed metrics via `X-Monitoring-Secret`) |
| **Permission** | None |
| **Resource Scope**| Container process |
| **Path Parameters**| None |
| **Query Parameters**| None |
| **Request Body** | None |
| **Success Response (Public)**| `200 OK`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "status": "UP",<br>    "timestamp": "2026-11-01T03:00:00.000Z"<br>  }<br>}<br>``` |
| **Error Responses**| Process hung (upstream gateway timeout 504) |
| **Side Effects** | None |
| **Transaction Behaviour** | None |
| **Idempotency** | Naturally idempotent |
| **Rate Limits** | 120 requests/minute (monitoring probes) |
| **Validation** | None |
| **Source Files** | `src/modules/health/health.routes.js`<br>`src/modules/health/health.controller.js`<br>`src/modules/health/health.service.js` |
| **Tests** | `tests/backend-foundation.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-HLTH-03: Dependency & Database Readiness Check

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-HLTH-03` |
| **Module** | `MOD-01` (Health & Readiness) |
| **API Name** | Downstream Readiness Probe |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/health/readiness` |
| **Purpose** | Verifies that the backend can successfully query the PostgreSQL database (`SELECT 1 as ping`). Returns generic 200/503 to public callers; exposes latency and check details only to authorized monitoring agents. |
| **Authentication**| `Public` |
| **Permission** | None |
| **Resource Scope**| Downstream PostgreSQL connectivity |
| **Path Parameters**| None |
| **Query Parameters**| None |
| **Request Body** | None |
| **Success Response (Public)**| `200 OK`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "status": "READY",<br>    "timestamp": "2026-11-01T03:00:00.000Z"<br>  }<br>}<br>``` |
| **Success Response (Authorized Monitoring)**| `200 OK`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "status": "READY",<br>    "timestamp": "2026-11-01T03:00:00.000Z",<br>    "environment": "development",<br>    "uptimeSeconds": 142,<br>    "version": "1.0.0",<br>    "checks": {<br>      "database": {<br>        "status": "CONNECTED",<br>        "latencyMs": 4<br>      }<br>    }<br>  }<br>}<br>``` |
| **Error Response (Public)**| `503 Service Unavailable`<br>```json<br>{<br>  "success": false,<br>  "error": {<br>    "code": "SERVICE_UNAVAILABLE",<br>    "message": "Service is currently not ready to handle traffic"<br>  }<br>}<br>``` |
| **Error Response (Authorized Monitoring)**| `503 Service Unavailable`<br>```json<br>{<br>  "success": false,<br>  "error": {<br>    "code": "DATABASE_UNAVAILABLE",<br>    "message": "Database readiness check failed",<br>    "details": {<br>      "status": "UNHEALTHY",<br>      "checks": {<br>        "database": {<br>          "status": "DISCONNECTED",<br>          "latencyMs": 15,<br>          "error": "Connection failed [REDACTED_HOST]"<br>        }<br>      }<br>    }<br>  }<br>}<br>``` |
| **Side Effects** | Executes lightweight `SELECT 1` ping against PostgreSQL |
| **Transaction Behaviour** | Auto-commit single roundtrip query |
| **Idempotency** | Naturally idempotent |
| **Rate Limits** | 60 requests/minute |
| **Validation** | None |
| **Source Files** | `src/modules/health/health.routes.js`<br>`src/modules/health/health.controller.js`<br>`src/modules/health/health.service.js`<br>`src/infrastructure/prisma/client.js` |
| **Tests** | `tests/backend-foundation.test.js` (`public GET /api/v1/health/readiness returns minimal 200 READY when database is healthy`, `public GET /api/v1/health/readiness returns generic 503 without leaking raw DB errors`, `internal monitoring GET /api/v1/health/readiness returns detailed breakdown on 503`) |
| **Status** | `IMPLEMENTED (TESTED)` |


---

## 4. Module 02: Authentication & Session Management APIs

### API-AUTH-01: Get Current User Context & Profile

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-AUTH-01` |
| **Module** | `MOD-02` (Auth & Session Management) |
| **API Name** | Get Current User Context |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/auth/me` |
| **Purpose** | Retrieves the authenticated user's canonical identity, profile, platform roles, permissions, vendor memberships, and active session summary. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`) |
| **Permission** | None (Any active authenticated user) |
| **Resource Scope**| Current user account |
| **Path Parameters**| None |
| **Query Parameters**| None |
| **Request Body** | None |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "user": {<br>      "id": "018f4a12-881c-7000-8000-111122223333",<br>      "email": "user@onekeep.local",<br>      "phoneNumber": "+919988776655",<br>      "displayName": "Test User",<br>      "isActive": true,<br>      "profile": { ... }<br>    },<br>    "platformRoles": ["CUSTOMER"],<br>    "permissions": ["orders:read", "addresses:manage"],<br>    "vendorMemberships": [],<br>    "activeSession": {<br>      "sessionId": "018f4a12-...",<br>      "deviceType": "MOBILE",<br>      "deviceLabel": "Pixel 8"<br>    }<br>  },<br>  "meta": {<br>    "message": "User profile retrieved successfully"<br>  }<br>}<br>``` |
| **Error Responses**| `401 Unauthorized` (`AUTH_REQUIRED`, `TOKEN_EXPIRED`, `TOKEN_INVALID`, `SESSION_REVOKED`)<br>`403 Forbidden` (`USER_SUSPENDED`, `USER_INACTIVE`) |
| **Side Effects** | Updates user `lastLoginAt` if greater than threshold |
| **Transaction Behaviour** | Read-only with optional lastLoginAt update |
| **Idempotency** | Naturally idempotent |
| **Rate Limits** | 60 requests/minute per authenticated user |
| **Validation** | Verified JWT signature and active user validation |
| **Source Files** | `src/modules/auth/auth.routes.js`<br>`src/modules/auth/auth.controller.js`<br>`src/modules/auth/auth.service.js`<br>`src/middleware/auth/authenticate.js` |
| **Tests** | `tests/part2-auth-sessions.test.js` (`GET /api/v1/auth/me rejects request without Bearer token`, `GET /api/v1/auth/me returns 401 on expired or invalid token`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-AUTH-02: Bootstrap Application Session

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-AUTH-02` |
| **Module** | `MOD-02` (Auth & Session Management) |
| **API Name** | Bootstrap Application Session |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/auth/session/bootstrap` |
| **Purpose** | Exchanges a verified Supabase JWT for an application device session, recording device metadata (`deviceType`, `deviceLabel`, `userAgent`, `ipAddress`) and storing a SHA-256 session token hash in `auth_sessions`. |
| **Authentication**| `Bearer Token` (`optionalAuth`, verified JWT required in handler or header) |
| **Permission** | None |
| **Resource Scope**| User session registry |
| **Path Parameters**| None |
| **Query Parameters**| None |
| **Request Body** | ```json<br>{<br>  "deviceType": "MOBILE",<br>  "deviceLabel": "Pixel 8 Pro"<br>}<br>``` |
| **Success Response**| `201 Created`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "user": {<br>      "id": "018f4a12-881c-7000-8000-111122223333",<br>      "email": "user@onekeep.local"<br>    },<br>    "session": {<br>      "sessionId": "018f4a13-...",<br>      "sessionToken": "raw_device_session_token_returned_once",<br>      "deviceType": "MOBILE",<br>      "deviceLabel": "Pixel 8 Pro",<br>      "expiresAt": "2026-12-01T12:00:00.000Z"<br>    }<br>  },<br>  "meta": {<br>    "message": "Application session created successfully"<br>  }<br>}<br>``` |
| **Error Responses**| `401 Unauthorized` (`AUTH_REQUIRED`, `TOKEN_INVALID`, `TOKEN_EXPIRED`)<br>`429 Too Many Requests` (`TOO_MANY_REQUESTS`) |
| **Side Effects** | Provisions user idempotently in `public.users` if new; creates record in `auth_sessions`; stores SHA-256 token hash |
| **Transaction Behaviour** | Atomic database transaction for user bootstrap and session insert |
| **Idempotency** | Creates distinct device session per invocation |
| **Rate Limits** | 10 requests/minute per IP (`authRateLimiter`) |
| **Validation** | JSON body validation for deviceType enum (`MOBILE`, `DESKTOP`, `TABLET`, `POS_TERMINAL`, `UNKNOWN`) |
| **Source Files** | `src/modules/auth/auth.routes.js`<br>`src/modules/auth/auth.controller.js`<br>`src/modules/auth/session.service.js` |
| **Tests** | `tests/part2-auth-sessions.test.js` (`POST /api/v1/auth/session/bootstrap creates session for valid Supabase token`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-AUTH-03: List Active Device Sessions

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-AUTH-03` |
| **Module** | `MOD-02` (Auth & Session Management) |
| **API Name** | List Active Device Sessions |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/auth/sessions` |
| **Purpose** | Lists all active, non-expired, and non-revoked device sessions for the authenticated user for security auditing. Omits secret token hashes. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`) |
| **Permission** | None |
| **Resource Scope**| Authenticated user's sessions |
| **Path Parameters**| None |
| **Query Parameters**| None |
| **Request Body** | None |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "sessions": [<br>      {<br>        "id": "018f4a13-...",<br>        "deviceType": "MOBILE",<br>        "deviceLabel": "Pixel 8 Pro",<br>        "lastActivityAt": "2026-11-01T10:00:00.000Z",<br>        "expiresAt": "2026-12-01T10:00:00.000Z",<br>        "isCurrent": true<br>      }<br>    ]<br>  },<br>  "meta": {<br>    "message": "Active sessions retrieved successfully"<br>  }<br>}<br>``` |
| **Error Responses**| `401 Unauthorized` (`AUTH_REQUIRED`, `SESSION_REVOKED`) |
| **Side Effects** | None (read-only) |
| **Transaction Behaviour** | Read-only query against `auth_sessions` |
| **Idempotency** | Naturally idempotent |
| **Rate Limits** | 30 requests/minute |
| **Validation** | User ownership enforced via `req.auth.userId` |
| **Source Files** | `src/modules/auth/auth.routes.js`<br>`src/modules/auth/auth.controller.js`<br>`src/modules/auth/session.service.js` |
| **Tests** | `tests/part2-auth-sessions.test.js` (`lists only active sessions for the specific user and omits secret hashes`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-AUTH-04: Revoke Device Session

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-AUTH-04` |
| **Module** | `MOD-02` (Auth & Session Management) |
| **API Name** | Revoke Specific Device Session |
| **HTTP Method** | `DELETE` |
| **Endpoint URL** | `/api/v1/auth/sessions/:sessionId` |
| **Purpose** | Allows a user to remotely revoke access from a specific device (e.g. lost phone). Immediately marks session `is_revoked = true` with reason `USER_REVOKED`. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `sensitiveActionRateLimiter`) |
| **Permission** | None (User ownership enforced) |
| **Resource Scope**| Specific session owned by current user |
| **Path Parameters**| `sessionId` (UUID) — The identifier of the device session to revoke |
| **Query Parameters**| None |
| **Request Body** | None |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "revoked": true,<br>    "sessionId": "018f4a13-..."<br>  },<br>  "meta": {<br>    "message": "Session revoked successfully"<br>  }<br>}<br>``` |
| **Error Responses**| `401 Unauthorized`<br>`403 Forbidden` (`FORBIDDEN` — attempting to revoke session owned by another user)<br>`404 Not Found` (`NOT_FOUND` — session not found) |
| **Side Effects** | Updates `auth_sessions` row (`is_revoked = true`, `revocation_reason = 'USER_REVOKED'`) |
| **Transaction Behaviour** | Single-row update with ownership verification |
| **Idempotency** | Idempotent |
| **Rate Limits** | 5 requests/minute (`sensitiveActionRateLimiter`) |
| **Validation** | Validates `sessionId` format and verifies `session.userId === req.auth.userId` |
| **Source Files** | `src/modules/auth/auth.routes.js`<br>`src/modules/auth/auth.controller.js`<br>`src/modules/auth/session.service.js` |
| **Tests** | `tests/part2-auth-sessions.test.js` (`revoking a session immediately invalidates it`, `user cannot revoke another user session (ownership enforced)`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-AUTH-05: Logout Current Session

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-AUTH-05` |
| **Module** | `MOD-02` (Auth & Session Management) |
| **API Name** | Logout Current Session |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/auth/logout` |
| **Purpose** | Immediately logs out the current device session, marking it revoked in `auth_sessions`. Subsequent requests using this session identifier receive `401 Unauthorized` (`SESSION_REVOKED`). |
| **Authentication**| `Bearer Token` (`authenticate`) |
| **Permission** | None |
| **Resource Scope**| Current active session |
| **Path Parameters**| None |
| **Query Parameters**| None |
| **Request Body** | None |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "loggedOut": true<br>  },<br>  "meta": {<br>    "message": "Logged out successfully"<br>  }<br>}<br>``` |
| **Error Responses**| `401 Unauthorized` (`AUTH_REQUIRED`, `TOKEN_EXPIRED`) |
| **Side Effects** | Sets `is_revoked = true` on `auth_sessions` record |
| **Transaction Behaviour** | Single-row update |
| **Idempotency** | Idempotent |
| **Rate Limits** | 30 requests/minute |
| **Validation** | Session ID resolved from `req.auth.sessionId` |
| **Source Files** | `src/modules/auth/auth.routes.js`<br>`src/modules/auth/auth.controller.js`<br>`src/modules/auth/session.service.js` |
| **Tests** | `tests/part2-auth-sessions.test.js` (`POST /api/v1/auth/logout requires authenticated session and revokes it`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-AUTH-06: Logout All Device Sessions

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-AUTH-06` |
| **Module** | `MOD-02` (Auth & Session Management) |
| **API Name** | Logout All Devices |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/auth/logout-all` |
| **Purpose** | Immediately revokes all active device sessions for the authenticated user across all mobile and desktop devices. |
| **Authentication**| `Bearer Token` (`authenticate`, `sensitiveActionRateLimiter`) |
| **Permission** | None |
| **Resource Scope**| All sessions owned by user |
| **Path Parameters**| None |
| **Query Parameters**| None |
| **Request Body** | None |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "success": true,<br>  "data": {<br>    "revokedCount": 3<br>  },<br>  "meta": {<br>    "message": "All sessions revoked successfully"<br>  }<br>}<br>``` |
| **Error Responses**| `401 Unauthorized`<br>`429 Too Many Requests` |
| **Side Effects** | Sets `is_revoked = true` on all active `auth_sessions` for `user_id` |
| **Transaction Behaviour** | Multi-row batch update inside single transaction |
| **Idempotency** | Idempotent |
| **Rate Limits** | 5 requests/minute (`sensitiveActionRateLimiter`) |
| **Validation** | Scoped strictly to `req.auth.userId` |
| **Source Files** | `src/modules/auth/auth.routes.js`<br>`src/modules/auth/auth.controller.js`<br>`src/modules/auth/session.service.js` |
| **Tests** | `tests/part2-auth-sessions.test.js` (`revokeAllOtherSessions revokes all other devices while preserving current`) |
| **Status** | `IMPLEMENTED (TESTED)` |


---

## 5. Module 03: Users, RBAC, Vendors, Branches & Compliance APIs

### API-USER-01: Get Current User Private Profile

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-USER-01` |
| **Module** | `MOD-03` (Users, RBAC, Vendors, Branches & Compliance) |
| **API Name** | Get Private Profile |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/users/me` |
| **Purpose** | Retrieves the complete private profile of the currently authenticated user including personal details, addresses, active vendor memberships, and platform roles. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`) |
| **Permission** | None (Own user scope) |
| **Resource Scope**| Authenticated user |
| **Path Parameters**| None |
| **Query Parameters**| None |
| **Request Body** | None |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "id": "018f4a12-...",<br>    "email": "user@example.com",<br>    "phoneNumber": "+919876543210",<br>    "displayName": "Alice Johnson",<br>    "userAddresses": [],<br>    "platformRoles": [],<br>    "vendorMemberships": []<br>  }<br>}<br>``` |
| **Error Responses**| `401 Unauthorized`<br>`403 Forbidden` (`FORBIDDEN`) |
| **Side Effects** | None |
| **Transaction Behaviour** | Read-only query |
| **Idempotency** | Naturally idempotent |
| **Rate Limits** | 60 requests/minute |
| **Validation** | Token and active account status validation |
| **Source Files** | `src/modules/users/user.routes.js`<br>`src/modules/users/user.controller.js`<br>`src/modules/users/user.service.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`GET /api/v1/users/me returns authenticated private profile`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-USER-02: Update Current User Profile

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-USER-02` |
| **Module** | `MOD-03` |
| **API Name** | Update Profile |
| **HTTP Method** | `PATCH` |
| **Endpoint URL** | `/api/v1/users/me` |
| **Purpose** | Updates editable user profile fields (`displayName`, `avatarMediaId`, `preferredLanguage`, `marketingOptIn`, `metadata`). Disallows direct updates to sensitive identity fields (`email`, `phoneNumber`). |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `sensitiveActionRateLimiter`) |
| **Permission** | None (Own user scope) |
| **Resource Scope**| Authenticated user |
| **Request Body** | ```json<br>{<br>  "displayName": "Alice Smith",<br>  "preferredLanguage": "en"<br>}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": { ... }<br>}<br>``` |
| **Error Responses**| `400 Bad Request`<br>`401 Unauthorized`<br>`429 Too Many Requests` |
| **Side Effects** | Updates `users` and upserts `user_profiles` |
| **Transaction Behaviour** | Atomic database transaction |
| **Idempotency** | Idempotent |
| **Rate Limits** | 10 requests/minute |
| **Source Files** | `src/modules/users/user.routes.js`<br>`src/modules/users/user.controller.js`<br>`src/modules/users/user.service.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`PATCH /api/v1/users/me updates profile fields`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-USER-03: Request Sensitive Identity Change

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-USER-03` |
| **Module** | `MOD-03` |
| **API Name** | Request Sensitive Identity Change |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/users/me/sensitive-change/request` |
| **Purpose** | Initiates an email or phone change workflow. Generates a salted cryptographic HMAC-SHA256 OTP challenge. Plaintext OTP is NEVER stored in database. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `sensitiveActionRateLimiter`) |
| **Permission** | None |
| **Resource Scope**| Authenticated user |
| **Request Body** | ```json<br>{<br>  "type": "PHONE",<br>  "newValue": "+919876543211"<br>}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "challengeId": "uuid",<br>    "type": "PHONE",<br>    "destinationMasked": "+91******3211"<br>  }<br>}<br>``` |
| **Error Responses**| `400 Bad Request`<br>`409 Conflict` (if new value already registered)<br>`429 Too Many Requests` |
| **Side Effects** | Inserts challenge into `otp_challenges` |
| **Transaction Behaviour** | Atomic transaction with collision check |
| **Idempotency** | Non-idempotent (creates new challenge) |
| **Rate Limits** | 5 requests/minute |
| **Source Files** | `src/modules/users/user.routes.js`<br>`src/repositories/UserRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`sensitive identity change creates cryptographic OTP challenge`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-USER-04: Verify Sensitive Identity Change

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-USER-04` |
| **Module** | `MOD-03` |
| **API Name** | Verify Sensitive Identity Change |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/users/me/sensitive-change/verify` |
| **Purpose** | Verifies OTP code against active unexpired challenge and commits update to user identity record. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `sensitiveActionRateLimiter`) |
| **Request Body** | ```json<br>{<br>  "type": "PHONE",<br>  "newValue": "+919876543211",<br>  "otp": "123456"<br>}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": { ... }<br>}<br>``` |
| **Error Responses**| `400 Bad Request` (`VALIDATION_ERROR`, invalid OTP)<br>`401 Unauthorized`<br>`429 Too Many Requests` |
| **Side Effects** | Updates `users.phone_number` and marks challenge consumed |
| **Transaction Behaviour** | Atomic verification and commit transaction |
| **Source Files** | `src/modules/users/user.routes.js`<br>`src/repositories/UserRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`POST /api/v1/users/me/sensitive-change/request and verify commits sensitive update`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-USER-05: Self-Deactivate User Account

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-USER-05` |
| **Module** | `MOD-03` |
| **API Name** | Deactivate Own Account |
| **HTTP Method** | `DELETE` |
| **Endpoint URL** | `/api/v1/users/me` |
| **Purpose** | Soft-deactivates account (`is_active = false`), revokes all active device sessions, and records audit trail while preserving legally required order/tax ledgers. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `sensitiveActionRateLimiter`) |
| **Request Body** | ```json<br>{<br>  "reason": "User closing account"<br>}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": { "success": true }<br>}<br>``` |
| **Error Responses**| `401 Unauthorized`<br>`403 Forbidden` |
| **Side Effects** | Sets `is_active = false`, revokes sessions in `auth_sessions`, logs in `security_audit_logs` |
| **Transaction Behaviour** | Atomic multi-table transaction |
| **Source Files** | `src/modules/users/user.routes.js`<br>`src/repositories/UserRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`DELETE /api/v1/users/me deactivates user account`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-USER-06: Public User Profile

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-USER-06` |
| **Module** | `MOD-03` |
| **API Name** | Get Public Profile |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/users/:userId/public` |
| **Purpose** | Publicly accessible endpoint returning non-sensitive profile information (`id`, `displayName`, `avatarMediaId`, `memberSince`). Strictly masks email, phone, addresses, and platform roles. |
| **Authentication**| None (Public) |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "id": "uuid",<br>    "displayName": "Alice",<br>    "memberSince": "2026-01-01T..."<br>  }<br>}<br>``` |
| **Error Responses**| `404 Not Found` (user not found, inactive, or suspended) |
| **Source Files** | `src/modules/users/user.routes.js`<br>`src/repositories/UserRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`GET /api/v1/users/:userId/public returns sanitized profile without authorization`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-USER-07: Suspend User Account (Core Admin)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-USER-07` |
| **Module** | `MOD-03` |
| **API Name** | Suspend User Account |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/users/:userId/suspend` |
| **Purpose** | Administratively bans/suspends a user with mandatory suspension reason. Immediately terminates all active sessions. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireRole('CORE_ADMIN')`, `requireMfa`) |
| **Request Body** | ```json<br>{<br>  "reason": "Policy violation"<br>}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": { "isSuspended": true, ... }<br>}<br>``` |
| **Error Responses**| `400 Bad Request`<br>`403 Forbidden` (`MFA_REQUIRED` if AAL1, `FORBIDDEN` if non-admin) |
| **Side Effects** | Sets `is_suspended = true`, revokes all sessions in `auth_sessions`, logs in `security_audit_logs` |
| **Source Files** | `src/modules/users/user.routes.js`<br>`src/repositories/UserRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`POST /api/v1/users/:userId/suspend and reactivate (Core Admin + MFA)`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-USER-08: Reactivate User Account (Core Admin)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-USER-08` |
| **Module** | `MOD-03` |
| **API Name** | Reactivate User Account |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/users/:userId/reactivate` |
| **Purpose** | Administratively restores a suspended or deactivated user account to active status. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireRole('CORE_ADMIN')`, `requireMfa`) |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": { "isSuspended": false, ... }<br>}<br>``` |
| **Error Responses**| `403 Forbidden` (`MFA_REQUIRED`, `FORBIDDEN`) |
| **Side Effects** | Sets `is_suspended = false`, clears suspension reason, logs in `security_audit_logs` |
| **Source Files** | `src/modules/users/user.routes.js`<br>`src/repositories/UserRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-RBAC-01: List Platform Roles

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-RBAC-01` |
| **Module** | `MOD-03` |
| **API Name** | List Platform Roles |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/rbac/roles` |
| **Purpose** | Lists system administrative roles (`CORE_ADMIN`, `DISTRICT_ADMIN`, `CUSTOMER_CARE`, `FINANCE_ADMIN`) and their permissions. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireRole('CORE_ADMIN', 'DISTRICT_ADMIN')`) |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": [ ... ]<br>}<br>``` |
| **Error Responses**| `403 Forbidden` |
| **Source Files** | `src/modules/rbac/rbac.routes.js`<br>`src/modules/rbac/rbac.service.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`lists platform roles and system permissions`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-RBAC-02: List Platform Permissions

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-RBAC-02` |
| **Module** | `MOD-03` |
| **API Name** | List Platform Permissions |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/rbac/permissions` |
| **Purpose** | Returns master allowlist of fine-grained permissions. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireRole('CORE_ADMIN')`) |
| **Success Response**| `200 OK` |
| **Error Responses**| `403 Forbidden` |
| **Source Files** | `src/modules/rbac/rbac.routes.js`<br>`src/modules/rbac/rbac.service.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`GET /api/v1/rbac/permissions lists platform permissions for Core Admin`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-RBAC-03: Assign Platform Role

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-RBAC-03` |
| **Module** | `MOD-03` |
| **API Name** | Assign Platform Role |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/rbac/assign-role` |
| **Purpose** | Assigns a platform role to a user. For `DISTRICT_ADMIN`, strictly enforces valid `districtJurisdictionCode` foreign key. Core Admin + MFA required. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireRole('CORE_ADMIN')`, `requireMfa`) |
| **Request Body** | ```json<br>{<br>  "userId": "uuid",<br>  "roleCode": "DISTRICT_ADMIN",<br>  "districtJurisdictionCode": "IN-KL-KLM"<br>}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": { ... }<br>}<br>``` |
| **Error Responses**| `400 Bad Request`<br>`403 Forbidden` (`MFA_REQUIRED`, `FORBIDDEN`)<br>`404 Not Found` |
| **Side Effects** | Creates `user_platform_roles` record, logs in `security_audit_logs` |
| **Source Files** | `src/modules/rbac/rbac.routes.js`<br>`src/repositories/UserRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`POST /api/v1/rbac/assign-role enforces Core Admin role and MFA AAL2 assurance`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-RBAC-04: Revoke Platform Role

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-RBAC-04` |
| **Module** | `MOD-03` |
| **API Name** | Revoke Platform Role |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/rbac/revoke-role` |
| **Purpose** | Immediately revokes a platform role from a user. Takes effect on subsequent requests without token reissuance. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireRole('CORE_ADMIN')`, `requireMfa`) |
| **Request Body** | ```json<br>{<br>  "userId": "uuid",<br>  "roleCode": "FINANCE_ADMIN"<br>}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": { "success": true }<br>}<br>``` |
| **Error Responses**| `403 Forbidden` (`MFA_REQUIRED`, `FORBIDDEN`) |
| **Side Effects** | Deletes `user_platform_roles` record, logs in `security_audit_logs` |
| **Source Files** | `src/modules/rbac/rbac.routes.js`<br>`src/repositories/UserRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`revokes platform role from user taking immediate effect`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-VND-01: Progressive Onboarding Step 1 (Register Draft Vendor)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-VND-01` |
| **Module** | `MOD-03` |
| **API Name** | Register Vendor Draft |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/vendors/onboard` |
| **Purpose** | Step 1 of Progressive Onboarding: Creates vendor in `DRAFT` status and automatically creates `VENDOR_OWNER` membership for authenticated user. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `sensitiveActionRateLimiter`) |
| **Request Body** | ```json<br>{<br>  "legalName": "Apex Electronics Pvt Ltd",<br>  "tradeName": "Apex Electronics",<br>  "slug": "apex-electronics",<br>  "businessType": "RETAIL",<br>  "primaryContactName": "Entrepreneur",<br>  "primaryContactEmail": "apex@example.com",<br>  "primaryContactPhone": "+919988771122"<br>}<br>``` |
| **Success Response**| `201 Created`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "id": "uuid",<br>    "slug": "apex-electronics",<br>    "status": "DRAFT",<br>    "verificationStatus": "PENDING",<br>    "isVerified": false<br>  }<br>}<br>``` |
| **Error Responses**| `400 Bad Request`<br>`409 Conflict` (slug collision)<br>`429 Too Many Requests` |
| **Side Effects** | Inserts `vendors`, creates `vendor_memberships` (`VENDOR_OWNER`), logs in `security_audit_logs` |
| **Transaction Behaviour** | Atomic multi-table database transaction |
| **Source Files** | `src/modules/vendors/vendor.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`POST /api/v1/vendors/onboard registers draft vendor with current user as owner`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-VND-02: Get Vendor Profile

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-VND-02` |
| **Module** | `MOD-03` |
| **API Name** | Get Vendor Profile |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/vendors/:vendorId` |
| **Purpose** | Retrieves vendor details, branches, memberships, and compliance state. Scoped to vendor members or Core Admin. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireVendorScope('vendorId')`) |
| **Success Response**| `200 OK` |
| **Error Responses**| `403 Forbidden` (cross-tenant access denied)<br>`404 Not Found` |
| **Source Files** | `src/modules/vendors/vendor.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-VND-03: Update Vendor Profile

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-VND-03` |
| **Module** | `MOD-03` |
| **API Name** | Update Vendor Profile |
| **HTTP Method** | `PATCH` |
| **Endpoint URL** | `/api/v1/vendors/:vendorId` |
| **Purpose** | Updates permitted vendor trade name, contact, logo, banner, and tax identifier. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireVendorScope('vendorId')`) |
| **Request Body** | ```json<br>{<br>  "tradeName": "Apex Mega Store"<br>}<br>``` |
| **Success Response**| `200 OK` |
| **Error Responses**| `403 Forbidden` |
| **Side Effects** | Updates `vendors` row, logs in `security_audit_logs` |
| **Source Files** | `src/modules/vendors/vendor.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-VND-04: Update Vendor Lifecycle Status

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-VND-04` |
| **Module** | `MOD-03` |
| **API Name** | Update Vendor Status |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/vendors/:vendorId/status` |
| **Purpose** | Transitions vendor status across state machine. Enforces Transaction Gating: cannot transition to `ACTIVE` without `is_verified = true` or `verificationStatus = 'VERIFIED'`. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireVendorScope('vendorId')`) |
| **Request Body** | ```json<br>{<br>  "status": "ACTIVE"<br>}<br>``` |
| **Success Response**| `200 OK` |
| **Error Responses**| `400 Bad Request`<br>`403 Forbidden` (`FORBIDDEN` — unverified vendor activation blocked) |
| **Side Effects** | Updates `vendors.status`, logs in `security_audit_logs` |
| **Source Files** | `src/modules/vendors/vendor.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`Step 4: Transaction Gating forbids unverified vendor transitioning to ACTIVE`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-VND-05: Bilateral Ownership Transfer Protocol

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-VND-05` |
| **Module** | `MOD-03` |
| **API Name** | Transfer Vendor Ownership (Bilateral Protocol) |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/vendors/:vendorId/transfer-ownership` |
| **Purpose** | Completes two-party bilateral ownership transfer with secret transfer token. Demotes current owner to `VENDOR_MANAGER`, promotes target to `VENDOR_OWNER`. Mandates TOTP MFA. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireVendorScope('vendorId')`, `requireMfa`) |
| **Request Body** | ```json<br>{<br>  "newOwnerUserId": "uuid",<br>  "transferToken": "64_hex_token"<br>}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "vendorId": "uuid",<br>    "transferred": true,<br>    "newOwnerUserId": "uuid"<br>  }<br>}<br>``` |
| **Error Responses**| `400 Bad Request` (`VALIDATION_ERROR` — missing or invalid transfer token)<br>`403 Forbidden` (`MFA_REQUIRED`, non-owner)<br>`404 Not Found` |
| **Side Effects** | Updates `vendor_memberships`, clears `pending_ownership_transfer`, logs in `security_audit_logs` |
| **Transaction Behaviour** | Atomic database transaction |
| **Source Files** | `src/modules/vendors/vendor.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`Vendor ownership transfer demotes current owner and promotes new owner`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-VND-05A: Initiate Bilateral Ownership Transfer (Step 1)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-VND-05A` |
| **Module** | `MOD-03` |
| **API Name** | Initiate Ownership Transfer |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/vendors/:vendorId/transfer-ownership/request` |
| **Purpose** | Step 1 of bilateral transfer: Current owner initiates transfer to a target user. Generates 32-byte cryptographic random token, stores SHA-256 hash in `vendor.pending_ownership_transfer` with 48h TTL. Returns raw token once. Mandates TOTP MFA (`aal2`). |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireVendorScope('vendorId')`, `requireMfa`) |
| **Request Body** | ```json<br>{<br>  "targetUserId": "uuid"<br>}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "vendorId": "uuid",<br>    "targetUserId": "uuid",<br>    "transferToken": "64_hex_token",<br>    "expiresAt": "2026-11-04T00:00:00.000Z"<br>  }<br>}<br>``` |
| **Error Responses**| `400 Bad Request` (target user is current owner)<br>`403 Forbidden` (`MFA_REQUIRED`, non-owner)<br>`404 Not Found` |
| **Side Effects** | Stores `pending_ownership_transfer` JSONB in `vendors`, logs in `security_audit_logs` |
| **Transaction Behaviour** | Atomic database transaction |
| **Source Files** | `src/modules/vendors/vendor.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`Bilateral ownership transfer Express endpoints enforce MFA and two-party handshake`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-VND-05B: Accept Bilateral Ownership Transfer (Step 2)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-VND-05B` |
| **Module** | `MOD-03` |
| **API Name** | Accept Ownership Transfer |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/vendors/:vendorId/transfer-ownership/accept` |
| **Purpose** | Step 2 of bilateral transfer: Target user presents secret token. Verifies token hash, recipient identity, and TTL. Atomically demotes prior owner to `VENDOR_MANAGER`, promotes recipient to `VENDOR_OWNER`, and clears pending transfer. Mandates TOTP MFA (`aal2`). |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireMfa`) |
| **Request Body** | ```json<br>{<br>  "transferToken": "64_hex_token"<br>}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "vendorId": "uuid",<br>    "newOwnerUserId": "uuid",<br>    "status": "TRANSFERRED"<br>  }<br>}<br>``` |
| **Error Responses**| `400 Bad Request` (`TOKEN_INVALID`, `TOKEN_EXPIRED`, or recipient mismatch)<br>`403 Forbidden` (`MFA_REQUIRED`)<br>`404 Not Found` |
| **Side Effects** | Updates `vendor_memberships`, clears `vendor.pending_ownership_transfer`, logs in `security_audit_logs` |
| **Transaction Behaviour** | Atomic database transaction |
| **Source Files** | `src/modules/vendors/vendor.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`Bilateral ownership transfer Express endpoints enforce MFA and two-party handshake`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-VND-06: Invite Staff Member

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-VND-06` |
| **Module** | `MOD-03` |
| **API Name** | Invite Staff Member |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/vendors/:vendorId/staff/invite` |
| **Purpose** | Issues single-use expiring invitation. Plaintext token is returned once; only SHA-256 hash is persisted in `vendor_memberships`. Expiration set to 7 days. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireVendorScope('vendorId')`) |
| **Request Body** | ```json<br>{<br>  "roleCode": "VENDOR_STAFF",<br>  "email": "staff@example.com",<br>  "branchIds": ["uuid"]<br>}<br>``` |
| **Success Response**| `201 Created`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "membershipId": "uuid",<br>    "rawToken": "64_hex_token",<br>    "expiresAt": "2026-11-09T..."<br>  }<br>}<br>``` |
| **Error Responses**| `400 Bad Request` (cross-tenant branch scope)<br>`403 Forbidden`<br>`409 Conflict` |
| **Side Effects** | Creates `vendor_memberships` in `INVITED` status, logs in `security_audit_logs` |
| **Source Files** | `src/modules/vendors/vendor.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`invites staff with single-use cryptographic token, accepts, and rejects reuse`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-VND-07: Accept Staff Invitation

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-VND-07` |
| **Module** | `MOD-03` |
| **API Name** | Accept Staff Invitation |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/vendors/staff/accept-invite` |
| **Purpose** | Consumes invitation token: hashes token, matches `invitation_token_hash`, activates membership, clears token hash to prevent reuse. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`) |
| **Request Body** | ```json<br>{<br>  "token": "64_hex_token"<br>}<br>``` |
| **Success Response**| `200 OK` |
| **Error Responses**| `401 Unauthorized` (`TOKEN_INVALID`, `TOKEN_EXPIRED`) |
| **Side Effects** | Updates `vendor_memberships.status = 'ACTIVE'`, clears `invitation_token_hash`, logs in `security_audit_logs` |
| **Source Files** | `src/modules/vendors/vendor.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-VND-08: List Vendor Staff

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-VND-08` |
| **Module** | `MOD-03` |
| **API Name** | List Vendor Staff |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/vendors/:vendorId/staff` |
| **Purpose** | Lists all active and invited staff members, roles, and branch scopes for a vendor. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireVendorScope('vendorId')`) |
| **Success Response**| `200 OK` |
| **Error Responses**| `403 Forbidden` |
| **Source Files** | `src/modules/vendors/vendor.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-BRN-01: Create Vendor Branch

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-BRN-01` |
| **Module** | `MOD-03` |
| **API Name** | Create Vendor Branch |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/branches` |
| **Purpose** | Creates a new physical store/warehouse branch. Validates IANA timezone (`Asia/Kolkata`), district FK, and geocoordinates. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireVendorScope('vendorId')`) |
| **Request Body** | ```json<br>{<br>  "vendorId": "uuid",<br>  "name": "Kollam Central",<br>  "phoneNumber": "+919876543200",<br>  "addressLine1": "Main Road",<br>  "city": "Kollam",<br>  "state": "Kerala",<br>  "postalCode": "691001",<br>  "timezone": "Asia/Kolkata",<br>  "districtJurisdictionCode": "IN-KL-KLM",<br>  "latitude": 8.8932,<br>  "longitude": 76.6141<br>}<br>``` |
| **Success Response**| `201 Created` |
| **Error Responses**| `400 Bad Request` (`VALIDATION_ERROR` on invalid timezone or lat/long)<br>`403 Forbidden` |
| **Side Effects** | Inserts `vendor_branches`, auto-syncs PostGIS geography Point |
| **Source Files** | `src/modules/branches/branch.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`creates branch with validated IANA timezone; rejects invalid timezone identifiers`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-BRN-02: Get Branch Details (Customer Privacy Enabled)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-BRN-02` |
| **Module** | `MOD-03` |
| **API Name** | Get Branch Details |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/branches/:branchId` |
| **Purpose** | Retrieves branch details. When queried publicly or if pickup is disabled (`is_pickup_enabled = false`), exact street address lines are automatically masked to protect merchant privacy. |
| **Authentication**| Optional (`optionalAuth`) |
| **Success Response**| `200 OK` |
| **Source Files** | `src/modules/branches/branch.routes.js`<br>`src/modules/branches/branch.service.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`public branch view masks exact street address lines when pickup is disabled`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-BRN-03: Set Branch Operating Hours

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-BRN-03` |
| **Module** | `MOD-03` |
| **API Name** | Set Operating Hours |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/branches/:branchId/hours` |
| **Purpose** | Configures weekly operating intervals. Validates `dayOfWeek` 0..6, `openTime < closeTime`, and strictly rejects same-day overlapping intervals. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireBranchScope('branchId')`) |
| **Request Body** | ```json<br>[<br>  { "dayOfWeek": 1, "openTime": "09:00:00", "closeTime": "13:00:00" },<br>  { "dayOfWeek": 1, "openTime": "16:00:00", "closeTime": "21:00:00" }<br>]<br>``` |
| **Success Response**| `200 OK` |
| **Error Responses**| `400 Bad Request` (`VALIDATION_ERROR` on overlap or sequence error) |
| **Side Effects** | Atomically replaces rows in `branch_operating_hours` |
| **Source Files** | `src/modules/branches/branch.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`operating hours validates interval sequence and strictly rejects overlaps on same day`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-BRN-04: Schedule Temporary Closure

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-BRN-04` |
| **Module** | `MOD-03` |
| **API Name** | Schedule Temporary Closure |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/branches/:branchId/closures` |
| **Purpose** | Schedules maintenance, holiday, or emergency branch closures. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireBranchScope('branchId')`) |
| **Request Body** | ```json<br>{<br>  "startTime": "2026-11-05T00:00:00Z",<br>  "endTime": "2026-11-05T23:59:59Z",<br>  "reason": "Festival Holiday",<br>  "closureType": "HOLIDAY"<br>}<br>``` |
| **Success Response**| `201 Created` |
| **Source Files** | `src/modules/branches/branch.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-CMP-01: Submit Compliance Document

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-CMP-01` |
| **Module** | `MOD-03` |
| **API Name** | Submit Compliance Document |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/compliance/vendors/:vendorId/documents` |
| **Purpose** | Submits statutory verification documents. Enforces format regex validation on Indian identifiers (GSTIN: 15-char, PAN: 10-char, FSSAI: 14-digit). Transitions vendor to `UNDER_REVIEW`. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireVendorScope('vendorId')`) |
| **Request Body** | ```json<br>{<br>  "documentType": "GSTIN_CERTIFICATE",<br>  "documentIdentifier": "32AABCU9603R1ZM"<br>}<br>``` |
| **Success Response**| `201 Created` |
| **Error Responses**| `400 Bad Request` (`VALIDATION_ERROR` on malformed identifier) |
| **Side Effects** | Creates `vendor_compliance_documents`, updates vendor status, logs in `security_audit_logs` |
| **Source Files** | `src/modules/compliance/compliance.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`enforces format validation on Indian business identifiers (GSTIN, PAN, FSSAI)`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-CMP-02: Review Compliance Document (Core Admin)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-CMP-02` |
| **Module** | `MOD-03` |
| **API Name** | Review Compliance Document |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/compliance/documents/:documentId/review` |
| **Purpose** | Core Admin adjudicates submitted document (`VERIFIED`, `REJECTED`, `ACTION_REQUIRED`). Promotes vendor to `VERIFIED` upon approval, or transitions to `ACTION_REQUIRED` with correction notes. Mandates TOTP MFA. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireRole('CORE_ADMIN')`, `requireMfa`) |
| **Request Body** | ```json<br>{<br>  "status": "ACTION_REQUIRED",<br>  "correctionNotes": "Image blurry, please re-upload clear PDF"<br>}<br>``` |
| **Success Response**| `200 OK` |
| **Error Responses**| `400 Bad Request`<br>`403 Forbidden` (`MFA_REQUIRED`, non-admin) |
| **Side Effects** | Updates document, updates vendor `verification_status`, logs in `security_audit_logs` |
| **Source Files** | `src/modules/compliance/compliance.routes.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`Core Admin review: ACTION_REQUIRED requests corrections and VERIFIED approves vendor`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-CMP-03: Propose Compliance Rule (District Admin / Core Admin)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-CMP-03` |
| **Module** | `MOD-03` |
| **API Name** | Propose Compliance Rule |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/compliance/rules/propose` |
| **Purpose** | District Admin or Core Admin proposes a new statutory compliance rule. Creates rule in `status = 'PROPOSED'`, `isActive = false`. District Admins cannot self-approve. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireRole('CORE_ADMIN', 'DISTRICT_ADMIN')`) |
| **Request Body** | ```json<br>{<br>  "ruleCode": "FOOD_SAFETY_2026",<br>  "ruleName": "Kerala Food Safety Standard 2026",<br>  "documentType": "FSSAI_LICENSE",<br>  "verticalType": "RESTAURANT",<br>  "isMandatory": true,<br>  "description": "Mandatory FSSAI registration certificate"<br>}<br>``` |
| **Success Response**| `201 Created`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "id": "uuid",<br>    "ruleCode": "FOOD_SAFETY_2026",<br>    "status": "PROPOSED",<br>    "isActive": false,<br>    "version": 1<br>  }<br>}<br>``` |
| **Error Responses**| `400 Bad Request`<br>`403 Forbidden` |
| **Side Effects** | Inserts `compliance_rules` row with `proposed_by_user_id`, logs in `security_audit_logs` |
| **Transaction Behaviour** | Atomic database transaction |
| **Source Files** | `src/modules/compliance/compliance.routes.js`<br>`src/modules/compliance/compliance.service.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`compliance matrix governance: District Admin proposes rule, Core Admin approves with MFA, and vendors are re-evaluated`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-CMP-04: Approve Compliance Rule (Core Admin)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-CMP-04` |
| **Module** | `MOD-03` |
| **API Name** | Approve Compliance Rule |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/compliance/rules/:ruleId/approve` |
| **Purpose** | Core Admin approves a proposed compliance rule, activating it (`status = 'ACTIVE'`, `isActive = true`), incrementing its version, and triggering automatic batch re-evaluation of affected active vendors. Mandates TOTP MFA (`aal2`). |
| **Authentication**| `Bearer Token` (`authenticate`, `requireRole('CORE_ADMIN')`, `requireMfa`) |
| **Path Parameters**| `ruleId` (UUID) — The identifier of the compliance rule to approve |
| **Request Body** | None |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "id": "uuid",<br>    "ruleCode": "FOOD_SAFETY_2026",<br>    "status": "ACTIVE",<br>    "isActive": true,<br>    "version": 2,<br>    "reevaluatedVendorsCount": 5<br>  }<br>}<br>``` |
| **Error Responses**| `403 Forbidden` (`MFA_REQUIRED`, non-admin)<br>`404 Not Found` |
| **Side Effects** | Updates `compliance_rules` row, updates affected non-compliant vendors to `ACTION_REQUIRED`, logs in `security_audit_logs` |
| **Transaction Behaviour** | Atomic database transaction |
| **Source Files** | `src/modules/compliance/compliance.routes.js`<br>`src/modules/compliance/compliance.service.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`compliance matrix governance: District Admin proposes rule, Core Admin approves with MFA, and vendors are re-evaluated`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-CMP-05: Authoritative Vendor Compliance Evaluation

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-CMP-05` |
| **Module** | `MOD-03` |
| **API Name** | Evaluate Vendor Compliance |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/compliance/vendors/:vendorId/evaluate` |
| **Purpose** | Evaluates vendor compliance authoritatively against platform statutory rules, submitted document records, document expiration timestamps, and vendor account health. Eliminates stale boolean bypasses. |
| **Authentication**| `Bearer Token` (`authenticate`, `requireActiveUser`, `requireVendorScope('vendorId')`) |
| **Path Parameters**| `vendorId` (UUID) — The identifier of the vendor |
| **Success Response**| `200 OK`<br>```json<br>{<br>  "status": "success",<br>  "data": {<br>    "vendorId": "uuid",<br>    "evaluation": {<br>      "isCompliant": true,<br>      "determination": "VERIFIED",<br>      "reasons": [],<br>      "missingRules": []<br>    }<br>  }<br>}<br>``` |
| **Error Responses**| `403 Forbidden` (cross-tenant access denied)<br>`404 Not Found` |
| **Side Effects** | None (read-only query) |
| **Transaction Behaviour** | Read-only evaluation |
| **Source Files** | `src/modules/compliance/compliance.routes.js`<br>`src/modules/compliance/compliance-evaluator.js`<br>`src/repositories/VendorRepository.js` |
| **Tests** | `tests/part3-users-rbac-vendors.test.js` (`Compliance matrix governance & evaluation Express endpoints`) |
| **Status** | `IMPLEMENTED (TESTED)` |

---

## 12. Module 10: Service Appointments & Rentals (MOD-10)

### API-SRV-01: Create Service Offering

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SRV-01` |
| **Module** | `MOD-10` |
| **API Name** | Create Service Offering Extension |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/services/offerings` |
| **Purpose** | Extends a canonical vendor listing with service metadata: pricing model (`FIXED`, `STARTING_AT`, `HOURLY`, `QUOTE_REQUIRED`), duration, buffer minutes, location type (`AT_BRANCH`, `AT_CUSTOMER_HOME`, `ONLINE`, `HYBRID`), and cancellation notice window. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `ADMIN`) |
| **Request Body** | `{"listingId": "uuid", "pricingModel": "FIXED", "durationMinutes": 60, "bufferMinutes": 15, "locationType": "AT_BRANCH", "cancellationWindowHours": 24}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "listingId": "uuid", "pricingModel": "FIXED", "durationMinutes": 60}}` |
| **Source Files** | `src/modules/services/service.controller.js`, `src/services/ServiceBookingService.js`, `src/repositories/ServiceBookingRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-SRV-02: Get Service Offering Details & Availability

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SRV-02` |
| **Module** | `MOD-10` |
| **API Name** | Get Service Offering & Slot Availability |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/services/offerings/:id` |
| **Purpose** | Retrieves service offering details, active recurring slots, and optional live slot remaining capacity when query parameters `?date=YYYY-MM-DD&branchId=uuid` are provided. Supports alias route `/services/offerings/:id/availability`. |
| **Authentication**| Public / Optional Auth |
| **Query Params** | `?date=YYYY-MM-DD`, `?branchId=uuid` |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "listing": {...}, "availabilitySlots": [...], "availability": {"date": "2026-11-20", "slots": [...]}}}` |
| **Source Files** | `src/modules/services/service.controller.js`, `src/services/ServiceBookingService.js`, `src/repositories/ServiceBookingRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-SRV-03: Create Recurring Availability Slot

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SRV-03` |
| **Module** | `MOD-10` |
| **API Name** | Configure Recurring Weekly Availability Slot |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/services/offerings/:id/slots` |
| **Purpose** | Configures recurring weekly availability slot (`dayOfWeek`: 1-7, `startTime`, `endTime`, `slotCapacity`) for a branch with cross-tenant parity checks. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `ADMIN`) |
| **Request Body** | `{"branchId": "uuid", "dayOfWeek": 1, "startTime": "2026-11-03T09:00:00.000Z", "endTime": "2026-11-03T10:00:00.000Z", "slotCapacity": 5}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "serviceOfferingId": "uuid", "dayOfWeek": 1, "slotCapacity": 5}}` |
| **Source Files** | `src/modules/services/service.controller.js`, `src/services/ServiceBookingService.js`, `src/repositories/ServiceBookingRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-SRV-04: Create Service Appointment Booking

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SRV-04` |
| **Module** | `MOD-10` |
| **API Name** | Request Service Appointment Booking |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/services/bookings` |
| **Purpose** | Creates appointment booking with pessimistic row-level lock (`SELECT ... FOR UPDATE`) on the slot to prevent overbooking under high concurrency. Enforces customer address ownership guard for `AT_CUSTOMER_HOME`. |
| **Authentication**| `Bearer Token` (`CUSTOMER`, `VENDOR_OWNER`, `VENDOR_STAFF`, `ADMIN`) |
| **Request Body** | `{"serviceOfferingId": "uuid", "branchId": "uuid", "slotId": "uuid", "scheduledStartTime": "2026-11-20T10:00:00.000Z", "scheduledEndTime": "2026-11-20T11:00:00.000Z"}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "bookingNumber": "SRV-...", "bookingStatus": "REQUESTED"}}` |
| **Source Files** | `src/modules/services/service.controller.js`, `src/services/ServiceBookingService.js`, `src/repositories/ServiceBookingRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-SRV-05: List Service Bookings

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SRV-05` |
| **Module** | `MOD-10` |
| **API Name** | List Service Bookings |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/services/bookings` |
| **Purpose** | Queries service bookings with tenant and role isolation (customers see only own bookings; vendors see branch/vendor bookings). |
| **Authentication**| `Bearer Token` (Any authenticated user) |
| **Query Params** | `?status=REQUESTED&customerId=uuid&branchId=uuid&fromDate=...&toDate=...` |
| **Success Response**| `200 OK` `{"success": true, "data": {"bookings": [...], "totalCount": 12}}` |
| **Source Files** | `src/modules/services/service.controller.js`, `src/services/ServiceBookingService.js`, `src/repositories/ServiceBookingRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-SRV-06: Update Service Booking Status

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SRV-06` |
| **Module** | `MOD-10` |
| **API Name** | Transition Booking Status / Cancellation |
| **HTTP Method** | `PATCH` |
| **Endpoint URL** | `/api/v1/services/bookings/:id/status` |
| **Purpose** | Transitions booking lifecycle (`CONFIRMED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`). Enforces offering cancellation policy window and distinguishes early vs late cancellations. |
| **Authentication**| `Bearer Token` (`CUSTOMER`, `VENDOR_OWNER`, `VENDOR_STAFF`, `ADMIN`) |
| **Request Body** | `{"newStatus": "CONFIRMED", "providerNotes": "Staff assigned"}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "bookingStatus": "CONFIRMED"}}` |
| **Source Files** | `src/modules/services/service.controller.js`, `src/services/ServiceBookingService.js`, `src/repositories/ServiceBookingRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-SRV-07: Create Custom Service Quotation

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SRV-07` |
| **Module** | `MOD-10` |
| **API Name** | Create Custom Service Quotation |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/services/quotations` |
| **Purpose** | Creates customized quotation with itemized line items, server-calculated totals, and validity expiration date. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `VENDOR_STAFF`, `ADMIN`) |
| **Request Body** | `{"customerId": "uuid", "validUntil": "2026-11-27T00:00:00.000Z", "lineItems": [{"description": "Deep Conditioning", "quantity": 1, "unitPrice": 1200.00}]}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "quotationNumber": "QUO-...", "totalEstimatedAmount": "1200.00", "status": "SENT"}}` |
| **Source Files** | `src/modules/services/service.controller.js`, `src/services/ServiceBookingService.js`, `src/repositories/ServiceBookingRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-SRV-08: Accept Service Quotation

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SRV-08` |
| **Module** | `MOD-10` |
| **API Name** | Accept Quotation & Confirm Booking |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/services/quotations/:id/accept` |
| **Purpose** | Customer accepts active quotation before expiration date; atomically locks quoted price and confirms associated appointment booking. |
| **Authentication**| `Bearer Token` (`CUSTOMER`, `ADMIN`) |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "status": "ACCEPTED", "booking": {"id": "uuid", "bookingStatus": "CONFIRMED"}}}` |
| **Source Files** | `src/modules/services/service.controller.js`, `src/services/ServiceBookingService.js`, `src/repositories/ServiceBookingRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-RNT-01: Create Rental Offering

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-RNT-01` |
| **Module** | `MOD-10` |
| **API Name** | Create Rental Offering |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/rentals/offerings` |
| **Purpose** | Configures equipment/vehicle rental parameters on a listing (billing cycle: `HOURLY`, `DAILY`, `WEEKLY`, `MONTHLY`, `ratePerCycle`, `securityDepositAmount`, `cancellationWindowHours`). |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `ADMIN`) |
| **Request Body** | `{"listingId": "uuid", "billingCycle": "DAILY", "ratePerCycle": 1500.00, "securityDepositAmount": 3000.00}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "listingId": "uuid", "billingCycle": "DAILY", "ratePerCycle": "1500.00"}}` |
| **Source Files** | `src/modules/rentals/rental.controller.js`, `src/services/RentalService.js`, `src/repositories/RentalRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-RNT-02: Register Rental Asset

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-RNT-02` |
| **Module** | `MOD-10` |
| **API Name** | Register Serialized Rental Asset Unit |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/rentals/offerings/:id/assets` |
| **Purpose** | Registers a unique physical unit/asset (`assetTag`, `serialNumber`, `assetName`, `assetCondition`, `isExclusive`) under a branch for reservation tracking. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `ADMIN`) |
| **Request Body** | `{"branchId": "uuid", "assetTag": "VEH-001", "serialNumber": "SN-98765", "assetName": "Royal Enfield Hunter 350", "assetCondition": "EXCELLENT"}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "assetTag": "VEH-001", "status": "AVAILABLE"}}` |
| **Source Files** | `src/modules/rentals/rental.controller.js`, `src/services/RentalService.js`, `src/repositories/RentalRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-RNT-03: Query Rental Availability & Overlap Conflicts

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-RNT-03` |
| **Module** | `MOD-10` |
| **API Name** | Check Asset Availability & Interval Overlap |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/rentals/offerings/:id/availability` |
| **Purpose** | Evaluates half-open time interval `[startTime, endTime)` against existing active reservations (`RESERVED`, `HANDED_OVER`) to return available asset units and conflict warnings. |
| **Authentication**| Public / Optional Auth |
| **Query Params** | `?startTime=2026-11-25T10:00:00.000Z&endTime=2026-11-27T10:00:00.000Z&assetId=uuid` |
| **Success Response**| `200 OK` `{"success": true, "data": {"isAvailable": true, "availableAssetCount": 3, "conflictingBookings": [], "availableAssets": [...]}}` |
| **Source Files** | `src/modules/rentals/rental.controller.js`, `src/services/RentalService.js`, `src/repositories/RentalRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-RNT-04: Create Rental Booking

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-RNT-04` |
| **Module** | `MOD-10` |
| **API Name** | Reserve Rental Asset & Lock Deposit |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/rentals/bookings` |
| **Purpose** | Creates rental reservation with database-enforced `btree_gist` exclusion constraint (`ex_rental_bookings_no_overlap`), locking asset for `[rentalStartTime, rentalEndTime)` and holding security deposit in escrow (`rental_deposits`). |
| **Authentication**| `Bearer Token` (`CUSTOMER`, `VENDOR_OWNER`, `VENDOR_STAFF`, `ADMIN`) |
| **Request Body** | `{"rentalOfferingId": "uuid", "branchId": "uuid", "assetId": "uuid", "rentalStartTime": "2026-11-25T10:00:00.000Z", "rentalEndTime": "2026-11-27T10:00:00.000Z"}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "bookingNumber": "RNT-...", "bookingStatus": "RESERVED", "rentalChargeAmount": "3000.00", "deposit": {"heldAmount": "3000.00", "depositStatus": "HELD"}}}` |
| **Source Files** | `src/modules/rentals/rental.controller.js`, `src/services/RentalService.js`, `src/repositories/RentalRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-RNT-05: Record Rental Inspection

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-RNT-05` |
| **Module** | `MOD-10` |
| **API Name** | Record Handover or Return Condition Inspection |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/rentals/bookings/:id/inspections` |
| **Purpose** | Records pre-handover (`PRE_HANDOVER` -> transitions booking to `HANDED_OVER`) or post-return (`POST_RETURN` -> transitions booking to `RETURNED`) inspection with checklists, fuel/battery level, and damage notes. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `VENDOR_STAFF`, `ADMIN`) |
| **Request Body** | `{"inspectionType": "POST_RETURN", "fuelOrBatteryLevel": 90, "hasDamageReported": true, "damageDescription": "Left mirror crack"}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "inspectionType": "POST_RETURN", "hasDamageReported": true}}` |
| **Source Files** | `src/modules/rentals/rental.controller.js`, `src/services/RentalService.js`, `src/repositories/RentalRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-RNT-06: Settle Rental Deposit

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-RNT-06` |
| **Module** | `MOD-10` |
| **API Name** | Settle Security Deposit from Escrow |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/rentals/deposits/:id/settle` |
| **Purpose** | Settles escrow security deposit post-return. Enforces database invariant `deductedAmount + refundedAmount <= heldAmount`. Transitions status to `FULLY_REFUNDED`, `PARTIALLY_REFUNDED`, or `FORFEITED`. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `ADMIN`) |
| **Request Body** | `{"deductedAmount": 500.00, "refundedAmount": 2500.00}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "depositStatus": "PARTIALLY_REFUNDED", "deductedAmount": "500.00", "refundedAmount": "2500.00"}}` |
| **Source Files** | `src/modules/rentals/rental.controller.js`, `src/services/RentalService.js`, `src/repositories/RentalRepository.js` |
| **Tests** | `tests/part10-service-appointments-and-rentals.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |


---

## 13. Module 11: Subscriptions, Leads & Monetization APIs (MOD-11)

### Subdomain 1: Subscriptions (4 APIs)

#### API-SUB-01: List Subscription Plans

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SUB-01` |
| **Module** | `MOD-11` (Subscriptions, Leads & Monetization) |
| **API Name** | List Subscription Plans |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/subscriptions/plans` |
| **Purpose** | Lists available vendor subscription tiers, pricing intervals (MONTHLY, QUARTERLY, ANNUAL), listing/branch limits, and commission discount rates. |
| **Authentication**| `Public` / `Optional Bearer` |
| **Query Parameters**| `isActive` (boolean), `skip` (integer), `take` (integer) |
| **Success Response**| `200 OK` `{"success": true, "data": {"plans": [{"id": "uuid", "planCode": "STARTER_999", "name": "Starter", "price": "999.00", "currency": "INR", "maxListings": 100, "maxBranches": 2, "commissionDiscountRate": "0.0500"}]}}` |
| **Source Files** | `src/modules/subscriptions/subscription.controller.js`, `src/services/SubscriptionService.js`, `src/repositories/SubscriptionRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-SUB-02: Get Subscription Plan Details

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SUB-02` |
| **Module** | `MOD-11` |
| **API Name** | Get Subscription Plan by ID |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/subscriptions/plans/:id` |
| **Purpose** | Retrieves complete details for a specific subscription plan tier including entitlement parameters and features JSON. |
| **Authentication**| `Public` / `Optional Bearer` |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "planCode": "PRO", "price": "1999.00", "featuresJson": {...}}}` |
| **Source Files** | `src/modules/subscriptions/subscription.controller.js`, `src/services/SubscriptionService.js`, `src/repositories/SubscriptionRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-SUB-03: Subscribe Vendor to Plan

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SUB-03` |
| **Module** | `MOD-11` |
| **API Name** | Subscribe Vendor to Plan |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/subscriptions/vendor-subscriptions` |
| **Purpose** | Subscribes vendor to a plan. Enforces launch monetization invariant: introductory price is discounted 100% to ₹0.00 (no Cashfree charge invoked). Automatically expires previous subscription on upgrade. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_ADMIN`, `ADMIN`) |
| **Request Body** | `{"planId": "uuid", "billingInterval": "MONTHLY", "autoRenew": true}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "vendorId": "uuid", "planId": "uuid", "status": "ACTIVE", "pricingDetails": {"listPrice": "999.00", "effectivePrice": "0.00", "isLaunchPromotionApplied": true}}}` |
| **Source Files** | `src/modules/subscriptions/subscription.controller.js`, `src/services/SubscriptionService.js`, `src/repositories/SubscriptionRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-SUB-04: Update Vendor Subscription

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SUB-04` |
| **Module** | `MOD-11` |
| **API Name** | Update Vendor Subscription Lifecycle |
| **HTTP Method** | `PATCH` |
| **Endpoint URL** | `/api/v1/subscriptions/vendor-subscriptions/:id` |
| **Purpose** | Updates vendor subscription flags (e.g. `cancelAtPeriodEnd: true`) or performs immediate cancellation (`status: CANCELLED`). Scoped to authenticated vendor tenant. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_ADMIN`, `ADMIN`) |
| **Request Body** | `{"cancelAtPeriodEnd": true, "status": "CANCELLED"}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "status": "CANCELLED", "cancelAtPeriodEnd": true}}` |
| **Source Files** | `src/modules/subscriptions/subscription.controller.js`, `src/services/SubscriptionService.js`, `src/repositories/SubscriptionRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### Subdomain 2: Verified Leads (4 APIs)

#### API-LED-01: Create Verified Customer Lead

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-LED-01` |
| **Module** | `MOD-11` |
| **API Name** | Submit Verified Customer Lead Inquiry |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/leads` |
| **Purpose** | Customer submits lead inquiry to a vendor. Enforces mandatory statutory customer consent (`consentGiven: true`), validates phone number (10+ digits), checks cross-tenant alignment of branch/service, and generates sequential lead number `LED-YYYYMMDD-XXXX`. |
| **Authentication**| `Bearer Token` (`CUSTOMER`) |
| **Request Body** | `{"vendorId": "uuid", "branchId": "uuid", "customerName": "Rahul Verma", "customerPhone": "+919876543210", "inquiryDetails": "Custom dining table quotation", "consentGiven": true}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "leadNumber": "LED-20261104-1234", "status": "NEW", "isCharged": false}}` |
| **Source Files** | `src/modules/monetization/monetization.controller.js`, `src/services/MonetizationService.js`, `src/repositories/MonetizationRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-LED-02: List Vendor Verified Leads

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-LED-02` |
| **Module** | `MOD-11` |
| **API Name** | Query Received Leads for Vendor |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/leads` |
| **Purpose** | Vendor or permitted branch staff queries inquiries received with tenant isolation. Supports filtering by disposition status, charged state, and creation dates. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `BRANCH_STAFF`, `ADMIN`) |
| **Query Parameters**| `status` (NEW/CONTACTED/QUOTED/WON/LOST/SPAM), `isCharged` (boolean), `skip`, `take` |
| **Success Response**| `200 OK` `{"success": true, "data": {"leads": [...], "totalCount": 12}}` |
| **Source Files** | `src/modules/monetization/monetization.controller.js`, `src/services/MonetizationService.js`, `src/repositories/MonetizationRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-LED-03: Update Lead Disposition Status

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-LED-03` |
| **Module** | `MOD-11` |
| **API Name** | Update Lead Disposition Status |
| **HTTP Method** | `PATCH` |
| **Endpoint URL** | `/api/v1/leads/:id/status` |
| **Purpose** | Transitions lead status through the sales pipeline: `NEW -> CONTACTED -> QUOTED -> WON / LOST / SPAM`. Prevents cross-tenant tampering. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `BRANCH_STAFF`, `ADMIN`) |
| **Request Body** | `{"status": "CONTACTED", "notes": "Called customer, meeting scheduled"}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "status": "CONTACTED"}}` |
| **Source Files** | `src/modules/monetization/monetization.controller.js`, `src/services/MonetizationService.js`, `src/repositories/MonetizationRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-LED-04: Charge Vendor for Verified Lead

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-LED-04` |
| **Module** | `MOD-11` |
| **API Name** | Charge Vendor for Qualified Lead (1-to-1 Idempotency) |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/leads/:id/charge` |
| **Purpose** | Debits vendor payable balance for a verified inquiry. Enforces strict 1-to-1 single-charge idempotency (lead cannot be charged twice; concurrent attempts return idempotent replay). Rejects SPAM leads. Posts double-entry ledger entries (DEBIT `VENDOR_PAYABLE`, CREDIT `PLATFORM_REVENUE`). |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `ADMIN`, `SUPER_ADMIN`) |
| **Request Body** | `{"chargeAmount": 50.00, "currency": "INR"}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "leadId": "uuid", "chargeAmount": "50.00", "chargeStatus": "CHARGED", "isIdempotentReplay": false}}` |
| **Source Files** | `src/modules/monetization/monetization.controller.js`, `src/services/MonetizationService.js`, `src/repositories/MonetizationRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### Subdomain 3: Advertising & Campaigns (4 APIs)

#### API-ADV-01: Create Advertising Campaign

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-ADV-01` |
| **Module** | `MOD-11` |
| **API Name** | Create Sponsored Listing or Banner Ad Campaign |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/advertising/campaigns` |
| **Purpose** | Creates ad campaign with daily budget and total budget pacing. Enforces strict database invariants: `dailyBudget > 0`, `totalBudget >= dailyBudget`, and `endDate >= startDate`. Cross-tenant checks ensure listings and branches belong to the creating vendor. Generates sequential campaign number `CMP-YYYYMMDD-XXXX`. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `ADMIN`) |
| **Request Body** | `{"campaignName": "Festive Sale", "campaignType": "SPONSORED_LISTING", "listingId": "uuid", "dailyBudget": 500.00, "totalBudget": 5000.00, "startDate": "2026-11-10T00:00:00Z", "endDate": "2026-11-20T00:00:00Z"}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "campaignNumber": "CMP-20261104-5678", "status": "ACTIVE", "spentAmount": "0.00"}}` |
| **Source Files** | `src/modules/monetization/monetization.controller.js`, `src/services/MonetizationService.js`, `src/repositories/MonetizationRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-ADV-02: List Advertising Campaigns

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-ADV-02` |
| **Module** | `MOD-11` |
| **API Name** | List Vendor Ad Campaigns with Spend Stats |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/advertising/campaigns` |
| **Purpose** | Queries vendor's campaigns with status filters, cumulative spent amount, and aggregated metrics from `ad_spend_ledger`. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `BRANCH_STAFF`, `ADMIN`) |
| **Query Parameters**| `status`, `campaignType`, `skip`, `take` |
| **Success Response**| `200 OK` `{"success": true, "data": {"campaigns": [...], "totalCount": 5}}` |
| **Source Files** | `src/modules/monetization/monetization.controller.js`, `src/services/MonetizationService.js`, `src/repositories/MonetizationRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-ADV-03: Update Advertising Campaign

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-ADV-03` |
| **Module** | `MOD-11` |
| **API Name** | Manage Ad Campaign Status & Budget |
| **HTTP Method** | `PATCH` |
| **Endpoint URL** | `/api/v1/advertising/campaigns/:id` |
| **Purpose** | Updates campaign name, flight dates, or pauses/resumes campaign (`ACTIVE <-> PAUSED`). Strictly prevents reducing total budget below currently spent amount. |
| **Authentication**| `Bearer Token` (`VENDOR_OWNER`, `VENDOR_MANAGER`, `ADMIN`) |
| **Request Body** | `{"status": "PAUSED", "totalBudget": 6000.00}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "status": "PAUSED", "totalBudget": "6000.00"}}` |
| **Source Files** | `src/modules/monetization/monetization.controller.js`, `src/services/MonetizationService.js`, `src/repositories/MonetizationRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-ADV-04: Record Qualified Ad Spend

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-ADV-04` |
| **Module** | `MOD-11` |
| **API Name** | Record Ad Event & Aggregate Daily Spend |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/advertising/campaigns/:id/spend` |
| **Purpose** | Records ad delivery event (IMPRESSION, CLICK, CONVERSION). Validates MRC viewability standards (display: >=50% pixels in view for >=1s; video: >=2s). Enforces frequency capping (max 3 impressions per user per 24 hours). Enforces concurrency-safe daily and total budget caps. Transitions campaign to `BUDGET_EXHAUSTED` when total budget reached. Aggregates daily spend into `ad_spend_ledger` for `(campaignId, eventDate)`. |
| **Authentication**| `System Secret` / `Internal Gateway` |
| **Request Body** | `{"eventType": "IMPRESSION", "visibilityPercent": 100, "durationMs": 1200, "costAmount": 0.50, "userId": "uuid"}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"qualified": true, "recorded": true, "eventRecorded": {"eventType": "IMPRESSION", "cost": "0.50"}}}` |
| **Source Files** | `src/modules/monetization/monetization.controller.js`, `src/services/MonetizationService.js`, `src/repositories/MonetizationRepository.js` |
| **Tests** | `tests/part11-subscriptions-leads-monetization.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

## 14. Module 12: Social Feed, Reviews & Messaging APIs (MOD-12)

### 14.1 Social Feed & Community APIs (API-SOC-01 to API-SOC-06)

#### API-SOC-01: Create Social Post

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SOC-01` |
| **Module** | `MOD-12` (Social Feed, Reviews & Messaging) |
| **API Name** | Create Social Post |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/community/posts` |
| **Purpose** | Creates user or vendor social feed post with optional media attachments, catalogue listing tags, and hashtags. Enforces vendor membership check if posting on behalf of vendor. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Request Body** | `{"postType": "STANDARD", "content": "Check out our new summer collection!", "authorVendorId": "uuid?", "media": [{"mediaUrl": "https://res.cloudinary.com/...", "mediaType": "IMAGE"}], "taggedListingIds": ["uuid"], "hashtags": ["summer", "fashion"]}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "postType": "STANDARD", "content": "..."}}` |
| **Source Files** | `src/modules/community/community.controller.js`, `src/services/SocialService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-SOC-02: Get Social Feed

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SOC-02` |
| **Module** | `MOD-12` |
| **API Name** | Retrieve Social Feed |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/community/posts` *(Alias: `/api/v1/community/feed`)* |
| **Purpose** | Retrieves paginated social feed with support for `TRENDING` (engagement score with logarithmic recency decay), `FOLLOWING` (posts from followed entities), `AUTHOR`, or `HASHTAG` modes. Both `/community/posts` and `/community/feed` routes are supported for backward compatibility. Results cached in Redis with a 5-minute TTL. |
| **Authentication**| Optional Bearer JWT |
| **Query Parameters**| `feedType` (TRENDING, FOLLOWING, AUTHOR, HASHTAG), `authorUserId`, `authorVendorId`, `hashtag`, `cursor`, `limit` |
| **Success Response**| `200 OK` `{"success": true, "data": {"items": [...], "nextCursor": "uuid?"}}` |
| **Source Files** | `src/modules/community/community.controller.js`, `src/services/SocialService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-SOC-03: Get Post Details

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SOC-03` |
| **Module** | `MOD-12` |
| **API Name** | Retrieve Post Details |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/community/posts/:id` |
| **Purpose** | Retrieves single social post with media attachments, tagged listings, reaction counts, and caller reaction state. Increments view count atomically. |
| **Authentication**| Optional Bearer JWT |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "content": "...", "reactionsCount": 42, "userReaction": "LIKE"}}` |
| **Source Files** | `src/modules/community/community.controller.js`, `src/services/SocialService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-SOC-04: Toggle Post Reaction

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SOC-04` |
| **Module** | `MOD-12` |
| **API Name** | Toggle Post Reaction |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/community/posts/:id/reactions` |
| **Purpose** | Adds, switches, or removes a reaction (`LIKE`, `LOVE`, `HELPFUL`) to a social post. Idempotent toggle behavior. Atomically updates denormalized `reactions_count` on `social_posts`. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Request Body** | `{"reactionType": "LIKE"}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"status": "ADDED", "reactionType": "LIKE"}}` |
| **Source Files** | `src/modules/community/community.controller.js`, `src/services/SocialService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-SOC-05: Add Post Comment

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SOC-05` |
| **Module** | `MOD-12` |
| **API Name** | Add Post Comment or Reply |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/community/posts/:id/comments` |
| **Purpose** | Adds a comment to a post or a nested reply to an existing comment. Atomically increments `comments_count` on `social_posts`. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Request Body** | `{"commentText": "Great recommendation!", "parentCommentId": "uuid?"}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "postId": "uuid", "commentText": "..."}}` |
| **Source Files** | `src/modules/community/community.controller.js`, `src/services/SocialService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-SOC-05-GET: Retrieve Post Comments

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SOC-05-GET` |
| **Module** | `MOD-12` |
| **API Name** | Retrieve Post Comments with Replies |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/community/posts/:id/comments` |
| **Purpose** | Retrieves paginated top-level comments and nested replies for a specified social post. |
| **Authentication**| Optional Bearer JWT |
| **Query Parameters**| `cursor`, `limit` |
| **Success Response**| `200 OK` `{"success": true, "data": {"comments": [...], "nextCursor": "uuid?"}}` |
| **Source Files** | `src/modules/community/community.controller.js`, `src/services/SocialService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-SOC-06: Toggle Follow User or Vendor

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-SOC-06` |
| **Module** | `MOD-12` |
| **API Name** | Follow or Unfollow Entity |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/community/follows/:entityId` |
| **Purpose** | Follows or unfollows another user or vendor. Enforces database constraint `chk_uf_no_self_follow` preventing self-follow. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Request Body** | `{"targetType": "USER"}` or `{"targetType": "VENDOR"}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"status": "FOLLOWING"}}` |
| **Source Files** | `src/modules/community/community.controller.js`, `src/services/SocialService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### 14.2 Verified Reviews & Ratings APIs (API-REV-01 to API-REV-04)

#### API-REV-01: Submit Verified Review

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-REV-01` |
| **Module** | `MOD-12` |
| **API Name** | Submit Verified Customer Review |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/reviews` |
| **Purpose** | Submits review linked to a completed transaction (`orderItemId` with `DELIVERED` status, `serviceBookingId`, or `rentalBookingId`). Enforces exactly 1 review per transaction via partial unique indexes. Rating bounded between 1 and 5. Supports photo attachments. |
| **Authentication**| Bearer JWT (Verified Customer) |
| **Request Body** | `{"vendorId": "uuid", "orderItemId": "uuid?", "serviceBookingId": "uuid?", "rentalBookingId": "uuid?", "rating": 5, "reviewTitle": "Excellent!", "reviewText": "High quality product.", "photos": [{"mediaUrl": "https://..."}]}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "rating": 5, "isVerifiedPurchase": true}}` |
| **Source Files** | `src/modules/reviews/reviews.controller.js`, `src/services/ReviewService.js`, `src/repositories/ReviewRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-REV-02: List Reviews

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-REV-02` |
| **Module** | `MOD-12` |
| **API Name** | List Reviews with Aggregates |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/reviews` |
| **Purpose** | Lists paginated verified reviews for a vendor or catalogue listing. Includes real-time rating aggregates (`averageRating`, `totalReviews`, `ratingDistribution`). |
| **Authentication**| Optional Bearer JWT |
| **Query Parameters**| `vendorId`, `listingId`, `minRating`, `verifiedOnly`, `skip`, `take` |
| **Success Response**| `200 OK` `{"success": true, "data": {"aggregate": {"averageRating": "4.80", "totalReviews": 120}, "reviews": [...]}}` |
| **Source Files** | `src/modules/reviews/reviews.controller.js`, `src/services/ReviewService.js`, `src/repositories/ReviewRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-REV-03: Get Review Details

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-REV-03` |
| **Module** | `MOD-12` |
| **API Name** | Retrieve Review Details |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/reviews/:id` |
| **Purpose** | Retrieves single verified review with attached media, helpful vote counts, and vendor response thread. |
| **Authentication**| Optional Bearer JWT |
| **Success Response**| `200 OK` `{"success": true, "data": {"id": "uuid", "rating": 5, "vendorResponse": {...}}}` |
| **Source Files** | `src/modules/reviews/reviews.controller.js`, `src/services/ReviewService.js`, `src/repositories/ReviewRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-REV-04: Submit Vendor Response

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-REV-04` |
| **Module** | `MOD-12` |
| **API Name** | Submit Official Vendor Response |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/reviews/:id/responses` |
| **Purpose** | Submits an official vendor response to a customer review. Enforces vendor ownership check and single-response constraint (`chk_rr_unique_review`). |
| **Authentication**| Bearer JWT (Vendor Staff / Manager / Admin) |
| **Request Body** | `{"responseText": "Thank you for the review! We are glad you enjoyed it."}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "reviewId": "uuid", "isOfficialVendorResponse": true}}` |
| **Source Files** | `src/modules/reviews/reviews.controller.js`, `src/services/ReviewService.js`, `src/repositories/ReviewRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-REV-05: Mark Review as Helpful

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-REV-05` |
| **Module** | `MOD-12` |
| **API Name** | Vote Review as Helpful |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/reviews/:id/helpful` |
| **Purpose** | Increments the helpful vote counter for a verified review. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Success Response**| `200 OK` `{"success": true, "data": {"helpfulCount": 15}}` |
| **Source Files** | `src/modules/reviews/reviews.controller.js`, `src/services/ReviewService.js`, `src/repositories/ReviewRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-REV-06: Administrative Review Removal

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-REV-06` |
| **Module** | `MOD-12` |
| **API Name** | Administrative Review Moderation Removal |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/moderation/actions` *(targetType: PRODUCT_REVIEW)* |
| **Purpose** | Moderates, hides, or soft-deletes a reported review with tombstoning (`deleted_at`, status `REMOVED`) while maintaining an immutable audit log entry in `moderation_actions`. |
| **Authentication**| Bearer JWT (`CORE_ADMIN`, `DISTRICT_ADMIN`, `ADMIN`) |
| **Request Body** | `{"targetType": "PRODUCT_REVIEW", "targetId": "uuid", "actionType": "CONTENT_REMOVED", "actionNotes": "Violates review guidelines"}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"action": {"id": "uuid", "actionType": "CONTENT_REMOVED"}}}` |
| **Source Files** | `src/modules/moderation/moderation.controller.js`, `src/services/ModerationService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-unified-moderation.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### 14.3 Customer-Vendor Messaging APIs (API-MSG-01 to API-MSG-04)

#### API-MSG-01: Initiate Conversation

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-MSG-01` |
| **Module** | `MOD-12` |
| **API Name** | Initiate or Resume Conversation |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/messaging/conversations` |
| **Purpose** | Initiates or retrieves an existing conversation between customer and vendor, optionally linked to transaction context (`ORDER`, `SERVICE`, `RENTAL`). Populates participant rows. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Request Body** | `{"vendorId": "uuid", "contextType": "ORDER", "orderId": "uuid?", "initialMessage": "Hi, I have a question about delivery."}` |
| **Success Response**| `201 Created` / `200 OK` `{"success": true, "data": {"conversation": {"id": "uuid", "vendorId": "uuid"}}}` |
| **Source Files** | `src/modules/messaging/messaging.controller.js`, `src/services/MessagingService.js`, `src/repositories/MessagingRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-MSG-02: List Conversations

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-MSG-02` |
| **Module** | `MOD-12` |
| **API Name** | List Active User Conversations |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/messaging/conversations` |
| **Purpose** | Lists conversations where the authenticated user is a participant. Calculates unread message count dynamically based on participant `last_read_at`. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Query Parameters**| `skip`, `take` |
| **Success Response**| `200 OK` `{"success": true, "data": {"conversations": [{"id": "uuid", "unreadCount": 2, "lastMessage": {...}}]}}` |
| **Source Files** | `src/modules/messaging/messaging.controller.js`, `src/services/MessagingService.js`, `src/repositories/MessagingRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-MSG-03: Get Conversation Messages

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-MSG-03` |
| **Module** | `MOD-12` |
| **API Name** | Retrieve Message History |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/messaging/conversations/:id/messages` |
| **Purpose** | Retrieves paginated message history for a conversation. Verifies caller is an authorized participant. Updates participant `last_read_at` timestamp. |
| **Authentication**| Bearer JWT (Authorized Participant) |
| **Query Parameters**| `cursor`, `limit` |
| **Success Response**| `200 OK` `{"success": true, "data": {"messages": [...], "nextCursor": "uuid?"}}` |
| **Source Files** | `src/modules/messaging/messaging.controller.js`, `src/services/MessagingService.js`, `src/repositories/MessagingRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-MSG-04: Send Message

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-MSG-04` |
| **Module** | `MOD-12` |
| **API Name** | Send Message with Idempotency |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/messaging/conversations/:id/messages` |
| **Purpose** | Sends a message in a conversation. Enforces participant authorization and branch scoping. Supports client-provided `clientMessageId` for replay deduplication via `uq_cm_conv_client_msg`. Broadcasts real-time `message.created` event via SSE. |
| **Authentication**| Bearer JWT (Authorized Participant) |
| **Request Body** | `{"messageText": "When will my order ship?", "clientMessageId": "uuid?", "mediaUrl": "https://..."}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "conversationId": "uuid", "messageText": "..."}}` |
| **Source Files** | `src/modules/messaging/messaging.controller.js`, `src/services/MessagingService.js`, `src/repositories/MessagingRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-MSG-05: Real-Time Conversation Stream (SSE)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-MSG-05` |
| **Module** | `MOD-12` |
| **API Name** | Conversation Real-Time Event Stream |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/messaging/conversations/:id/stream` |
| **Purpose** | Establishes a persistent Server-Sent Events (SSE) stream (`text/event-stream`) for real-time delivery of messages (`message.created`), read receipts, and participant updates. Backed by multi-instance Redis Pub/Sub with 20s keep-alive heartbeat and branch authorization checks. |
| **Authentication**| Bearer JWT (Authorized Participant) |
| **Success Response**| `200 OK` `Content-Type: text/event-stream` (persistent stream with event frames) |
| **Source Files** | `src/modules/messaging/messaging.controller.js`, `src/services/MessagingService.js`, `src/infrastructure/realtime/sseManager.js` |
| **Tests** | `tests/part12-sse-realtime.test.js`, `tests/part12-branch-conversation-auth.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-MSG-06: User Real-Time Inbox Stream (SSE)

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-MSG-06` |
| **Module** | `MOD-12` |
| **API Name** | User Real-Time Notification & Inbox Stream |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/messaging/stream` |
| **Purpose** | Establishes a persistent Server-Sent Events (SSE) stream for user-level unread counters, inbox badges, and new conversation alerts. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Success Response**| `200 OK` `Content-Type: text/event-stream` |
| **Source Files** | `src/modules/messaging/messaging.controller.js`, `src/services/MessagingService.js`, `src/infrastructure/realtime/sseManager.js` |
| **Tests** | `tests/part12-sse-realtime.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### 14.4 Content Moderation & Abuse Reporting APIs (API-MOD-01 to API-MOD-02 & Queue)

#### API-MOD-01: Submit Content Report

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-MOD-01` |
| **Module** | `MOD-12` |
| **API Name** | Submit Content Abuse Report |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/moderation/reports` |
| **Purpose** | Submits report for offensive, fraudulent, or counterfeit content (`SOCIAL_POST`, `POST_COMMENT`, `PRODUCT_REVIEW`, `CONVERSATION_MESSAGE`, etc.). Verifies target existence. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Request Body** | `{"targetType": "SOCIAL_POST", "targetId": "uuid", "reasonCategory": "SPAM", "details": "Selling unauthorized replicas."}` |
| **Success Response**| `201 Created` `{"success": true, "data": {"id": "uuid", "status": "PENDING"}}` |
| **Source Files** | `src/modules/moderation/moderation.controller.js`, `src/services/ModerationService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### API-MOD-02: Execute Moderation Action

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-MOD-02` |
| **Module** | `MOD-12` |
| **API Name** | Take Administrative Moderation Action |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/moderation/actions` |
| **Purpose** | Executes moderation action (`CONTENT_REMOVED`, `CONTENT_HIDDEN`, `WARNING_ISSUED`, `DISMISSED`) on reported content. Updates target visibility flags and logs immutable audit record in `moderation_actions`. |
| **Authentication**| Bearer JWT (`CORE_ADMIN`, `DISTRICT_ADMIN`, `ADMIN`) |
| **Request Body** | `{"targetType": "SOCIAL_POST", "targetId": "uuid", "actionType": "CONTENT_REMOVED", "actionNotes": "Verified scam attempt.", "reportId": "uuid?"}` |
| **Success Response**| `200 OK` `{"success": true, "data": {"action": {"id": "uuid", "actionType": "CONTENT_REMOVED"}}}` |
| **Source Files** | `src/modules/moderation/moderation.controller.js`, `src/services/ModerationService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

#### Moderation Queue Discovery: Retrieve Moderation Queue

| Field | Required Information |
| :--- | :--- |
| **API ID** | Discovery Query (Admin Queue) |
| **Module** | `MOD-12` |
| **API Name** | Retrieve Pending Abuse Reports Queue |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/moderation/reports` |
| **Purpose** | Retrieves paginated moderation queue filtered by status (`PENDING`, `ACTION_TAKEN`, `DISMISSED`) and target type for admin review. |
| **Authentication**| Bearer JWT (`CORE_ADMIN`, `DISTRICT_ADMIN`, `ADMIN`) |
| **Query Parameters**| `status`, `targetType`, `skip`, `take` |
| **Success Response**| `200 OK` `{"success": true, "data": {"reports": [...]}}` |
| **Source Files** | `src/modules/moderation/moderation.controller.js`, `src/services/ModerationService.js`, `src/repositories/SocialCommunityRepository.js` |
| **Tests** | `tests/part12-social-feed-reviews-messaging.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |



---

## 15. Module 13: Notifications, Outbox & System Ops APIs (MOD-13)

### API-NOT-01: List User In-App Notifications

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-01` |
| **Module** | `MOD-13` (Notifications, Outbox & System Ops) |
| **API Name** | List User Notifications |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/notifications` |
| **Purpose** | Retrieves paginated in-app notifications strictly scoped to the authenticated user. Supports cursor pagination (`cursor`, `limit`) and an `unreadOnly` filter. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Query Parameters**| `unreadOnly` (boolean, optional), `notificationType` (string, optional), `cursor` (UUID, optional), `limit` (int, default 20, max 100) |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "notifications": [\n      {\n        "id": "uuid",\n        "notificationType": "ORDER_CONFIRMED",\n        "title": "Order Confirmed",\n        "body": "Your order #1001 has been confirmed",\n        "isRead": false,\n        "createdAt": "2026-11-04T00:00:00.000Z"\n      }\n    ],\n    "nextCursor": "uuid",\n    "hasMore": false\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized` |
| **Source Files** | `src/modules/notifications/notifications.routes.js`<br>`src/modules/notifications/notifications.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-02: Get Authoritative Unread Notification Badge Count

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-02` |
| **Module** | `MOD-13` |
| **API Name** | Get Unread Notification Count |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/notifications/unread-count` |
| **Purpose** | Returns authoritative real-time count of unread notifications for badge rendering without cross-tenant/user leakage. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "unreadCount": 3\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized` |
| **Source Files** | `src/modules/notifications/notifications.routes.js`<br>`src/modules/notifications/notifications.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-03: Mark Single Notification as Read

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-03` |
| **Module** | `MOD-13` |
| **API Name** | Mark Notification as Read |
| **HTTP Method** | `PATCH` |
| **Endpoint URL** | `/api/v1/notifications/:id/read` |
| **Purpose** | Marks a single notification as read. Enforces strict recipient ownership guard (`404 Not Found` if notification does not exist or belongs to another user). |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Path Parameters**| `id` (UUID of the notification) |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "notification": {\n      "id": "uuid",\n      "isRead": true,\n      "readAt": "2026-11-04T00:00:00.000Z"\n    }\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized`<br>`404 Not Found` |
| **Source Files** | `src/modules/notifications/notifications.routes.js`<br>`src/modules/notifications/notifications.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-04: Mark All User Notifications as Read

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-04` |
| **Module** | `MOD-13` |
| **API Name** | Mark All Notifications Read |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/notifications/read-all` |
| **Purpose** | Atomically marks all unread notifications for the calling user as read. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "markedCount": 5\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized` |
| **Source Files** | `src/modules/notifications/notifications.routes.js`<br>`src/modules/notifications/notifications.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-05: Dismiss Single Notification

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-05` |
| **Module** | `MOD-13` |
| **API Name** | Dismiss Notification |
| **HTTP Method** | `DELETE` |
| **Endpoint URL** | `/api/v1/notifications/:id` |
| **Purpose** | Deletes an in-app notification from the user's notification list while preserving transactional outbox events and business transaction integrity. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Path Parameters**| `id` (UUID of the notification) |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "deleted": true,\n    "id": "uuid"\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized`<br>`404 Not Found` |
| **Source Files** | `src/modules/notifications/notifications.routes.js`<br>`src/modules/notifications/notifications.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-06: Get User Notification Channel & Category Preferences

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-06` |
| **Module** | `MOD-13` |
| **API Name** | Get Notification Preferences |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/notifications/preferences` |
| **Purpose** | Returns full matrix of delivery channels (`IN_APP`, `EMAIL`, `SMS`, `PUSH`) and product categories (`ORDERS`, `DELIVERIES`, `BOOKINGS`, `PAYMENTS`, `MARKETING`, `ACCOUNT`), synthesizing default `isEnabled: true` for any unconfigured pair. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "preferences": [\n      { "channel": "EMAIL", "category": "ORDERS", "isEnabled": true }\n    ]\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized` |
| **Source Files** | `src/modules/notifications/notifications.routes.js`<br>`src/modules/notifications/notifications.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-07: Update User Notification Preferences

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-07` |
| **Module** | `MOD-13` |
| **API Name** | Update Notification Preferences |
| **HTTP Method** | `PUT` |
| **Endpoint URL** | `/api/v1/notifications/preferences` |
| **Purpose** | Updates channel/category delivery preferences. **Critical Alert Invariant**: Server-side validation rejects any attempt to disable `ACCOUNT` alerts on essential channels (`EMAIL`, `IN_APP`) with `400 Bad Request`. |
| **Authentication**| Bearer JWT (Authenticated User) |
| **Request Body** | ```json<br>{\n  "preferences": [\n    { "channel": "EMAIL", "category": "MARKETING", "isEnabled": false }\n  ]\n}<br>``` |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "preferences": [...]\n  }\n}<br>``` |
| **Error Responses**| `400 Bad Request` (Critical security alert modification rejected)<br>`401 Unauthorized` |
| **Source Files** | `src/modules/notifications/notifications.routes.js`<br>`src/modules/notifications/notifications.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-08: Concurrently Claim Pending Outbox Events

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-08` |
| **Module** | `MOD-13` |
| **API Name** | Claim Outbox Events (Worker) |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/outbox/claim` |
| **Purpose** | Atomically claims a batch of pending transactional outbox events using PostgreSQL `FOR UPDATE SKIP LOCKED`. Enforces machine authentication via `x-worker-secret` or `CORE_ADMIN` role. |
| **Authentication**| `x-worker-secret` header or Bearer JWT (`CORE_ADMIN`) |
| **Request Body** | `{"batchSize": 10, "workerId": "worker-prod-1"}` |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "events": [\n      {\n        "id": "uuid",\n        "aggregateType": "ORDER",\n        "eventType": "ORDER_PLACED",\n        "status": "PROCESSING",\n        "claimedBy": "worker-prod-1"\n      }\n    ]\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized` |
| **Source Files** | `src/modules/notifications/outbox.routes.js`<br>`src/modules/notifications/outbox.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-09: Acknowledge Outbox Event Completion

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-09` |
| **Module** | `MOD-13` |
| **API Name** | Complete Outbox Event |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/outbox/:id/complete` |
| **Purpose** | Transitions claimed outbox event to `PUBLISHED` status, records `processed_at`, and clears worker claim locks. |
| **Authentication**| `x-worker-secret` header or Bearer JWT (`CORE_ADMIN`) |
| **Path Parameters**| `id` (UUID of the outbox event) |
| **Request Body** | `{"workerId": "worker-prod-1"}` |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "event": {\n      "id": "uuid",\n      "status": "PUBLISHED",\n      "processedAt": "2026-11-04T00:00:00.000Z"\n    }\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized`<br>`404 Not Found` |
| **Source Files** | `src/modules/notifications/outbox.routes.js`<br>`src/modules/notifications/outbox.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-10: Record Outbox Event Failure & Schedule Retry

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-10` |
| **Module** | `MOD-13` |
| **API Name** | Record Outbox Event Failure |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/outbox/:id/fail` |
| **Purpose** | Records delivery error. Increments `attempt_count` and computes exponential backoff retry timestamp ($delay \times 2^{attempts}$). If `attempt_count >= max_attempts` (5), transitions event to `DEAD_LETTER`. |
| **Authentication**| `x-worker-secret` header or Bearer JWT (`CORE_ADMIN`) |
| **Path Parameters**| `id` (UUID of the outbox event) |
| **Request Body** | `{"errorMessage": "SMTP timeout", "retryDelaySeconds": 10, "workerId": "worker-prod-1"}` |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "event": {\n      "id": "uuid",\n      "status": "FAILED",\n      "attemptCount": 1,\n      "nextRetryAt": "2026-11-04T00:00:20.000Z",\n      "lastError": "SMTP timeout"\n    }\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized`<br>`404 Not Found` |
| **Source Files** | `src/modules/notifications/outbox.routes.js`<br>`src/modules/notifications/outbox.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-11: Outbox Queue Operational Metrics

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-11` |
| **Module** | `MOD-13` |
| **API Name** | Get Outbox Metrics (Ops) |
| **HTTP Method** | `GET` |
| **Endpoint URL** | `/api/v1/system/outbox/metrics` |
| **Purpose** | System operational diagnostics endpoint reporting outbox queue breakdown by status (`PENDING`, `PROCESSING`, `PUBLISHED`, `FAILED`, `DEAD_LETTER`), oldest pending event lag, and active worker claims. |
| **Authentication**| Bearer JWT (`CORE_ADMIN` only) |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "metrics": {\n      "counts": {\n        "PENDING": 12,\n        "PROCESSING": 2,\n        "PUBLISHED": 1540,\n        "FAILED": 1,\n        "DEAD_LETTER": 0\n      },\n      "oldestPendingLagSeconds": 14,\n      "timestamp": "2026-11-04T00:00:00.000Z"\n    }\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized`<br>`403 Forbidden` |
| **Source Files** | `src/modules/notifications/outbox.routes.js`<br>`src/modules/notifications/outbox.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

---

### API-NOT-12: Safely Replay Dead-Letter Events

| Field | Required Information |
| :--- | :--- |
| **API ID** | `API-NOT-12` |
| **Module** | `MOD-13` |
| **API Name** | Replay Dead-Letter Events |
| **HTTP Method** | `POST` |
| **Endpoint URL** | `/api/v1/system/outbox/replay` |
| **Purpose** | Resets `DEAD_LETTER` events back to `PENDING` status with `attempt_count = 0` and immediate `next_retry_at`, allowing background workers to safely re-attempt dispatch. Supports specific IDs or bulk limit. |
| **Authentication**| Bearer JWT (`CORE_ADMIN` only) |
| **Request Body** | `{"eventIds": ["uuid"], "limit": 50}` |
| **Success Response**| `200 OK`<br>```json<br>{\n  "status": "success",\n  "data": {\n    "replayedCount": 1\n  }\n}<br>``` |
| **Error Responses**| `401 Unauthorized`<br>`403 Forbidden` |
| **Source Files** | `src/modules/notifications/outbox.routes.js`<br>`src/modules/notifications/outbox.controller.js`<br>`src/repositories/NotificationOutboxRepository.js` |
| **Tests** | `tests/part13-notifications-outbox-system-ops.test.js` |
| **Status** | `IMPLEMENTED (TESTED)` |

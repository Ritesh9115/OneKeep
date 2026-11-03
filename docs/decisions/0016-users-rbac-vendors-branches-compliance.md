# ADR 0016: Users, Platform RBAC, Vendor Lifecycle, Branch Governance & Compliance

## Status
Approved

## Context
ONE KEEP operates as a multi-tenant unified commerce, vertical service discovery, and local operational monolith. Following Part 1 (database foundation, least-privilege `onekeep_app` role, PostGIS discovery, and RLS) and Part 2 (Supabase authentication, multi-device sessions, TOTP MFA, and address privacy), Part 3 establishes the core identity, administrative hierarchy, vendor business onboarding, physical branch scheduling, and regulatory compliance domains.

Key challenges addressed:
1. **Canonical Identity vs. Role Separation**: A single user identity must cleanly act as a consumer and, upon verification, as an entrepreneur/vendor owner or branch staff member without duplicated accounts.
2. **Progressive Vendor Onboarding & Transaction Gating**: Vendors must register in stages (`DRAFT` -> `PENDING_VERIFICATION` -> `ACTION_REQUIRED` / `ACTIVE`). Unverified or draft vendors must be strictly prevented by both business logic and transaction gating from publishing listings, processing checkout transactions, or receiving payouts.
3. **Staff Invitation Security**: Invitations to manage or operate vendor branches must use secure, single-use, expiring cryptographic tokens where plaintext tokens are never stored in the database.
4. **Physical Branch Scheduling & Overlap Prevention**: Physical stores operate complex shifts (e.g. split shifts). Intervals must enforce `day_of_week` validity, `open_time < close_time`, zero overlapping intervals on identical days, and IANA timezone validation (`Asia/Kolkata`).
5. **Customer Address Privacy on Non-Pickup Branches**: For ghost kitchens, dark stores, and delivery-only distribution centers (`is_pickup_enabled = false`), exact physical street address lines (`address_line1`, `address_line2`) must be masked in public customer browse views.
6. **Statutory Business Document Compliance & Audit**: Strict format validation for Indian statutory identifiers (GSTIN: 15-char regex, PAN: 10-char regex, FSSAI: 14-digit regex) and immutable security audit logging (`security_audit_logs`).

---

## Architectural Decisions

### 1. Progressive Vendor Onboarding & Lifecycle State Machine
Vendors transition through an explicit state machine:
```
DRAFT (Owner Registration)
   │
   ▼
PENDING_VERIFICATION (Business details + Compliance Documents submitted)
   │
   ├──▶ ACTION_REQUIRED (Admin identifies defects; resubmits to PENDING_VERIFICATION)
   ├──▶ REJECTED (Terminal / reapplication required)
   │
   ▼
ACTIVE (Approved & Verified; listings visible, orders accepted)
   │
   ├──▶ PAUSED (Temporary self-pause)
   ├──▶ SUSPENDED (Administrative enforcement)
   └──▶ TERMINATED (Irreversible business closure)
```
- **Transaction Gating**: Any attempt to transition a vendor status to `ACTIVE` without `is_verified = true` or `verification_status IN ('VERIFIED', 'NOT_REQUIRED')` throws `403 FORBIDDEN` immediately at the database transaction layer.

### 2. Platform RBAC & Least-Privilege Administration
- **`CORE_ADMIN`**: Global nationwide oversight. Privileged operations (role assignment, user suspension, compliance review, ownership transfer) mandate TOTP MFA assurance (`aal2`).
- **`DISTRICT_ADMIN`**: Strictly bound to assigned `district_jurisdiction_code` (FK to `platform_districts`). Cannot inspect or manage branches, orders, or vendors outside their district.
- **`CUSTOMER_CARE`** & **`FINANCE_ADMIN`**: Fine-grained operational roles without privilege escalation capabilities.
- **Role Changes**: Take effect immediately on subsequent requests without requiring token re-issuance.

### 3. Staff Invitations & Multi-Tenant Scope Parity
- **Cryptographic Single-Use Invitations**: Staff invitations generate a 32-byte cryptographic random token. Only the SHA-256 hash (`invitation_token_hash`) is stored in `vendor_memberships`, expiring after 7 days (`invitation_expires_at`).
- **Token Invalidation**: Consuming an invitation clears the token hash and binds the membership to the accepting user's ID. Tokens cannot be reused.
- **Cross-Tenant Prevention**: Branch scope assignments (`vendor_member_branch_scopes`) verify that both the membership and the branch share the exact same `vendor_id`. Cross-tenant assignments throw a database transaction rollback.
- **Sole Owner Protection**: The sole business owner (`VENDOR_OWNER`) cannot be deleted or revoked. Ownership must first be transferred via `transferVendorOwnership` with owner MFA.

### 4. Branch Scheduling & Overlap Prevention
- **IANA Timezone**: Every branch validates its `timezone` using `Intl.DateTimeFormat(undefined, { timeZone })`, defaulting to `Asia/Kolkata`. Invalid timezone strings are rejected.
- **Operating Hours Invariant**: Daily intervals must have `day_of_week` between 0 (Sunday) and 6 (Saturday), `open_time < close_time`, and zero overlapping intervals for the same day.
- **Temporary Closures**: Managed via `branch_temporary_closures` with validated `start_time < end_time` and audit metadata.

### 5. Regulatory Compliance & Indian Identifiers
- **Format Validation**:
  - `GSTIN`: `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$` (15 characters)
  - `PAN`: `^[A-Z]{5}[0-9]{4}[A-Z]{1}$` (10 characters)
  - `FSSAI`: `^[0-9]{14}$` (14 digits)
- **Immutable Security Audit**:
  - Table: `security_audit_logs`.
  - Grants: `onekeep_app` has `INSERT` and `SELECT` (Core Admin only). `UPDATE` and `DELETE` permissions are strictly revoked.
  - Defense-in-depth: Database trigger `trg_prevent_security_audit_log_mutation` raises `RESTRICT_VIOLATION` if any UPDATE or DELETE is attempted, even from privileged connections.

### 6. Part 3 Final Acceptance Security Closures & Invariants

#### A. Database RLS Split for Compliance Evidence, Rules & Audit Records
- **`vendor_compliance_documents`**:
  - `vcd_select`: Own vendor members, Core Admin, or District Admin within their jurisdiction. Strictly zero public customer access (`qual = 0`).
  - `vcd_insert`: Own vendor members submitting documents with initial status `SUBMITTED`, or Core Admin.
  - `vcd_update`: Restricted strictly to `CORE_ADMIN` for adjudication (`VERIFIED`, `REJECTED`, `ACTION_REQUIRED`). Vendors cannot self-approve evidence.
  - `vcd_delete`: Restricted strictly to `CORE_ADMIN`.
- **`compliance_rules`**:
  - `compliance_rules_read`: Active rules visible to all authenticated roles; proposed rules visible to Core Admin and proposing District Admin.
  - `compliance_rules_district_propose`: District Admins can propose rules with `status = 'PROPOSED'` and `is_active = false`. District Admins cannot self-approve or activate rules.
  - `compliance_rules_admin_modify`: Core Admin only for approval, modification, and activation.
- **`security_audit_logs`**:
  - `sal_insert`: All authenticated identities can append audit trail records.
  - `sal_select`: Strictly restricted to `CORE_ADMIN` with AAL2 MFA assurance.
  - Mutation: `UPDATE` and `DELETE` denied at SQL grant level and blocked by trigger `trg_prevent_security_audit_log_mutation`.

#### B. Authoritative Compliance Eligibility Evaluator
- **Stale Bypass Elimination**: Stale boolean bypasses (`isVerified = true` or hardcoded `NOT_REQUIRED`) have been completely removed.
- **Statutory Vertical Invariants**:
  - Food & Restaurants: Mandatory `FSSAI` / `FSSAI_LICENSE`.
  - Healthcare & Pharmacy: Mandatory `DRUG_LICENSE`.
  - Commercial Retail: Mandatory `GSTIN_CERTIFICATE` / `PAN_CARD`.
- **Document Expiration**: Active documents with `expires_at <= now()` immediately fail compliance with `EXPIRED` status.
- **Account Health Invariant**: Suspended, rejected, closed, or terminated vendors, or vendors with inactive/suspended owners, are immediately disqualified from activation.
- **Rule Governance**: `NOT_REQUIRED` can never be self-assigned; it is only produced when the platform compliance matrix mandates zero statutory documents for a vendor's specific category and business type.

#### C. Compliance Matrix Governance & Material Re-evaluation
- Proposing rules: District Admin or Core Admin via `/api/v1/compliance/rules/propose`.
- Approving rules: Core Admin with AAL2 TOTP MFA via `/api/v1/compliance/rules/:ruleId/approve`.
- Re-evaluation: Approving or activating a rule automatically increments the rule version and initiates batch re-evaluation of all affected active vendors. Any vendor failing the updated requirements is transitioned to `ACTION_REQUIRED`.

#### D. Concurrency-Safe Operating Hours & Overnight Shifts
- **Row-Level Locking**: Schedule mutations lock the parent branch row via `SELECT id FROM vendor_branches WHERE id = $1::uuid FOR UPDATE`.
- **Database Trigger Overlap Prevention**: Trigger `trg_check_branch_operating_hours_no_overlap` on `branch_operating_hours` enforces `open_time < close_time` and raises `EXCLUSION_VIOLATION` on any overlapping interval for the same branch and day of week.
- **Overnight Shifts Partitioning**: Hours spanning midnight (e.g., 20:00 Monday to 04:00 Tuesday) are cleanly partitioned across midnight (`00:00:00`) into two contiguous non-overlapping intervals:
  - Day N: `20:00:00` to `23:59:59`
  - Day (N+1)%7: `00:00:00` to `04:00:00`
  This is handled automatically via `VendorRepository.splitOvernightInterval`.

#### E. Two-Party Bilateral Ownership Transfer Handshake
- **Anti-Hijacking Protocol**: Eliminates single-party unilateral ownership reassignment.
- **Step 1 (Initiate)**: Current business owner authenticates with TOTP MFA (`aal2`), requests transfer to recipient user ID, generating a 32-byte cryptographic random token. Only the SHA-256 hash is saved in `vendor.pending_ownership_transfer` with a 48-hour expiration.
- **Step 2 (Accept)**: Proposed recipient authenticates with TOTP MFA (`aal2`) and presents the secret transfer token. The system verifies the token hash and TTL, demotes the prior owner to `VENDOR_MANAGER`, promotes the recipient to `VENDOR_OWNER`, clears `pending_ownership_transfer`, and logs an immutable audit event.

---

## Consequences & Verification
- Zero regression across all Part 1 foundation tests (112 / 112 PASS).
- Zero regression across all Part 2 authentication, session, and RLS tests (39 / 39 PASS).
- 40 dedicated Part 3 unit, domain, and HTTP integration tests passing with 0 failures (40 / 40 PASS).
- 30 real Supabase PostgreSQL integration tests passing with 0 failures (30 / 30 PASS).
- 29 live PostgreSQL database runtime security and RLS tests passing with 0 failures (29 / 29 PASS).
- Combined verification count: **250 PASS, 0 FAIL** across all test suites.


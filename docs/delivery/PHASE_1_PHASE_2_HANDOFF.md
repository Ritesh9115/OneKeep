# WYNKIE Smart Delivery — Phase 1 to Phase 2 Handoff & Implementation Plan

**Target Phase:** **Phase 2 — Delivery Partner Application, KYC, Admin Approval, Security Hardening & Activation**  
**Baseline Commit:** `9d37de2bcd0e1f9cb43544cc50b39a718b68c0a4` (`main`)

---

## 1. Phase 2 Scope & Objectives

Phase 2 builds the complete, production-safe **Delivery Partner Onboarding, KYC Verification, Admin Approval, and Strict Activation Gate** on top of WYNKIE's canonical User identity (`partner.wynkie.in` + `wynkie.in` CTA + `admin.wynkie.in`), while closing Phase 1 critical security defects in `delivery` endpoints.

*(Do NOT begin Smart Batching, H3 zones, OSRM/OR-Tools, or Cashfree partner payouts yet — those belong to Phases 3 and 4.)*

---

## 2. Existing Models & Services to Reuse (Zero Duplication)

- **Identity & Auth**: `User`, `AuthIdentity`, `AuthSession`, `OtpChallenge`, `PlatformRole`, `UserPlatformRole`, `Employee`, `EmployeeAssignment`, `PlatformRegion`, `PlatformDistrict`, `AuthService`, `SessionService`, `authenticate`, `requireActiveUser`, `requireRole`, `requireMfa`.
- **Media / Private Document Upload**: Existing `MediaAsset`, `MediaRepository`, `MediaService`, `/api/v1/media/*`, Cloudinary signed upload/private URL pattern (already used by Vendor KYC).
- **Notifications & Audit**: `SecurityAuditLog`, `TransactionalOutboxEvent`, `OutboxWorker`, `emailService` (`RESEND_UPDATES_FROM_EMAIL` / `RESEND_OTP_FROM_EMAIL`).
- **Existing Application Model**: Extend `DeliveryPartnerApplication` rather than creating a competing table.

---

## 3. Schema Changes Required (Forward-Only Prisma Migration)

1. **Extend `DeliveryPartnerApplication` (`delivery_partner_applications`)**:
   - Add `dateOfBirth` (`Date`), `addressLine1`, `city`, `postalCode`, `districtId` (optional FK -> `platform_districts`), `vehicleCategory` / `vehicleRegistrationNumber`, `emergencyContactName`, `emergencyContactPhone`.
   - Store PAN / bank verification metadata **never raw full Aadhaar/PAN plaintext** — store masked identifiers (`panLast4`, `bankAccountLast4`, `ifscCode`, `accountHolderName`, `bankVerificationStatus`), agreement acceptance timestamps (`agreementAcceptedAt`, `agreementVersion`), training/quiz completion (`trainingCompletedAt`, `assessmentScore`, `assessmentPassed`), background check status (`backgroundCheckStatus`, `backgroundCheckRef`), and expand lifecycle statuses (`DRAFT`, `SUBMITTED`, `UNDER_REVIEW`, `CHANGES_REQUESTED`, `APPROVED`, `REJECTED`).
2. **Add `DeliveryPartnerProfile` (`delivery_partner_profiles`) — 1:1 with canonical `User`**:
   - Stores operational partner readiness independent of historical applications:
     `userId` (`@unique`), `applicationId`, `employeeId` (optional link to `employees.id`), `primaryDistrictId`, `vehicleCategory` (distinguishes exempt `BICYCLE` / `NONE` / low-speed `EV_TWO_WHEELER` from license/RC/insurance/PUC-required `SCOOTER` / `MOTORCYCLE` / `VAN`), `identityKycVerified`, `vehicleKycVerified`, `bankKycVerified`, `backgroundVerified`, `trainingCompleted`, `agreementSigned`, `activationStatus` (`PENDING_ACTIVATION`, `ACTIVE`, `PAUSED`, `SUSPENDED`, `TERMINATED`), `isAvailable`, `activatedByUserId`, `activatedAt`, `suspendedReason`.
3. **Add `DeliveryPartnerDocument` (`delivery_partner_documents`)**:
   - Private KYC uploads linked to `applicationId` / `partnerProfileId` and `mediaAssetId` (`PROFILE_PHOTO`, `IDENTITY_PROOF`, `ADDRESS_PROOF`, `PAN_CARD`, `BANK_PROOF`, `DRIVING_LICENSE`, `VEHICLE_RC`, `VEHICLE_INSURANCE`, `VEHICLE_PUC`, `RENTAL_AUTHORIZATION`).
   - Document type requirements dynamically enforced server-side based on `vehicleCategory`.
   - Per-document review status (`PENDING`, `VERIFIED`, `REJECTED`, `CHANGES_REQUESTED`), expiry date (`expiresAt`), `reviewedByUserId`, `reviewedAt`, `reviewNotes`.
4. **Synchronize `chk_dt_status` CHECK constraint on `delivery_tasks`**:
   - Expand `chk_dt_status` to allow all existing runtime states (`PENDING_ASSIGNMENT`, `ASSIGNED`, `DRIVER_ACCEPTED`, `ACCEPTED`, `ARRIVED_AT_STORE`, `AT_PICKUP`, `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `HANDOVER_VERIFIED_PAYMENT_PENDING`, `DELIVERED`, `FAILED`, `EXCEPTION`, `RETURNED_TO_BRANCH`, `CANCELLED`).

---

## 4. Required APIs & Activation Gate

### Partner Portal (`partner.wynkie.in` -> `/api/v1/partner-applications/delivery/*` & `/api/v1/delivery/partner/*`)
- `GET /api/v1/partner-applications/delivery/me` — returns canonical partner profile, current application draft/status, checklist completion flags, and per-document statuses (masked identifiers only).
- `PUT /api/v1/partner-applications/delivery/draft` — save multi-step onboarding details (personal, address, vehicle category, PAN/bank, emergency contact, training quiz, agreement acceptance).
- `POST /api/v1/partner-applications/delivery/documents` — attach uploaded private `MediaAsset` to required KYC category.
- `POST /api/v1/partner-applications/delivery/submit` — validates complete checklist for the chosen `vehicleCategory` and transitions application to `SUBMITTED`.
- `POST /api/v1/partner-applications/delivery/training/complete` — submits road-safety & WYNKIE delivery assessment answers and records server-verified score.

### Admin Approval Hierarchy (`admin.wynkie.in` -> `/api/v1/admin/intelligence/delivery/*`)
- Any **one** authorized Admin within scope may review & decide (NOT sequential):
  - `DISTRICT_ADMIN` (for `districtId === actorContext.districtId`),
  - `REGIONAL_ADMIN` (for `district.regionId === actorContext.regionId`),
  - `CORE_ADMIN` (global).
- Require AAL2 MFA (`requireMfa`) for final approval, rejection, document verification, and partner suspension.
- Use optimistic/atomic status checks inside `$transaction` + `SecurityAuditLog` to handle concurrent admin reviews safely.
- **Critical Activation Provisioning on `APPROVE`**:
  1. Verify all 7 gate conditions (`identityKycVerified`, `vehicleKycVerified` per vehicle rules, non-expired required docs, `backgroundVerified`, `trainingCompleted`, `agreementSigned`, `districtId` assigned).
  2. Transactionally upsert `DeliveryPartnerProfile` (`activationStatus = 'ACTIVE'`), link/create `Employee` (`DELIVERY_PARTNER`) + `EmployeeAssignment`, and grant `DELIVERY_PARTNER` / `DELIVERY_AGENT` in `UserPlatformRole`.

### Security Hardening Status (Completed in Phase 1.1 vs Remaining in Phase 2)
- **Completed in Phase 1.1:**
  - `GET/POST /api/v1/delivery/rider/availability` protected by `DELIVERY_PARTNER` / `DELIVERY_AGENT` / `RIDER` role + strict self-only ownership + active eligibility checks (`DeliveryService._assertPartnerEligible` + `partnerEligibility.js`).
  - `/verify-otp`, `/pod-qr`, `/pod-verify`, and `/complete` hardened as strictly **assigned Delivery Partner** operations (Vendor and Admin callers rejected `403` across `delivery.routes.js`, `delivery.controller.js`, and `DeliveryService.js`); Cashfree webhook settlement (`PaymentRepository.recordSuborderPaymentSuccess`) settles `paymentStatus = 'PAID'` without advancing active `DeliveryTask` or partner-dispatched `VendorOrder` to `DELIVERED`.
  - Hardcoded fallback OTP secret removed (`DELIVERY_OTP_SECRET >= 32` enforced in `DeliveryService` + `env.js`).
  - `PATCH /api/v1/delivery/tasks/:id/status` blocked from setting `DELIVERED` / `HANDOVER_VERIFIED_PAYMENT_PENDING`; dedicated `/pod-verify` and `/complete` endpoints + `$transaction` finalization implemented; atomic single-use OTP consumption + concurrent lock added.
  - `OtpModal.jsx` (`123456` / `task.otp` removed), `DigitalPodQrModal.jsx` (real `generatePodQr` + `verifyPodPayment`), and `TaskCard.jsx` / `OrderService.getCustomerOrderById` phone masking implemented.
  - Forward-only `20261213160000_delivery_task_status_constraint_sync` migration SQL created (**CI verification required**).
- **Remaining for Phase 2:**
  - Provision `DeliveryPartnerProfile` + `DeliveryPartnerDocument` + dynamic vehicle-based KYC & training workflow (`SUBMITTED -> APPROVED`), granting `Employee` + `UserPlatformRole` (`DELIVERY_PARTNER`) atomically on approval and gating availability/assignment strictly on `activationStatus === 'ACTIVE'`.
  - Cut canonical CORS, SSO (`DELIVERY_PORTAL_URL`), `delivery.routes.js`, and Marketing CTAs over from `delivery.wynkie.in` / `shop.wynkie.in/settings?section=partner` to `https://partner.wynkie.in`.
  - Align `delivery/` UI branding with official `Logo.jsx`, `favicon.svg`, and `#121212`/`#1C1C1C`/`#262626` palette tokens, and verify `chk_dt_status` against live disposable PostgreSQL in CI.

---

## 5. Phase 2 Test Strategy & Prerequisites

- **Unit & Security Integration Tests (Mock + Disposable PG)**:
  - IDOR rejection on `/rider/availability` for customer/vendor/unapproved partner users.
  - Non-motorized (`BICYCLE` / `NONE`) vs motorized (`MOTORCYCLE` / `SCOOTER` / `VAN`) dynamic KYC validation.
  - Full 7-condition activation gate enforcement (partially verified / paused / suspended partner rejected from assignment & task feed).
  - Single-admin geographic-scope approval (`DISTRICT_ADMIN` out-of-district blocked, in-district succeeds; `REGIONAL_ADMIN` in-region succeeds; concurrent review lock safe).
  - Real PostgreSQL test verifying `chk_dt_status` accepts `ACCEPTED`, `OUT_FOR_DELIVERY`, `HANDOVER_VERIFIED_PAYMENT_PENDING`, `FAILED`, `CANCELLED`, `DELIVERED`.
- **Environment Prerequisites**: Set `DELIVERY_OTP_SECRET` and `DELIVERY_PORTAL_URL=https://partner.wynkie.in` (and update `CORS_ALLOWED_ORIGINS` + Supabase Redirect URLs when deploying Partner portal preview/prod).
- **Known Blocker to Flag**: `marketing/` `three@0.185.1` missing in local `node_modules` should be resolved (`npm ci` / `npm install`) before modifying Marketing CTAs in Phase 2.

---

## 6. Canonical Partner vs Employee Identity Architecture (Finalized Contract)

1. **Relationship between `User`, `Employee`, `DeliveryPartnerApplication`, `DeliveryPartnerProfile`, and `UserPlatformRole`:**
   - **`User` (`users`)** is the single canonical person identity across Shop, Vendor, Admin, and Delivery (`id` UUID, linked to Supabase Auth via `AuthIdentity`). Note: `User` has **no `role` column** in PostgreSQL; portal/workforce roles live in **`UserPlatformRole` (`user_platform_roles`) -> `PlatformRole` (`platform_roles`)**.
   - **`Employee` (`employees`)** is the HR/workforce identity record (`1:1` with `User` via `userId`, holding `employeeId` in the 5-digit `DELIVERY_FLEET` range and `primaryRole`), created by Admin hiring/provisioning.
   - **`DeliveryPartnerApplication` (`delivery_partner_applications`)** tracks an individual onboarding submission and KYC review packet (`DRAFT -> SUBMITTED -> UNDER_REVIEW -> CHANGES_REQUESTED | APPROVED | REJECTED`).
   - **`DeliveryPartnerProfile` (`delivery_partner_profiles`, Phase 2)** is the operational fleet eligibility and telemetry profile (`1:1` with `User`), tracking KYC verification gates, `activationStatus`, vehicle category/compliance, and `isAvailable`.
2. **Are Admin-hired Delivery Partners and public `wynkie.in` applicants represented in the same canonical User model?**
   - **Yes.** Both flows must resolve/attach to one canonical `User` (via `AuthIdentity`), preserving Shop/Customer history without creating duplicate `User` accounts.
3. **Should every active Delivery Partner have an `Employee` record?**
   - **Yes, for unified workforce ID/governance**, an approved/activated Delivery Partner is linked to an `Employee` (`DELIVERY_FLEET`, `primaryRole: DELIVERY_PARTNER`) + `EmployeeAssignment` + `UserPlatformRole` (`DELIVERY_PARTNER`), **only upon final Phase 2 activation** — or if pre-hired as `Employee`, dispatch eligibility still remains blocked until `DeliveryPartnerProfile` passes all KYC gates.
4. **Can a normal `User` without `DeliveryPartnerProfile` ever receive delivery tasks?**
   - **No (strictly forbidden).** `assertStrictPartnerKycEligibility` (`backend/src/modules/delivery/partnerEligibility.js`) fails closed (`403`) whenever `DeliveryPartnerProfile` is missing (including during Phase 1.1 before Phase 2 provisions the table).
5. **What happens if an Admin hires a `DELIVERY_PARTNER` Employee before KYC documents are completed?**
   - The `Employee` record may exist in HR (`ACTIVE` or `ONBOARDING`), but `DeliveryService._assertPartnerEligible` and `DeliveryTaskRepository.assignRider` reject availability toggles and manual/automatic task assignment (`403`) until Phase 2 `DeliveryPartnerProfile` exists with all 7 verification gates satisfied.
6. **What happens when an Admin approves a `DeliveryPartnerApplication` in Phase 1.1?**
   - `AdminDeliveryControlRepository.reviewDeliveryApplication` transitions the application status (`SUBMITTED`/`UNDER_REVIEW` -> `APPROVED`), requires explicit district scope + audit log, does **not** create duplicate `User` rows, and does **not** auto-grant dispatch or availability eligibility.
7. **When can a Delivery Partner mark themselves available (`isAvailable`) and receive orders?**
   - Strictly when **all** Phase 2 activation gates pass: `DeliveryPartnerProfile.activationStatus === 'ACTIVE'`, `identityKycVerified === true`, `vehicleKycVerified === true` (per vehicle category rules), `documentsVerified === true`, `backgroundVerified === true`, `trainingCompleted === true`, `agreementSigned === true`, and required `DeliveryPartnerDocument` records are `VERIFIED` and non-expired.
8. **How is suspension / termination enforced across Employee and DeliveryPartnerProfile?**
   - `assertStrictPartnerKycEligibility` requires **both** `Employee.status === 'ACTIVE'` (if an `Employee` record exists, any `SUSPENDED`/`TERMINATED`/`INACTIVE` status blocks immediately) **and** `DeliveryPartnerProfile.activationStatus === 'ACTIVE'`.
9. **Which roles can access Delivery Partner operational endpoints (`verify-otp`, `pod-qr`, `pod-verify`, `complete`, `availability`)?**
   - Strictly the assigned **`DELIVERY_PARTNER` / `DELIVERY_AGENT` / `RIDER`** actor (verified via `UserPlatformRole` in PG and `req.user`). **Vendor** (`VENDOR_OWNER`, `VENDOR_STAFF`) and **Admin** (`CORE_ADMIN`, `REGIONAL_ADMIN`, `DISTRICT_ADMIN`) accounts are strictly rejected (`403 FORBIDDEN`) from Delivery Partner OTP/POD/completion and rider availability mutations.

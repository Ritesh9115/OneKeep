# ONE KEEP — Part 1 Detailed Data Dictionary

This document provides the complete, column-by-column data dictionary for all 38 implemented Part 1 tables in the ONE KEEP database.

---

# Domain 1: Identity, Authentication & User Management

### 1. `users`
Core user account identity. Central identity record across customer and vendor personnel.
- **Physical Table**: `users` | **Prisma Model**: `User`

| Column Name | Prisma Field | Type & Precision | Nullable | Default / Generation | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | Clustered PK b-tree index | Internal ID | Unique user ID (`"a1b2c3d4-..."`) |
| `phone_number` | `phoneNumber` | `VARCHAR(20)` | Yes | None | Unique constraint | Unique b-tree index (Login lookup) | PII / Sensitive | Normalized E.164 phone (`"+919876543210"`) |
| `phone_verified_at` | `phoneVerifiedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Timestamp of SMS OTP verification |
| `email` | `email` | `VARCHAR(255)` | Yes | None | Unique constraint | Unique b-tree index (Email login lookup)| PII / Sensitive | Primary contact email (`"user@example.com"`) |
| `email_verified_at` | `emailVerifiedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Timestamp of email verification |
| `display_name` | `displayName` | `VARCHAR(100)` | Yes | None | None | None | Public | Profile name (`"Ritesh Sharma"`) |
| `avatar_media_id` | `avatarMediaId` | `UUID` | Yes | None | FK -> `media_assets(id)` ON DELETE SET NULL | FK index for avatar asset join | Profile | Profile avatar reference |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Index on `(is_active)` | Auditable | Global account active status |
| `is_suspended` | `isSuspended` | `BOOLEAN` | No | `false` | None | Filter index for suspension gate | Security | Administrative ban flag |
| `suspension_reason`| `suspensionReason`| `TEXT` | Yes | None | None | None | Security audit | Reason for account ban (`"TOS violation"`) |
| `last_login_at` | `lastLoginAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Timestamp of most recent auth session |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Account creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Account modification timestamp |

---

### 2. `auth_identities`
External authentication provider mappings (Google OAuth, Phone OTP, Apple ID).
- **Physical Table**: `auth_identities` | **Prisma Model**: `AuthIdentity`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Unique identity mapping ID |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE CASCADE | Index on `user_id` | Identity link | User foreign key |
| `provider` | `provider` | `VARCHAR(30)` | No | None | None | Composite unique `(provider, provider_subject)` | Security | Provider name (`"GOOGLE"`, `"PHONE_OTP"`) |
| `provider_subject` | `providerSubject` | `VARCHAR(255)` | No | None | None | Fast login resolution by provider sub ID | Security | Provider unique ID (e.g. Google sub) |
| `provider_email` | `providerEmail` | `VARCHAR(255)` | Yes | None | None | Optional provider email lookup | PII | Email returned by OAuth provider |
| `last_authenticated_at`|`lastAuthenticatedAt`|`TIMESTAMPTZ`| Yes | None | None | None | Auditable | Last successful login via this provider |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Provider link creation time |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Provider link update time |

---

### 3. `auth_sessions`
Active user sessions and refresh-token hashes.
- **Physical Table**: `auth_sessions` | **Prisma Model**: `AuthSession`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Security | Session unique identifier |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE CASCADE | Index on `user_id` | Security | User owning this session |
| `refresh_token_hash`| `refreshTokenHash`| `VARCHAR(64)` | No | None | Unique constraint | Unique index on token hash lookup | High Security | SHA-256 hash of refresh token |
| `device_fingerprint`|`deviceFingerprint`|`VARCHAR(255)` | Yes | None | None | Index for concurrent device tracking | Auditable | Client browser/device fingerprint |
| `user_agent` | `userAgent` | `TEXT` | Yes | None | None | None | Auditable | HTTP User-Agent string |
| `ip_address` | `ipAddress` | `VARCHAR(45)` | Yes | None | None | None | PII / Auditable | Client IP address (IPv4 or IPv6) |
| `is_revoked` | `isRevoked` | `BOOLEAN` | No | `false` | None | Index on `(is_revoked, expires_at)` | Security | Immediate token revocation flag |
| `revoked_at` | `revokedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Timestamp of session revocation |
| `expires_at` | `expiresAt` | `TIMESTAMPTZ` | No | None | None | Expiration reaper index | Security | Refresh token expiration boundary |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Session issue timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Session heartbeat timestamp |

---

### 4. `otp_challenges`
Cryptographic OTP challenge verifications. Plaintext OTPs are NEVER stored.
- **Physical Table**: `otp_challenges` | **Prisma Model**: `OtpChallenge`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Security | Challenge UUID |
| `phone_number` | `phoneNumber` | `VARCHAR(20)` | No | None | None | Index on `(phone_number, purpose, expires_at)` | PII | Target phone number |
| `otp_code_hash` | `otpCodeHash` | `VARCHAR(255)` | No | None | None | Lookup on verification | High Security | Salted HMAC/Bcrypt hash of OTP |
| `purpose` | `purpose` | `VARCHAR(30)` | No | None | None | Filter by intent (`LOGIN`, `VERIFY`) | Security | Purpose tag |
| `attempt_count` | `attemptCount` | `INT` | No | `0` | `CHECK (attempt_count <= max_attempts)` | None | Security | Number of incorrect verification tries |
| `max_attempts` | `maxAttempts` | `INT` | No | `5` | `CHECK (max_attempts BETWEEN 1 AND 10)` | None | Security | Hard maximum allowed attempts (3 to 5)|
| `expires_at` | `expiresAt` | `TIMESTAMPTZ` | No | None | None | Index on `expires_at` | Security | Expiration time (typically 5 minutes) |
| `consumed_at` | `consumedAt` | `TIMESTAMPTZ` | Yes | None | None | Index on `consumed_at` | Security | Timestamp when successfully consumed |
| `ip_address` | `ipAddress` | `VARCHAR(45)` | Yes | None | None | Rate-limiting index | Security | Requester IP address |
| `user_agent` | `userAgent` | `TEXT` | Yes | None | None | None | Security | Requester User-Agent |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Dispatch time |

---

### 5. `user_addresses`
Saved customer addresses. Distinct from runtime ephemeral GPS search coordinates.
- **Physical Table**: `user_addresses` | **Prisma Model**: `UserAddress`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Address ID |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE CASCADE | Index on `user_id` | PII | Owner user ID |
| `address_label` | `addressLabel` | `VARCHAR(50)` | No | `'Home'` | None | None | User Pref | Label (`"Home"`, `"Office"`, `"Gym"`) |
| `recipient_name` | `recipientName` | `VARCHAR(100)` | No | None | None | None | PII | Contact name (`"Ritesh Sharma"`) |
| `recipient_phone`|`recipientPhone`| `VARCHAR(20)` | No | None | None | None | PII | Delivery phone (`"+919876543210"`) |
| `address_line1` | `addressLine1` | `VARCHAR(255)` | No | None | None | None | PII | Street address (`"Flat 402, Lotus Apts"`) |
| `address_line2` | `addressLine2` | `VARCHAR(255)` | Yes | None | None | None | PII | Secondary line (`"12th Main Road"`) |
| `landmark` | `landmark` | `VARCHAR(150)` | Yes | None | None | None | PII | Nearby landmark (`"Opposite Metro Station"`)|
| `city` | `city` | `VARCHAR(100)` | No | None | None | City aggregation index | PII | City (`"Bengaluru"`) |
| `state` | `state` | `VARCHAR(100)` | No | None | None | None | PII | State (`"Karnataka"`) |
| `postal_code` | `postalCode` | `VARCHAR(20)` | No | None | None | Index on `postal_code` for delivery zone | PII | Postal code (`"560038"`) |
| `country_code` | `countryCode` | `CHAR(2)` | No | `'IN'` | None | None | Standard | ISO 3166-1 alpha-2 code |
| `latitude` | `latitude` | `DECIMAL(10, 7)`| Yes | None | `CHECK (latitude BETWEEN -90 AND 90)` | None | Spatial | Geocoded latitude (`12.9715987`) |
| `longitude` | `longitude` | `DECIMAL(10, 7)`| Yes | None | `CHECK (longitude BETWEEN -180 AND 180)`| None | Spatial | Geocoded longitude (`77.5945627`) |
| `is_default_delivery`|`isDefaultDelivery`|`BOOLEAN`| No | `false`| None | Index on `(user_id, is_default_delivery)`| Preference | Default delivery address indicator |
| `is_default_billing` |`isDefaultBilling` |`BOOLEAN`| No | `false`| None | None | Preference | Default billing address indicator |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Soft-deletion/active filter index | Auditable | Address active state |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 6. `user_profiles`
Customer preferences and settings, decoupled from authentication tables.
- **Physical Table**: `user_profiles` | **Prisma Model**: `UserProfile`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Profile ID |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE CASCADE | Unique constraint on `user_id` | 1-to-1 link | Unique user profile link |
| `preferred_language`|`preferredLanguage`|`VARCHAR(10)`| No | `'en'` | None | None | Localization | Preferred locale (`"en"`, `"hi"`, `"kn"`) |
| `marketing_opt_in` |`marketingOptIn`| `BOOLEAN` | No | `false`| None | Marketing query index | Compliance | Consent to marketing communications |
| `notification_email`|`notificationEmail`|`BOOLEAN` | No | `true` | None | None | Preference | Email notification enabled flag |
| `notification_sms` |`notificationSms` | `BOOLEAN` | No | `true` | None | None | Preference | SMS notification enabled flag |
| `notification_push`|`notificationPush`| `BOOLEAN` | No | `true` | None | None | Preference | Push notification enabled flag |
| `metadata` | `metadata` | `JSONB` | No | `'{}'` | None | GIN index if queried | Preference | Flexible UI preferences |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Profile creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Profile modification timestamp |

---

# Domain 2: RBAC (Platform & Vendor Roles/Permissions)

### 7. `permissions`
Reference registry of granular permissions, constrained by backend allowlist.
- **Physical Table**: `permissions` | **Prisma Model**: `Permission`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Permission ID |
| `permission_key` | `permissionKey`| `VARCHAR(100)` | No | None | Unique constraint | Unique index on permission key | Security | Key string (`"inventory:stock:adjust"`) |
| `scope_type` | `scopeType` | `VARCHAR(20)` | No | None | `CHECK (scope_type IN ('PLATFORM', 'VENDOR', 'BRANCH'))` | Filter index | Security | Boundary scope (`"BRANCH"`) |
| `module` | `module` | `VARCHAR(50)` | No | None | None | Filter index by module | Architecture | Subsystem (`"INVENTORY"`, `"CATALOG"`) |
| `name` | `name` | `VARCHAR(100)` | No | None | None | None | Display | Readable name (`"Adjust Stock Balances"`) |
| `description` | `description` | `TEXT` | Yes | None | None | None | Display | Functional explanation |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | None | Security | Enablement flag |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 8. `platform_roles`
System-level administrative roles.
- **Physical Table**: `platform_roles` | **Prisma Model**: `PlatformRole`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Role ID |
| `role_code` | `roleCode` | `VARCHAR(50)` | No | None | Unique constraint | Unique index on role code | Security | Code (`"SUPER_ADMIN"`, `"DISTRICT_ADMIN"`)|
| `name` | `name` | `VARCHAR(100)` | No | None | None | None | Display | Display name (`"District Administrator"`) |
| `description` | `description` | `TEXT` | Yes | None | None | None | Display | Role responsibility summary |
| `is_system_role` | `isSystemRole` | `BOOLEAN` | No | `true` | None | None | Security | True if immutable built-in system role |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | None | Security | Active status |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 9. `platform_role_permissions`
Join table binding permissions to platform administrative roles.
- **Physical Table**: `platform_role_permissions` | **Prisma Model**: `PlatformRolePermission`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `role_id` | `roleId` | `UUID` | No | None | FK -> `platform_roles(id)` ON DELETE CASCADE | Composite PK `(role_id, permission_id)` | Security | Target platform role ID |
| `permission_id` | `permissionId` | `UUID` | No | None | FK -> `permissions(id)` ON DELETE RESTRICT | Index on `permission_id` | Security | Granted permission ID |
| `granted_at` | `grantedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Grant timestamp |

---

### 10. `user_platform_roles`
Administrative role assignments to users.
- **Physical Table**: `user_platform_roles` | **Prisma Model**: `UserPlatformRole`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Assignment ID |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE CASCADE | Index on `user_id` | Security | Admin user ID |
| `role_id` | `roleId` | `UUID` | No | None | FK -> `platform_roles(id)` ON DELETE RESTRICT | Index on `role_id` | Security | Assigned platform role ID |
| `district_jurisdiction_code`|`districtJurisdictionCode`|`VARCHAR(50)`| Yes | None | None | Unique `(user_id, role_id, district_jurisdiction_code)`| Security | Geographic boundary for District Admin (`"KA-BLR-SOUTH"`)|
| `granted_by_user_id`|`grantedByUserId`|`UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Security Audit | User who authorized this role grant |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Grant timestamp |

---

### 11. `vendor_roles`
Vendor tenant role definitions (templates and vendor-custom roles).
- **Physical Table**: `vendor_roles` | **Prisma Model**: `VendorRole`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Role ID |
| `vendor_id` | `vendorId` | `UUID` | Yes | None | FK -> `vendors(id)` ON DELETE CASCADE | Index on `vendor_id` (NULL for global templates)| Tenant-scoped | NULL for global templates, UUID for custom |
| `role_code` | `roleCode` | `VARCHAR(50)` | No | None | None | Unique `(vendor_id, role_code)` | Security | Code (`"OWNER"`, `"CASHIER_POS"`, `"MANAGER"`)|
| `name` | `name` | `VARCHAR(100)` | No | None | None | None | Display | Display name (`"Store Manager"`) |
| `description` | `description` | `TEXT` | Yes | None | None | None | Display | Description of duties |
| `is_owner_role` | `isOwnerRole` | `BOOLEAN` | No | `false` | None | Security check on tenant deletion | Security | Immutable owner flag |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | None | Security | Enablement status |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 12. `vendor_role_permissions`
Permissions granted to a vendor role.
- **Physical Table**: `vendor_role_permissions` | **Prisma Model**: `VendorRolePermission`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `vendor_role_id`| `vendorRoleId` | `UUID` | No | None | FK -> `vendor_roles(id)` ON DELETE CASCADE | Composite PK `(vendor_role_id, permission_id)` | Security | Target vendor role ID |
| `permission_id` | `permissionId` | `UUID` | No | None | FK -> `permissions(id)` ON DELETE RESTRICT | Index on `permission_id` | Security | Granted permission ID |
| `granted_at` | `grantedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Grant timestamp |

---

### 13. `vendor_memberships`
Binds a user to a vendor tenant with an assigned vendor role.
- **Physical Table**: `vendor_memberships` | **Prisma Model**: `VendorMembership`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Membership ID |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE CASCADE | Index on `user_id` | Security | Staff user ID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE CASCADE | Unique `(user_id, vendor_id)` | Tenant | Tenant organization ID |
| `vendor_role_id`| `vendorRoleId` | `UUID` | No | None | FK -> `vendor_roles(id)` ON DELETE RESTRICT | Index on `vendor_role_id` | Security | Assigned role |
| `status` | `status` | `VARCHAR(30)` | No | `'INVITED'` | `CHECK (status IN ('INVITED', 'ACTIVE', 'SUSPENDED', 'TERMINATED'))` | Status index | Security | Membership lifecycle state |
| `is_all_branches`|`isAllBranches` | `BOOLEAN` | No | `false` | None | Branch-scope evaluation flag | Security | If true, user has access across all branches |
| `invited_by_user_id`|`invitedByUserId`|`UUID`| Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | User who sent invitation |
| `joined_at` | `joinedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Timestamp invitation accepted |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 14. `vendor_member_branch_scopes`
Explicit branch-level access permissions for vendor staff who do NOT have global branch access.
- **Physical Table**: `vendor_member_branch_scopes` | **Prisma Model**: `VendorMemberBranchScope`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Scope ID |
| `membership_id` | `membershipId` | `UUID` | No | None | FK -> `vendor_memberships(id)` ON DELETE CASCADE | Unique `(membership_id, branch_id)` | Security | Target staff membership |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE; Trigger `trg_check_branch_scope_tenant` enforces tenant parity | Index on `branch_id` | Security | Authorized physical branch ID |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Filter index on active branch scopes | Security | Active state |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Grant timestamp |

---

# Domain 3: Vendors & Branches (Locations, Operating Hours, Geolocation)

### 15. `vendors`
Core vendor business identity (tenant).
- **Physical Table**: `vendors` | **Prisma Model**: `Vendor`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Vendor tenant ID |
| `legal_name` | `legalName` | `VARCHAR(200)` | No | None | None | None | Legal | Registered company name (`"MK Supermarket Pvt Ltd"`)|
| `trade_name` | `tradeName` | `VARCHAR(200)` | No | None | None | Text search index on trade name | Public | Brand display name (`"MK Retail"`)|
| `slug` | `slug` | `VARCHAR(100)` | No | None | Unique constraint | Unique index on URL slug lookup | Public | URL slug (`"mk-retail-indiranagar"`) |
| `business_type` | `businessType` | `VARCHAR(50)` | No | `'RETAIL'` | `CHECK (business_type IN ('RETAIL', 'GROCERY', 'RESTAURANT', 'SERVICES', 'RENTALS', 'HYBRID'))` | Filter index | Commercial | Core business sector |
| `status` | `status` | `VARCHAR(30)` | No | `'DRAFT'` | `CHECK (status IN ('DRAFT', 'PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'TERMINATED'))` | Filter index | Operational | Onboarding/active status |
| `tax_identifier`| `taxIdentifier`| `VARCHAR(50)` | Yes | None | None | Unique lookup on tax ID | Legal / Financial| GSTIN / VAT / PAN (`"29ABCDE1234F1Z5"`)|
| `primary_contact_name`|`primaryContactName`|`VARCHAR(100)`| No | None | None | None | PII | Contact person (`"Manish Kumar"`) |
| `primary_contact_email`|`primaryContactEmail`|`VARCHAR(255)`| No | None | None | Lookup index | PII | Contact email (`"owner@mkretail.in"`) |
| `primary_contact_phone`|`primaryContactPhone`|`VARCHAR(20)`| No | None | None | Lookup index | PII | Contact phone (`"+919876500000"`) |
| `logo_media_id` | `logoMediaId` | `UUID` | Yes | None | FK -> `media_assets(id)` ON DELETE SET NULL | Join index | Brand | Vendor brand logo asset |
| `banner_media_id`|`bannerMediaId` | `UUID` | Yes | None | FK -> `media_assets(id)` ON DELETE SET NULL | Join index | Brand | Storefront banner asset |
| `commission_rate_override`|`commissionRateOverride`|`DECIMAL(5, 2)`| Yes | None | `CHECK (commission_rate_override BETWEEN 0 AND 100)` | None | Financial | Custom commission % (`12.50%`) |
| `is_verified` | `isVerified` | `BOOLEAN` | No | `false` | None | Index for search ranking filter | Operational | Platform verification badge flag |
| `verification_status` | `verificationStatus` | `VARCHAR(30)` | No | `'PENDING'` | None | None | Operational | Compliance state (`'PENDING'`, `'UNDER_REVIEW'`, `'VERIFIED'`, `'ACTION_REQUIRED'`, `'REJECTED'`, `'NOT_REQUIRED'`) |
| `pending_ownership_transfer` | `pendingOwnershipTransfer` | `JSONB` | Yes | None | None | None | Sensitive | Cryptographic bilateral ownership transfer state (`tokenHash`, `targetUserId`, `expiresAt`) |
| `verified_at` | `verifiedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Verification timestamp |
| `verified_by_user_id`|`verifiedByUserId`|`UUID`| Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | Admin user who verified |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 16. `vendor_branches`
Physical vendor branches/outlets with geospatial coordinates.
- **Physical Table**: `vendor_branches` | **Prisma Model**: `VendorBranch`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Branch ID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE CASCADE | Composite Unique `(vendor_id, branch_code)` | Tenant | Parent vendor tenant ID |
| `branch_code` | `branchCode` | `VARCHAR(50)` | No | None | None | Index for vendor branch lookup | Tenant | Internal branch code (`"BR-INDIRA-01"`)|
| `name` | `name` | `VARCHAR(150)` | No | None | None | Text search index on branch name | Public | Store name (`"MK Retail - Indiranagar Flagship"`)|
| `slug` | `slug` | `VARCHAR(150)` | No | None | Unique constraint | Unique index on branch slug | Public | URL slug (`"mk-indiranagar"`) |
| `phone_number` | `phoneNumber` | `VARCHAR(20)` | No | None | None | None | Contact | Branch contact telephone |
| `email` | `email` | `VARCHAR(255)` | Yes | None | None | None | Contact | Branch email |
| `address_line1` | `addressLine1` | `VARCHAR(255)` | No | None | None | None | Physical | Street address (`"100 Feet Road, HAL 2nd Stage"`)|
| `address_line2` | `addressLine2` | `VARCHAR(255)` | Yes | None | None | None | Physical | Floor/suite (`"Ground & 1st Floor"`)|
| `landmark` | `landmark` | `VARCHAR(150)` | Yes | None | None | None | Physical | Landmark (`"Near 12th Main Junction"`)|
| `city` | `city` | `VARCHAR(100)` | No | None | None | Filter index on city | Location | City (`"Bengaluru"`) |
| `state` | `state` | `VARCHAR(100)` | No | None | None | None | Location | State (`"Karnataka"`) |
| `postal_code` | `postalCode` | `VARCHAR(20)` | No | None | None | Index on `postal_code` | Location | Postal code (`"560038"`) |
| `country_code` | `countryCode` | `CHAR(2)` | No | `'IN'` | None | None | Standard | ISO 3166-1 alpha-2 code |
| `latitude` | `latitude` | `DECIMAL(10, 7)`| No | None | `CHECK (latitude BETWEEN -90 AND 90)` | B-tree index for bounding box | Geospatial | Latitude (`12.9715987`) |
| `longitude` | `longitude` | `DECIMAL(10, 7)`| No | None | `CHECK (longitude BETWEEN -180 AND 180)`| B-tree index for bounding box | Geospatial | Longitude (`77.6412345`) |
| `is_pickup_enabled`|`isPickupEnabled`|`BOOLEAN` | No | `true` | None | Filter index for pickup availability | Operational | Customer in-store pickup allowed |
| `is_delivery_enabled`|`isDeliveryEnabled`|`BOOLEAN`| No | `true`| None | Filter index for delivery availability | Operational | Local delivery supported |
| `delivery_radius_km`|`deliveryRadiusKm`|`DECIMAL(6, 2)`| No | `10.00`| `CHECK (delivery_radius_km > 0)` | Radius filter index | Operational | Maximum delivery radius in km |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Index on active branches | Operational | Master active switch |
| `is_temporarily_closed`|`isTemporarilyClosed`|`BOOLEAN`| No | `false`| None | Real-time ordering filter index | Operational | Temporary operational shutdown |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

*Note: Database migration automatically maintains PostGIS column `location_geog geography(Point, 4326)` and GiST spatial index `idx_vendor_branches_location_geog` via trigger.*

---

### 17. `branch_operating_hours`
Weekly operating hours schedule per branch.
- **Physical Table**: `branch_operating_hours` | **Prisma Model**: `BranchOperatingHours`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Schedule ID |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Unique `(branch_id, day_of_week, open_time)` | Operational | Target physical branch |
| `day_of_week` | `dayOfWeek` | `SMALLINT` | No | None | `CHECK (day_of_week BETWEEN 0 AND 6)` | Index on `(branch_id, day_of_week)` | Operational | 0=Sunday, 1=Monday ... 6=Saturday |
| `open_time` | `openTime` | `TIME` | No | None | None | None | Operational | Opening time (`"08:00:00"`) |
| `close_time` | `closeTime` | `TIME` | No | None | `CHECK (close_time > open_time)` | None | Operational | Closing time (`"22:00:00"`) |
| `is_closed` | `isClosed` | `BOOLEAN` | No | `false` | None | None | Operational | Weekly holiday flag |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 18. `branch_temporary_closures`
Unscheduled or scheduled temporary closures (emergencies, stock taking, weather).
- **Physical Table**: `branch_temporary_closures` | **Prisma Model**: `BranchTemporaryClosure`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Closure ID |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Index on `(branch_id, start_time, end_time)` | Operational | Target branch |
| `start_time` | `startTime` | `TIMESTAMPTZ` | No | None | None | Real-time closure window query | Operational | Closure start timestamp |
| `end_time` | `endTime` | `TIMESTAMPTZ` | No | None | `CHECK (end_time > start_time)` | Real-time closure window query | Operational | Closure end timestamp |
| `reason` | `reason` | `VARCHAR(255)` | No | None | None | None | Public | Explanation shown to customers |
| `closure_type` | `closureType` | `VARCHAR(50)` | No | `'MAINTENANCE'`| `CHECK (closure_type IN ('MAINTENANCE', 'EMERGENCY', 'HOLIDAY', 'WEATHER', 'STAFF_SHORTAGE'))` | Filter index | Operational | Closure category |
| `created_by_user_id`|`createdByUserId`|`UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | User who declared closure |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |

---

# Domain 4: Categories & Catalogue

### 19. `categories`
Hierarchical product and service taxonomy with a hard limit of maximum 3 levels.
- **Physical Table**: `categories` | **Prisma Model**: `Category`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Category ID |
| `parent_id` | `parentId` | `UUID` | Yes | None | FK -> `categories(id)` ON DELETE RESTRICT | Index on `parent_id` (Hierarchy traversal)| Taxonomy | Parent category (NULL for root) |
| `name` | `name` | `VARCHAR(100)` | No | None | None | Search index | Public | Category title (`"Dairy & Breakfast"`)|
| `slug` | `slug` | `VARCHAR(120)` | No | None | Unique constraint | Unique index on category slug lookup | Public | URL slug (`"dairy-and-breakfast"`) |
| `depth` | `depth` | `SMALLINT` | No | `1` | `CHECK (depth BETWEEN 1 AND 3)` | Index on `depth` | Architecture | Hierarchy level: 1=Root, 2=Sub, 3=Leaf |
| `display_order` | `displayOrder` | `INT` | No | `0` | None | Index on `(parent_id, display_order)` | Presentation | Navigation sort order |
| `vertical_type` | `verticalType` | `VARCHAR(30)` | No | `'PRODUCT'` | `CHECK (vertical_type IN ('PRODUCT', 'GROCERY', 'RESTAURANT', 'SERVICE', 'RENTAL'))` | Vertical filter index | Architecture | Domain vertical partition |
| `icon_media_id` | `iconMediaId` | `UUID` | Yes | None | FK -> `media_assets(id)` ON DELETE SET NULL | None | Visual | Category UI icon asset |
| `banner_media_id`|`bannerMediaId` | `UUID` | Yes | None | FK -> `media_assets(id)` ON DELETE SET NULL | None | Visual | Category hero banner asset |
| `is_enabled` | `isEnabled` | `BOOLEAN` | No | `true` | None | Filter index on active categories | Operational | Visibility switch |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 20. `category_attribute_definitions`
Dynamic attribute requirements defined per category (e.g. Size, Material, Expiry Date, Voltage).
- **Physical Table**: `category_attribute_definitions` | **Prisma Model**: `CategoryAttributeDefinition`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Attribute definition ID |
| `category_id` | `categoryId` | `UUID` | No | None | FK -> `categories(id)` ON DELETE CASCADE | Unique `(category_id, attribute_key)` | Taxonomy | Target category |
| `attribute_key` | `attributeKey` | `VARCHAR(50)` | No | None | None | Lookup index | Architecture | Unique key string (`"organic_certified"`)|
| `name` | `name` | `VARCHAR(100)` | No | None | None | None | Display | Label (`"Organic Certification"`)|
| `attribute_type`| `attributeType`| `VARCHAR(30)` | No | `'TEXT'` | `CHECK (attribute_type IN ('TEXT', 'NUMBER', 'BOOLEAN', 'SELECT', 'MULTISELECT', 'DATE'))` | None | Validation | Data type format |
| `options_json` | `optionsJson` | `JSONB` | Yes | None | None | None | Validation | Selectable options list `["Yes", "No"]`|
| `is_required` | `isRequired` | `BOOLEAN` | No | `false` | None | Validation gate filter index | Governance | Mandatory attribute for publication |
| `is_filter_enabled`|`isFilterEnabled`|`BOOLEAN`| No | `true` | None | Faceted search filter index | Search | Faceted search filter toggle |
| `display_order` | `displayOrder` | `INT` | No | `0` | None | Form ordering | Presentation | UI field ordering |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 21. `brands`
Canonical brands and manufacturers.
- **Physical Table**: `brands` | **Prisma Model**: `Brand`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Brand ID |
| `name` | `name` | `VARCHAR(150)` | No | None | None | Text search index on brand name | Public | Brand name (`"Amul"`, `"Sony"`, `"Nike"`)|
| `slug` | `slug` | `VARCHAR(160)` | No | None | Unique constraint | Unique index on brand slug | Public | URL slug (`"amul"`) |
| `logo_media_id` | `logoMediaId` | `UUID` | Yes | None | FK -> `media_assets(id)` ON DELETE SET NULL | None | Visual | Brand logo asset |
| `is_verified` | `isVerified` | `BOOLEAN` | No | `false` | None | Filter index | Governance | Platform verified brand badge |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Active brand index | Operational | Brand visibility |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 22. `catalog_products`
Canonical platform-wide product specifications, shared across multiple vendor offers.
- **Physical Table**: `catalog_products` | **Prisma Model**: `CatalogProduct`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Product ID |
| `category_id` | `categoryId` | `UUID` | No | None | FK -> `categories(id)` ON DELETE RESTRICT | Index on `category_id` | Taxonomy | Assigned leaf category |
| `brand_id` | `brandId` | `UUID` | Yes | None | FK -> `brands(id)` ON DELETE SET NULL | Index on `brand_id` | Taxonomy | Associated brand |
| `canonical_title`|`canonicalTitle`|`VARCHAR(255)`| No | None | None | Full-text search index on title | Public | Standard title (`"Amul Taaza Homogenised Toned Milk 1L"`)|
| `slug` | `slug` | `VARCHAR(280)` | No | None | Unique constraint | Unique index on canonical slug | Public | Canonical URL slug |
| `description` | `description` | `TEXT` | Yes | None | None | None | Public | Product specification description |
| `vertical_type` | `verticalType` | `VARCHAR(30)` | No | `'PRODUCT'` | `CHECK (vertical_type IN ('PRODUCT', 'GROCERY', 'RESTAURANT', 'SERVICE', 'RENTAL'))` | Vertical filter index | Architecture | Domain vertical tag |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Filter index on active catalog | Operational | Active status |
| `is_canonical_verified`|`isCanonicalVerified`|`BOOLEAN`| No | `false`| None | Quality filter index | Governance | Admin verified canonical product |
| `primary_media_id`|`primaryMediaId`|`UUID` | Yes | None | FK -> `media_assets(id)` ON DELETE SET NULL | Media join index | Visual | Primary catalog product image |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 23. `catalog_variants`
Canonical product variations (e.g. 500g, 1L, Red/XL).
- **Physical Table**: `catalog_variants` | **Prisma Model**: `CatalogVariant`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Variant ID |
| `catalog_product_id`|`catalogProductId`|`UUID`| No | None | FK -> `catalog_products(id)` ON DELETE CASCADE | Index on `catalog_product_id` | Taxonomy | Parent canonical product |
| `variant_name` | `variantName` | `VARCHAR(150)` | No | None | None | Display lookup | Public | Variant name (`"1 Litre Tetra Pak"`)|
| `sku_canonical` | `skuCanonical` | `VARCHAR(100)` | Yes | None | None | Index on canonical SKU lookup | Standard | Manufacturer model SKU |
| `attributes_json`|`attributesJson`| `JSONB` | No | `'{}'` | None | GIN index on variant attributes | Specification | JSON attributes `{"volume": "1L"}` |
| `primary_media_id`|`primaryMediaId`|`UUID` | Yes | None | FK -> `media_assets(id)` ON DELETE SET NULL | Join index | Visual | Specific variant photo asset |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Filter index | Operational | Variant availability |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 24. `product_identifiers`
Standard universal barcodes and identifiers (EAN, UPC, ISBN, GTIN).
- **Physical Table**: `product_identifiers` | **Prisma Model**: `ProductIdentifier`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Identifier ID |
| `catalog_variant_id`|`catalogVariantId`|`UUID`| Yes | None | FK -> `catalog_variants(id)` ON DELETE CASCADE | Index on `catalog_variant_id` | Identification| Canonical variant foreign key |
| `listing_variant_id`|`listingVariantId`|`UUID`| Yes | None | FK -> `listing_variants(id)` ON DELETE CASCADE | Index on `listing_variant_id` | Identification| Vendor listing variant foreign key |
| `id_type` | `idType` | `VARCHAR(30)` | No | None | `CHECK (id_type IN ('EAN_13', 'UPC_A', 'GTIN_14', 'ISBN', 'SERIAL_NO', 'CUSTOM_SKU'))` | Type filter index | Standard | Standard type (`"EAN_13"`) |
| `id_value` | `idValue` | `VARCHAR(100)` | No | None | Unique constraint | Unique index on `(id_type, id_value)` (Barcode scanner lookup)| Standard | Barcode string (`"8901262010053"`)|
| `is_primary` | `isPrimary` | `BOOLEAN` | No | `false` | None | None | Priority | Primary barcode flag |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |

*Constraint: `CHECK ((catalog_variant_id IS NOT NULL AND listing_variant_id IS NULL) OR (catalog_variant_id IS NULL AND listing_variant_id IS NOT NULL))` ensures exact single ownership.*

---

# Domain 5: Vendor Listings & Sellable Variants

### 25. `vendor_listings`
Vendor's commercial offer for a product or service.
- **Physical Table**: `vendor_listings` | **Prisma Model**: `VendorListing`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Listing ID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE CASCADE | Composite Unique `(vendor_id, slug)` | Tenant | Tenant owning listing |
| `catalog_product_id`|`catalogProductId`|`UUID`| Yes | None | FK -> `catalog_products(id)` ON DELETE SET NULL | Index on `catalog_product_id` | Linkage | Optional link to canonical catalog |
| `category_id` | `categoryId` | `UUID` | No | None | FK -> `categories(id)` ON DELETE RESTRICT | Index on `category_id` | Taxonomy | Listing category |
| `title` | `title` | `VARCHAR(255)` | No | None | None | Full-text search index on listing title | Commercial | Vendor custom title (`"Fresh Amul Taaza 1L Milk - Chilled"`)|
| `slug` | `slug` | `VARCHAR(280)` | No | None | None | Fast URL routing index | Commercial | URL slug (`"amul-taaza-1l-chilled"`) |
| `description` | `description` | `TEXT` | Yes | None | None | None | Commercial | Vendor listing description notes |
| `listing_status` | `listingStatus`| `VARCHAR(30)` | No | `'DRAFT'` | `CHECK (listing_status IN ('DRAFT', 'UNDER_REVIEW', 'PUBLISHED', 'ARCHIVED', 'REJECTED'))` | Filter index on published listings | Governance | Listing lifecycle state |
| `rejection_reason`|`rejectionReason`|`TEXT` | Yes | None | None | None | Audit | Reason if rejected by moderators |
| `is_available_online`|`isAvailableOnline`|`BOOLEAN`| No | `true`| None | Filter index for eCommerce catalog | Operational | Available for online delivery/pickup |
| `is_available_pos` |`isAvailablePos` |`BOOLEAN`| No | `true`| None | Filter index for in-store POS checkout | Operational | Available for offline POS scanner |
| `published_at` | `publishedAt` | `TIMESTAMPTZ` | Yes | None | None | Sorting index for newly published items | Auditable | Timestamp published to storefront |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 26. `listing_variants`
The concrete sellable SKU offered by a vendor, with price, MRP, and units of measure.
- **Physical Table**: `listing_variants` | **Prisma Model**: `ListingVariant`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Listing SKU ID |
| `listing_id` | `listingId` | `UUID` | No | None | FK -> `vendor_listings(id)` ON DELETE CASCADE | Composite Unique `(listing_id, vendor_sku)` | Commercial | Parent listing |
| `catalog_variant_id`|`catalogVariantId`|`UUID`| Yes | None | FK -> `catalog_variants(id)` ON DELETE SET NULL | Index on `catalog_variant_id` | Linkage | Optional link to canonical variant |
| `vendor_sku` | `vendorSku` | `VARCHAR(100)` | No | None | None | Index for vendor barcode/SKU scanner | Commercial | Vendor's internal SKU code (`"SKU-MK-MLK-01"`)|
| `variant_title` | `variantTitle` | `VARCHAR(150)` | No | None | None | Display lookup | Commercial | Variant name (`"1 Litre Poly Pack"`) |
| `currency` | `currency` | `CHAR(3)` | No | `'INR'` | `CHECK (length(currency) = 3)` | None | Financial | ISO 4217 Currency Code (`"INR"`) |
| `mrp` | `mrp` | `DECIMAL(12, 2)`| No | None | `CHECK (mrp > 0)` | None | Financial | Maximum Retail Price (`74.00`) |
| `selling_price` | `sellingPrice` | `DECIMAL(12, 2)`| No | None | `CHECK (selling_price > 0 AND selling_price <= mrp)`| B-tree index for price filter/sorting | Financial | Actual selling price (`70.00`) |
| `cost_price` | `costPrice` | `DECIMAL(12, 2)`| Yes | None | `CHECK (cost_price >= 0)` | None | Confidential | Vendor acquisition cost (`62.50`) |
| `quantity_unit` | `quantityUnit` | `VARCHAR(20)` | No | `'UNIT'` | `CHECK (quantity_unit IN ('UNIT', 'KG', 'GRAM', 'LITRE', 'ML', 'PIECE', 'PACK', 'HOUR', 'DAY'))` | None | Measurement | Unit of measure (`"LITRE"`) |
| `is_weighted` | `isWeighted` | `BOOLEAN` | No | `false` | None | Inventory weight calculation gate | Measurement | True if sold by fractional weight |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Filter index on active SKUs | Operational | Sellable active flag |
| `attributes_json`|`attributesJson`| `JSONB` | No | `'{}'` | None | GIN index for attribute filtering | Specification | Dynamic variant attributes |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 27. `listing_attribute_values`
Dynamic values stored for required category attributes on a vendor listing.
- **Physical Table**: `listing_attribute_values` | **Prisma Model**: `ListingAttributeValue`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Value ID |
| `listing_id` | `listingId` | `UUID` | No | None | FK -> `vendor_listings(id)` ON DELETE CASCADE | Composite Unique `(listing_id, attribute_definition_id)` | Commercial | Parent listing |
| `attribute_definition_id`|`attributeDefinitionId`|`UUID`| No | None | FK -> `category_attribute_definitions(id)` ON DELETE RESTRICT | Index on `attribute_definition_id` | Taxonomy | Target attribute definition |
| `value_text` | `valueText` | `TEXT` | Yes | None | None | Faceted search text index | Commercial | String value (`"Organic India"`) |
| `value_number` | `valueNumber` | `DECIMAL(14, 4)`| Yes | None | None | Range filter index | Commercial | Numeric value (`12.5`) |
| `value_boolean`| `valueBoolean` | `BOOLEAN` | Yes | None | None | Boolean filter index | Commercial | Boolean flag (`true`) |
| `value_json` | `valueJson` | `JSONB` | Yes | None | None | GIN index | Commercial | Multiselect values `["Gluten-Free", "Sugar-Free"]`|
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

# Domain 6: Media Pipeline & Deduplication

### 28. `media_assets`
Central repository for all uploaded images, audio, video, and documents. Deduplicated via SHA-256 hash.
- **Physical Table**: `media_assets` | **Prisma Model**: `MediaAsset`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Media asset ID |
| `vendor_id` | `vendorId` | `UUID` | Yes | None | FK -> `vendors(id)` ON DELETE SET NULL | Index on `vendor_id` | Tenant | Uploader vendor (NULL if platform asset)|
| `uploaded_by_user_id`|`uploadedByUserId`|`UUID`| Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | User who uploaded file |
| `s3_bucket` | `s3Bucket` | `VARCHAR(100)` | No | None | None | None | Infrastructure | AWS S3 Bucket Name (`"onekeep-media-prod"`)|
| `s3_key` | `s3Key` | `VARCHAR(500)` | No | None | Unique constraint | Unique index on S3 object key | Infrastructure | S3 object key (`"uploads/2026/10/a1b2c3.jpg"`)|
| `original_file_name`|`originalFileName`|`VARCHAR(255)`| No | None | None | None | Auditable | File name (`"milk_tetra_pack_front.jpg"`)|
| `mime_type` | `mimeType` | `VARCHAR(100)` | No | None | None | Filter index on MIME type | Standard | MIME type (`"image/jpeg"`, `"image/webp"`)|
| `file_size_bytes`|`fileSizeBytes` | `BIGINT` | No | None | `CHECK (file_size_bytes > 0)` | Storage analytics | File size in bytes (`1048576`) |
| `content_sha256`| `contentSha256`| `VARCHAR(64)` | No | None | None | Unique/lookup index for SHA-256 deduplication | Integrity | Cryptographic hash (`"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"`)|
| `perceptual_hash`|`perceptualHash`|`VARCHAR(64)` | Yes | None | None | Hamming distance index for similarity flagging | Moderation | pHash for visual similarity (`"a8f0c23e89"`)|
| `width` | `width` | `INT` | Yes | None | None | None | Display | Image width in pixels (`1200`) |
| `height` | `height` | `INT` | Yes | None | None | None | Display | Image height in pixels (`1200`) |
| `moderation_status`|`moderationStatus`|`VARCHAR(30)`| No | `'PENDING'`| `CHECK (moderation_status IN ('PENDING', 'APPROVED', 'FLAGGED', 'REJECTED'))` | Filter index on moderation status | Security / Trust | Content moderation gate |
| `moderation_notes`|`moderationNotes`|`TEXT` | Yes | None | None | None | Moderation | Moderator review feedback |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 29. `media_derivatives`
Responsive image derivatives (thumbnails, WebP, AVIF, mobile sizes).
- **Physical Table**: `media_derivatives` | **Prisma Model**: `MediaDerivative`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Derivative ID |
| `media_asset_id`| `mediaAssetId` | `UUID` | No | None | FK -> `media_assets(id)` ON DELETE CASCADE | Composite Unique `(media_asset_id, variant_type)` | Storage | Parent source media asset |
| `variant_type` | `variantType` | `VARCHAR(50)` | No | None | `CHECK (variant_type IN ('THUMBNAIL', 'MEDIUM', 'LARGE', 'WEBP', 'AVIF'))` | None | Optimization | Derivative size (`"THUMBNAIL"`, `"WEBP"`)|
| `s3_key` | `s3Key` | `VARCHAR(500)` | No | None | Unique constraint | Unique index on S3 key | Infrastructure | S3 object key for derivative |
| `mime_type` | `mimeType` | `VARCHAR(100)` | No | None | None | None | Standard | MIME type (`"image/webp"`) |
| `width` | `width` | `INT` | No | None | `CHECK (width > 0)` | None | Display | Derivative width in pixels (`300`) |
| `height` | `height` | `INT` | No | None | `CHECK (height > 0)` | None | Display | Derivative height in pixels (`300`) |
| `file_size_bytes`|`fileSizeBytes` | `BIGINT` | No | None | `CHECK (file_size_bytes > 0)` | None | Optimization | Derivative file size (`45000`) |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Generation timestamp |

---

### 30. `catalog_product_media`
Association of canonical media to canonical catalog products.
- **Physical Table**: `catalog_product_media` | **Prisma Model**: `CatalogProductMedia`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Association ID |
| `catalog_product_id`|`catalogProductId`|`UUID`| No | None | FK -> `catalog_products(id)` ON DELETE CASCADE | Composite Unique `(catalog_product_id, media_asset_id)` | Catalog | Target canonical product |
| `media_asset_id`| `mediaAssetId` | `UUID` | No | None | FK -> `media_assets(id)` ON DELETE CASCADE | Index on `media_asset_id` | Media | Associated canonical media asset |
| `display_order` | `displayOrder` | `INT` | No | `0` | None | Sorting index `(catalog_product_id, display_order)` | Presentation | Carousel image order |
| `is_primary` | `isPrimary` | `BOOLEAN` | No | `false` | None | Filter index for thumbnail retrieval | Presentation | Primary hero image indicator |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Association timestamp |

---

### 31. `listing_media`
Association of vendor-specific photos to vendor listings.
- **Physical Table**: `listing_media` | **Prisma Model**: `ListingMedia`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Association ID |
| `listing_id` | `listingId` | `UUID` | No | None | FK -> `vendor_listings(id)` ON DELETE CASCADE | Composite Unique `(listing_id, media_asset_id)` | Commercial | Target vendor listing |
| `media_asset_id`| `mediaAssetId` | `UUID` | No | None | FK -> `media_assets(id)` ON DELETE CASCADE | Index on `media_asset_id` | Media | Associated vendor photo asset |
| `display_order` | `displayOrder` | `INT` | No | `0` | None | Sorting index `(listing_id, display_order)` | Presentation | Gallery sort position |
| `is_primary` | `isPrimary` | `BOOLEAN` | No | `false` | None | Filter index for primary listing photo | Presentation | Hero listing photo indicator |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Association timestamp |

---

# Domain 7: Inventory, Stock Balances, Movements & Reservations

### 32. `inventory_balances`
Current physical stock balance held at a specific branch for a sellable listing variant.
- **Physical Table**: `inventory_balances` | **Prisma Model**: `InventoryBalance`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Balance ID |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Composite Unique `(branch_id, listing_variant_id)` | Tenant / Stock | Physical branch location |
| `listing_variant_id`|`listingVariantId`|`UUID`| No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | Index on `listing_variant_id` for cross-branch balance queries | Commercial | Target sellable SKU |
| `on_hand_qty` | `onHandQty` | `DECIMAL(12, 3)`| No | `0.000` | `CHECK (on_hand_qty >= 0)` | Low-stock alert index | Physical Stock | Total physical units in branch warehouse (`100.000`)|
| `reserved_qty` | `reservedQty` | `DECIMAL(12, 3)`| No | `0.000` | `CHECK (reserved_qty >= 0)` | Real-time availability calculation | Lock | Stock currently locked in active checkouts (`5.000`)|
| `reorder_threshold_qty`|`reorderThresholdQty`|`DECIMAL(12, 3)`| No | `0.000` | `CHECK (reorder_threshold_qty >= 0)` | Automated reorder trigger index | Operational | Reorder warning threshold (`10.000`) |
| `last_movement_at`|`lastMovementAt`|`TIMESTAMPTZ`| Yes | None | None | Auditable | Timestamp of last stock modification |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Balance record update timestamp |

*Constraint: `CHECK (on_hand_qty >= reserved_qty)` guarantees available stock (`on_hand_qty - reserved_qty`) can never be negative.*

---

### 33. `inventory_movements`
Immutable, append-only transaction ledger of every single stock change.
- **Physical Table**: `inventory_movements` | **Prisma Model**: `InventoryMovement`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Movement ledger ID |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index on `(branch_id, listing_variant_id, created_at)` (Stock audit report query) | Tenant / Audit | Branch where movement occurred |
| `listing_variant_id`|`listingVariantId`|`UUID`| No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | Index on `listing_variant_id` | Commercial | Affected sellable SKU |
| `movement_type` | `movementType` | `VARCHAR(40)` | No | None | `CHECK (movement_type IN ('OPENING_BALANCE', 'PURCHASE_RECEIPT', 'ONLINE_SALE_CONSUME', 'OFFLINE_POS_SALE', 'CUSTOMER_RETURN', 'TRANSFER_IN', 'TRANSFER_OUT', 'MANUAL_ADJUSTMENT', 'DAMAGE_WRITE_OFF', 'EXPIRY_DISPOSAL', 'RESERVATION_HOLD', 'RESERVATION_RELEASE_EXPIRED', 'RESERVATION_RELEASE_CANCELLED'))` | Filter index on movement type | Financial Audit | Nature of stock change (`"ONLINE_SALE_CONSUME"`)|
| `quantity_delta`| `quantityDelta` | `DECIMAL(12, 3)`| No | None | `CHECK ((movement_type IN ('RESERVATION_HOLD', 'RESERVATION_RELEASE_EXPIRED', 'RESERVATION_RELEASE_CANCELLED') AND quantity_delta = 0) OR (movement_type NOT IN (...) AND quantity_delta != 0))` | Movement audit sum | Stock Delta | Signed quantity (+10.000 or -2.000; 0 for reservations) |
| `balance_after_on_hand`|`balanceAfterOnHand`|`DECIMAL(12, 3)`| No | None | `CHECK (balance_after_on_hand >= 0)` | Audit trail verification | Stock Snapshot | On-hand balance immediately following movement |
| `balance_after_reserved`|`balanceAfterReserved`|`DECIMAL(12, 3)`| No | None | `CHECK (balance_after_reserved >= 0)`| Audit trail verification | Stock Snapshot | Reserved balance immediately following movement |
| `unit_cost_price`|`unitCostPrice` | `DECIMAL(12, 2)`| Yes | None | `CHECK (unit_cost_price >= 0)` | Valuation calculation | Valuation | Unit cost at time of transaction |
| `reference_document_type`|`referenceDocumentType`|`VARCHAR(50)`| Yes | None | None | Reference search index | Traceability | Document type (`"ORDER"`, `"POS_RECEIPT"`, `"TRANSFER"`)|
| `reference_document_id`|`referenceDocumentId`|`VARCHAR(100)`| Yes | None | None | Direct document lookup index | Traceability | Document identifier (`"ORD-2026-9901"`)|
| `reason` | `reason` | `TEXT` | Yes | None | None | None | Audit | Human or system explanation |
| `performed_by_user_id`|`performedByUserId`|`UUID`| Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | User who authorized movement |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | Partition/Time-series sorting index | Immutable | Movement execution timestamp |

---

### 34. `stock_reservations`
5-minute atomic checkout reservations preventing inventory overselling.
- **Physical Table**: `stock_reservations` | **Prisma Model**: `StockReservation`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Reservation ID |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index on `branch_id` | Tenant | Branch holding stock |
| `listing_variant_id`|`listingVariantId`|`UUID`| No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | Index on `listing_variant_id` | Commercial | Reserved SKU |
| `quantity` | `quantity` | `DECIMAL(12, 3)`| No | None | `CHECK (quantity > 0)` | None | Stock | Quantity held for checkout (`2.000`)|
| `reservation_status`|`reservationStatus`|`VARCHAR(30)`| No | `'PENDING'`| `CHECK (reservation_status IN ('PENDING', 'CONSUMED', 'RELEASED_EXPIRED', 'RELEASED_CANCELLED'))` | Index on `(reservation_status, expires_at)` (Reaper lookup)| Concurrency | Lifecycle state |
| `checkout_session_id`|`checkoutSessionId`|`VARCHAR(100)`| No | None | None | Index on `checkout_session_id` (Checkout completion lookup)| Commerce Link | Part 2 Checkout Session correlation ID |
| `user_id` | `userId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | Index on `user_id` | Customer | Customer attempting purchase |
| `expires_at` | `expiresAt` | `TIMESTAMPTZ` | No | None | None | Reaper expiration index | Concurrency | Expiration timestamp (created_at + 5 min)|
| `consumed_at` | `consumedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Timestamp consumed by confirmed order |
| `released_at` | `releasedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Timestamp returned to available pool |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 35. `stock_transfers`
Inter-branch and warehouse stock transfers.
- **Physical Table**: `stock_transfers` | **Prisma Model**: `StockTransfer`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Transfer ID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index on `vendor_id` | Tenant | Tenant organization |
| `source_branch_id`|`sourceBranchId`|`UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index on `source_branch_id` | Logistics | Dispatching branch |
| `target_branch_id`|`targetBranchId`|`UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index on `target_branch_id` | Logistics | Destination branch |
| `transfer_number`| `transferNumber`| `VARCHAR(50)` | No | None | Unique constraint | Unique index on transfer tracking number | Logistics | Human tracking code (`"TRF-2026-00042"`)|
| `status` | `status` | `VARCHAR(30)` | No | `'DRAFT'` | `CHECK (status IN ('DRAFT', 'DISPATCHED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CANCELLED'))` | Status filter index | Operational | Transfer state |
| `dispatch_notes`| `dispatchNotes` | `TEXT` | Yes | None | None | None | Operational | Dispatch instructions |
| `dispatched_by_user_id`|`dispatchedByUserId`|`UUID`| Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | Staff who dispatched stock |
| `dispatched_at` | `dispatchedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Dispatch timestamp |
| `received_by_user_id`|`receivedByUserId`|`UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | Staff who confirmed receipt |
| `received_at` | `receivedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Receiving timestamp |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

*Constraint: `CHECK (source_branch_id != target_branch_id)` ensures transfer between distinct physical locations.*

---

### 36. `stock_transfer_items`
Individual line items and quantities in a branch transfer.
- **Physical Table**: `stock_transfer_items` | **Prisma Model**: `StockTransferItem`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Transfer line item ID |
| `transfer_id` | `transferId` | `UUID` | No | None | FK -> `stock_transfers(id)` ON DELETE CASCADE | Composite Unique `(transfer_id, listing_variant_id)` | Logistics | Parent transfer header |
| `listing_variant_id`|`listingVariantId`|`UUID`| No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | Index on `listing_variant_id` | Commercial | Transfer SKU |
| `dispatched_qty`| `dispatchedQty` | `DECIMAL(12, 3)`| No | None | `CHECK (dispatched_qty > 0)` | None | Logistics | Units dispatched from source (`50.000`)|
| `received_qty` | `receivedQty` | `DECIMAL(12, 3)`| No | `0.000` | `CHECK (received_qty >= 0 AND received_qty <= dispatched_qty)` | None | Logistics | Units safely received at target (`48.000`)|
| `notes` | `notes` | `TEXT` | Yes | None | None | None | Audit | Variance notes (`"2 units damaged in transit"`)|
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |

---

# Domain 8: Catalogue & Inventory Imports

### 37. `import_jobs`
Asynchronous batch import jobs for catalog products, listings, and stock balances.
- **Physical Table**: `import_jobs` | **Prisma Model**: `ImportJob`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Import job ID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE CASCADE | Index on `vendor_id` | Tenant | Target vendor |
| `branch_id` | `branchId` | `UUID` | Yes | None | FK -> `vendor_branches(id)` ON DELETE SET NULL | Index on `branch_id` | Operational | Branch scope (if stock balance import) |
| `job_type` | `jobType` | `VARCHAR(40)` | No | None | `CHECK (job_type IN ('CATALOG_PRODUCTS', 'VENDOR_LISTINGS', 'INVENTORY_BALANCES', 'PRICE_UPDATE'))` | Job type filter | Processing | Import nature (`"INVENTORY_BALANCES"`)|
| `media_asset_id`| `mediaAssetId` | `UUID` | Yes | None | FK -> `media_assets(id)` ON DELETE SET NULL | None | File Storage | Uploaded CSV/Excel spreadsheet asset |
| `status` | `status` | `VARCHAR(30)` | No | `'QUEUED'` | `CHECK (status IN ('QUEUED', 'VALIDATING', 'VALIDATED', 'PROCESSING', 'COMPLETED', 'FAILED', 'PARTIALLY_FAILED'))` | Worker polling index `(status, created_at)` | Workflow | Batch execution status |
| `total_rows` | `totalRows` | `INT` | No | `0` | `CHECK (total_rows >= 0)` | None | Metrics | Total rows parsed from file |
| `processed_rows`|`processedRows` | `INT` | No | `0` | `CHECK (processed_rows >= 0)` | None | Metrics | Rows processed by worker |
| `successful_rows`|`successfulRows`| `INT` | No | `0` | `CHECK (successful_rows >= 0)` | None | Metrics | Rows successfully inserted/updated |
| `failed_rows` | `failedRows` | `INT` | No | `0` | `CHECK (failed_rows >= 0)` | None | Metrics | Rows failing validation/matching |
| `error_summary` | `errorSummary` | `TEXT` | Yes | None | None | None | Diagnostics | Top-level error summary |
| `started_at` | `startedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Job execution start timestamp |
| `completed_at` | `completedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Job execution finish timestamp |
| `created_by_user_id`|`createdByUserId`|`UUID`| Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | User who initiated import |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 38. `import_rows`
Row-by-row audit and validation tracking for bulk imports.
- **Physical Table**: `import_rows` | **Prisma Model**: `ImportRow`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Import row ID |
| `job_id` | `jobId` | `UUID` | No | None | FK -> `import_jobs(id)` ON DELETE CASCADE | Composite Unique `(job_id, row_index)` | Workflow | Parent import job |
| `row_index` | `rowIndex` | `INT` | No | None | `CHECK (row_index >= 1)` | Index on `(job_id, row_index)` | Audit | Row number in CSV/Excel sheet (1-based)|
| `raw_data_json` | `rawDataJson` | `JSONB` | No | None | None | None | Audit | Exact parsed row payload |
| `status` | `status` | `VARCHAR(30)` | No | `'PENDING'` | `CHECK (status IN ('PENDING', 'MATCHED_CANONICAL', 'CREATED_NEW', 'SKIPPED', 'ERROR'))` | Filter index on error rows | Workflow | Row processing outcome |
| `matched_entity_type`|`matchedEntityType`|`VARCHAR(50)`| Yes | None | None | None | Traceability | Entity type (`"CATALOG_PRODUCT"`, `"LISTING_VARIANT"`)|
| `matched_entity_id`|`matchedEntityId`|`VARCHAR(100)`| Yes | None | None | None | Traceability | Matched or generated entity UUID |
| `validation_errors_json`|`validationErrorsJson`|`JSONB`| Yes | None | None | GIN index for error analytics | Diagnostics | Array of validation error messages `[{"col": "selling_price", "err": "exceeds mrp"}]`|
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Row creation timestamp |

---

# Domain 9: Vendor Compliance, Regulatory Rules & Security Audit

### 39. `vendor_compliance_documents`
Vendor statutory compliance evidence (GSTIN, PAN, FSSAI certificates) and administrative review state machine.
- **Physical Table**: `vendor_compliance_documents` | **Prisma Model**: `VendorComplianceDocument`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Unique document UUID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE CASCADE | Index on `vendor_id` | Tenant | Target vendor |
| `document_type` | `documentType` | `VARCHAR(50)` | No | None | `CHECK (document_type IN ('GSTIN_CERTIFICATE', 'PAN_CARD', 'FSSAI_LICENSE', 'TRADE_LICENSE', 'DRUG_LICENSE', 'ID_PROOF', 'ADDRESS_PROOF', 'OTHER'))` | Filter index | Regulatory | Document classification |
| `document_identifier` | `documentIdentifier` | `VARCHAR(100)` | Yes | None | None | B-tree index for deduplication search | Sensitive | Statutory registration string (e.g. GSTIN, PAN) |
| `media_asset_id` | `mediaAssetId` | `UUID` | Yes | None | FK -> `media_assets(id)` ON DELETE SET NULL | None | Storage | Media asset reference |
| `document_url` | `documentUrl` | `VARCHAR(500)` | Yes | None | None | None | Sensitive | External secure URL |
| `status` | `status` | `VARCHAR(30)` | No | `'SUBMITTED'` | `CHECK (status IN ('SUBMITTED', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'EXPIRED', 'ACTION_REQUIRED'))` | Review queue index `(status, created_at)` | Workflow | Adjudication lifecycle |
| `rejection_reason` | `rejectionReason` | `TEXT` | Yes | None | None | None | Audit | Detailed rejection explanation |
| `correction_notes` | `correctionNotes` | `TEXT` | Yes | None | None | None | Audit | Specific defect remediation instructions |
| `verified_by_user_id`| `verifiedByUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | Adjudicating Core Admin UUID |
| `verified_at` | `verifiedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Audit | Adjudication completion timestamp |
| `expires_at` | `expiresAt` | `TIMESTAMPTZ` | Yes | None | None | Expiration monitoring index | Operational | Statutory validity expiry |
| `metadata` | `metadata` | `JSONB` | No | `'{}'` | None | GIN index | Operational | Supplemental extracted metadata |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 40. `compliance_rules`
Regulatory and vertical-specific document requirements catalog.
- **Physical Table**: `compliance_rules` | **Prisma Model**: `ComplianceRule`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Rule UUID |
| `business_type` | `businessType` | `VARCHAR(50)` | No | None | None | Index on `business_type` | Operational | Target vertical (`"RESTAURANT"`, `"GROCERY"`) |
| `category_id` | `categoryId` | `UUID` | Yes | None | FK -> `categories(id)` ON DELETE SET NULL | Index on `category_id` | Operational | Category requirement scope |
| `document_type` | `documentType` | `VARCHAR(50)` | No | None | None | Composite unique `(business_type, category_id, document_type)` | Operational | Required document type |
| `is_mandatory` | `isMandatory` | `BOOLEAN` | No | `true` | None | None | Policy | Approval prerequisite flag |
| `validation_regex` | `validationRegex` | `VARCHAR(255)` | Yes | None | None | None | Policy | Client/server validation regex pattern |
| `description` | `description` | `TEXT` | Yes | None | None | None | Human | Human-readable requirement note |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | None | Operational | Active rule toggle |
| `status` | `status` | `VARCHAR(30)` | No | `'ACTIVE'` | None | Index on `status` | Governance | Rule lifecycle state (`'ACTIVE'`, `'PROPOSED'`, `'DEPRECATED'`) |
| `version` | `version` | `INT` | No | `1` | None | None | Governance | Rule version counter incremented on amendment |
| `proposed_by_user_id` | `proposedByUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | Index on `proposed_by_user_id` | Audit | District/Core Admin who proposed rule |
| `approved_by_user_id` | `approvedByUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | Index on `approved_by_user_id` | Audit | Core Admin who approved rule |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 41. `security_audit_logs`
Immutable system audit ledger for administrative actions, role assignments, user suspensions, and vendor lifecycle transitions.
- **Physical Table**: `security_audit_logs` | **Prisma Model**: `SecurityAuditLog`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal | Audit entry UUID |
| `actor_user_id` | `actorUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | Index on `actor_user_id` | Security Audit | Actor user performing action |
| `actor_role` | `actorRole` | `VARCHAR(50)` | Yes | None | None | None | Security Audit | Role claimed at action (`"CORE_ADMIN"`, `"VENDOR_OWNER"`) |
| `action` | `action` | `VARCHAR(100)` | No | None | None | Index on `(action, created_at)` | Security Audit | Action code (`"PLATFORM_ROLE_ASSIGNED"`) |
| `target_entity_type` | `targetEntityType` | `VARCHAR(50)` | No | None | None | Index on `(target_entity_type, target_entity_id)` | Security Audit | Affected entity (`"USER"`, `"VENDOR"`) |
| `target_entity_id` | `targetEntityId` | `VARCHAR(100)` | No | None | None | None | Security Audit | Affected entity UUID |
| `changes` | `changes` | `JSONB` | Yes | None | None | GIN index | Security Audit | State delta / parameter snapshot |
| `ip_address` | `ipAddress` | `VARCHAR(45)` | Yes | None | None | None | Security Audit | Client IP address |
| `user_agent` | `userAgent` | `VARCHAR(500)` | Yes | None | None | None | Security Audit | Client user-agent string |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Immutable event timestamp |


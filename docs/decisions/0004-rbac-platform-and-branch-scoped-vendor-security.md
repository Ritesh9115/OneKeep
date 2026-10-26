# ADR 0004: Role-Based Access Control (RBAC) and Permission Allowlist

## Status
Accepted

## Context
ONE KEEP requires multi-tier administrative authorization:
1. Platform administrators (Super Admin, District Admin with geographic jurisdictions, Customer Care agents).
2. Vendor personnel (Owners, Store Managers, POS Cashiers, Inventory Stockers).
3. Location-scoped staff (a vendor may operate 5 branches, but Cashier X must only ring sales at Branch 1).
4. Protection against database privilege escalation (injecting unauthorized permissions into role tables).

## Decision
1. **Dynamic Database Roles with Static Allowlist**:
   - Roles and permissions are represented as database entities (`platform_roles`, `vendor_roles`, `permissions`).
   - The backend authorization engine enforces a strictly typed compile-time allowlist of valid permission keys (e.g. `ORDER_VIEW`, `INVENTORY_ADJUST`, `BRANCH_MANAGE`). Any permission key in the database not recognized by the backend code is treated as invalid.
2. **Platform vs Vendor Role Separation**:
   - Platform roles (`user_platform_roles`) grant administrative capabilities across the entire system or within a specific `district_jurisdiction_code`.
   - Vendor roles (`vendor_memberships`) bind a user to a specific `vendor_id`.
3. **Branch-Scoped Staff Permissions**:
   - In `vendor_memberships`, the boolean flag `is_all_branches` defines whether a role applies across all branches.
   - For location-specific staff, `vendor_member_branch_scopes` links the membership to explicit `branch_id` records.
   - Route authorization guards verify both the permission key and the target branch ID in the HTTP request.

## Alternatives Considered
- *Hardcoded Enum Roles in User Table (`role: 'ADMIN' | 'VENDOR'`)*: Lacks branch-level scoping, prevents custom vendor roles, and forces code redeployments to adjust permissions.
- *Full ABAC (Attribute-Based Access Control) Engine*: Overkill for the current modular monolith, adds excessive query latency on every API call.

## Consequences
- **Positive**: Strict tenant and branch isolation, flexible role definition for vendors, immune to database-level permission injection attacks.
- **Negative**: Requires two join checks on vendor staff requests, mitigated by caching user membership profiles in Redis/session tokens.

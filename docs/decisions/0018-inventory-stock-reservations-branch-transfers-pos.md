# ADR 0018: Inventory, Stock Reservations, Branch Transfers, POS Integration & Reconciliations

## Status
Approved

## Context
Following the completion of Part 1 (backend foundation, database security, PostGIS), Part 2 (authentication, sessions, TOTP MFA, address privacy), Part 3 (canonical user profiles, platform RBAC, vendor progressive onboarding, branch operating hours, compliance matrix), and Part 4 (dynamic categories, canonical catalogue, vendor listings, media pipeline, hybrid search), Part 5 establishes the multi-branch inventory engine of ONE KEEP:

1. **Multi-Vendor & Multi-Branch Stock Management**: Tracking real-time inventory balances at the granular `(branch_id, listing_variant_id)` level, supporting fractional quantities (`Decimal(12, 3)`), safety stock thresholds, and physical commitments.
2. **Zero-Overselling Concurrency Protection**: High-concurrency atomic stock reservation engine ensuring checkout sessions never oversell physical stock.
3. **5-Minute Reservation TTL & Background Reaper**: Enforcing a strict 5-minute time-to-live (`expires_at = now() + 5 mins`) on active checkout holds with an idempotent background reaper to restore expired stock back to sellable inventory.
4. **Immutable Movement Audit Ledger**: Append-only ledger (`inventory_movements`) tracking all 19 standardized inventory lifecycle movements. Direct UPDATE or DELETE mutations are prevented via PostgreSQL triggers.
5. **Operational Stock Adjustments**: Supporting cycle counts, damage quarantine (`DAMAGED_QUARANTINE`), quarantine restoration (`QUARANTINE_RESTORE`), damaged write-offs (`DAMAGE_WRITE_OFF`), and expiry disposals (`EXPIRY_DISPOSAL`).
6. **Branch-to-Branch Transfers**: State machine (`REQUESTED` -> `APPROVED` -> `DISPATCHED` -> `RECEIVED` / `PARTIALLY_RECEIVED` / `EXCEPTION`) enabling intra-vendor inventory transfers with in-transit stock tracking and discrepancy management.
7. **Provider-Agnostic POS Integration**: Webhook push and sync ingestion supporting physical retail POS systems with HMAC-SHA256 signature verification, 5-minute replay attack window defenses, and idempotent event deduplication.
8. **Bulk CSV/Excel Inventory Imports**: Safe two-phase commit import workflow (Phase 1: Validation and Preview Generation with 0 balance mutation; Phase 2: Explicit Vendor Confirmation and atomic batch ledger updates).
9. **Reconciliation Audits & Exception Workflows**: Physical cycle count audits, variance detection, and auditable discrepancy resolution workflows (`ACCEPT_PHYSICAL_COUNT` vs `DISMISS_INVESTIGATED`).

---

## Architectural Decisions

### 1. Decimal Precision & Available Stock Formula
- **Precision**: Physical inventory quantities are stored as `DECIMAL(12, 3)` (PostgreSQL `numeric(12, 3)`) across `inventory_balances`, `inventory_movements`, `stock_transfers`, `stock_transfer_items`, `pos_sync_events`, and `inventory_reconciliations`. This natively supports discrete items (e.g. 5 units) and weighted/fractional goods (e.g. 1.250 kg).
- **Physical Balance Invariant**:
  $$\text{on\_hand\_qty} \ge (\text{reserved\_qty} + \text{transfer\_reserved\_qty} + \text{damaged\_qty})$$
  Enforced by database CHECK constraint `chk_ib_balance` and application transactions.
- **Available Sellable Stock Formula**:
  $$\text{Available Stock} = \text{on\_hand\_qty} - (\text{reserved\_qty} + \text{transfer\_reserved\_qty} + \text{damaged\_qty})$$
  Incoming in-transit stock (`in_transit_qty`) is non-sellable until physically received and inspected at the target branch.

### 2. Concurrency Lock & 5-Minute Reservation TTL
- **Atomic Reservation**: Uses conditional atomic SQL updates:
  ```sql
  UPDATE inventory_balances
  SET reserved_qty = reserved_qty + :delta, updated_at = CURRENT_TIMESTAMP
  WHERE branch_id = :branchId AND listing_variant_id = :variantId
    AND (on_hand_qty - (reserved_qty + transfer_reserved_qty + damaged_qty)) >= :delta;
  ```
  Returns `INSUFFICIENT_STOCK` with HTTP 409 Conflict if insufficient stock is available.
- **5-Minute TTL**: Reservation holds stock with `expires_at = now() + 5 minutes`.
- **Payment Consumption**: Transitioning `PENDING` -> `CONSUMED` decrements both `on_hand_qty` and `reserved_qty`, writing `ONLINE_SALE_CONSUME` in `inventory_movements`.
- **Expiry Reaper**: A scheduled worker sweeps expired pending reservations, conditionally updating `PENDING` -> `RELEASED_EXPIRED`, decrementing `reserved_qty`, and writing `RESERVATION_RELEASE_EXPIRED`.

### 3. Immutable Inventory Movement Ledger
- **Table**: `inventory_movements` records every change with `quantity_delta`, `balance_after_on_hand`, `balance_after_reserved`, `balance_after_transfer_reserved`, and `balance_after_damaged`.
- **Trigger Immutability**: PostgreSQL trigger `trg_prevent_inventory_movement_mutation` blocks any `UPDATE` or `DELETE` on `inventory_movements`.
- **Idempotency Keys**: Moves support an optional `idempotency_key` indexed to prevent duplicate adjustments on client retries.

### 4. Branch-to-Branch Transfers Lifecycle
- **Tenant Scope**: Cross-tenant transfers are rejected at both API and trigger levels (`trg_check_stock_transfer_tenant`). Source and target branch must both belong to the initiating `vendor_id`.
- **State Machine**:
  - `REQUESTED`: Initial request created with line items (`stock_transfer_items`). No stock locked.
  - `APPROVED`: Source branch atomically locks `transfer_reserved_qty += requestedQty`.
  - `REJECTED`: Request rejected with reason. Zero inventory impact.
  - `CANCELLED`: Permitted from `REQUESTED` or `APPROVED` (releases `transfer_reserved_qty` back to source available stock). Dispatched transfers cannot be cancelled.
  - `DISPATCHED`: Source branch decrements `on_hand_qty` and `transfer_reserved_qty`. Target branch increments `in_transit_qty`.
  - `RECEIVED` / `PARTIALLY_RECEIVED` / `EXCEPTION`: Target branch decrements `in_transit_qty` and increments `on_hand_qty`. Damaged items increment `damaged_qty` (quarantine). Any shortages, damages, or excess create an `inventory_reconciliations` exception record (`TRANSFER_DAMAGED`, `TRANSFER_SHORTAGE`, `TRANSFER_EXCESS`).

### 5. Provider-Agnostic POS Integration
- **Configuration**: `pos_integration_configs` stores branch provider settings, sync mode (`WEBHOOK_PUSH`, `POLL_SYNC`, `HYBRID`), and cryptographic hashes of API keys and webhook secrets.
- **HMAC Signature Verification**: Webhook requests require an HMAC-SHA256 signature calculated over `${timestampHeader}.${rawPayload}` using the shared webhook secret, validated using constant-time `crypto.timingSafeEqual`.
- **Replay Protection**: Rejects requests where `|now - timestampHeader| > 300` seconds (5 minutes).
- **Deduplication**: Unique constraint `(config_id, external_event_id)` on `pos_sync_events` prevents double-posting sales or returns.
- **Unknown SKU Handling**: Events referencing unrecognized SKUs transition to `UNKNOWN_SKU` and create a `POS_UNKNOWN_SKU` reconciliation exception.

### 6. Bulk Inventory Imports (Two-Phase Commit)
- **Phase 1 (Preview)**: Upload CSV/Excel (`import_jobs`). Resolves SKUs against vendor variants, evaluates current vs proposed balances, checks for negative resulting balances or commitments, and stores `preview_summary_json` in status `PREVIEW_READY`. Zero database stock is modified.
- **Phase 2 (Confirmation)**: Explicit vendor confirmation endpoint commits all validated rows in an atomic transaction, updates `inventory_balances`, writes `IMPORT_BATCH_UPDATE` movements, and marks the job `COMPLETED`.

### 7. Inventory Reconciliation Audits & Exceptions
- **Physical Count Audits**: Periodic cycle counts compare counted stock against recorded `on_hand_qty`. Discrepancies generate `OPEN` records in `inventory_reconciliations`.
- **Resolution Actions**:
  - `ACCEPT_PHYSICAL_COUNT`: Adjusts `inventory_balances.on_hand_qty` to physical count, records `RECONCILIATION_CORRECTION` in `inventory_movements`, and marks exception `RESOLVED`.
  - `DISMISS_INVESTIGATED`: Preserves recorded balance, logs explanation notes, and marks exception `RESOLVED`.

---

## Verification & Compliance Evidence
1. **Physical Migrations**: Migration `20261102200000_part5_inventory_transfers_and_pos` applied to remote Supabase database, adding 3 new tables (`pos_integration_configs`, `pos_sync_events`, `inventory_reconciliations`) and 3 new columns on `inventory_balances`.
2. **PostgreSQL Security & RLS Suite**: All 33 live PostgreSQL tests passed against the remote Supabase database (`tests/runtime-security-rls.test.js`), including new tests for POS configs RLS (Test 30), movement immutability trigger (Test 31), cross-tenant balance trigger (Test 32), and cross-tenant transfer trigger (Test 33).
3. **Monolithic Test Suite**: Total monolithic tests increased to **382 PASS, 0 FAIL, 7 SKIPPED** across all 22 test suites in the repository.


# ONE KEEP — Part 5 Detailed Data Dictionary: Inventory, Stock Reservations, Transfers & POS

This document provides the complete, column-by-column data dictionary for all Part 5 tables, extended columns, constraints, and triggers in the ONE KEEP database.

---

# Domain 23: Inventory Balances & Concurrency Protection

### 1. `inventory_balances`
Physical on-hand, locked, and in-transit inventory position per branch and sellable SKU variant.
- **Physical Table**: `inventory_balances` | **Prisma Model**: `InventoryBalance`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Unique inventory balance UUID |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Unique composite `(branch_id, listing_variant_id)` | Tenant Location | Physical store/warehouse branch |
| `listing_variant_id` | `listingVariantId` | `UUID` | No | None | FK -> `listing_variants(id)` ON DELETE CASCADE | Index `(listing_variant_id)` | Catalog Link | Specific sellable variant SKU |
| `on_hand_qty` | `onHandQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `on_hand_qty >= 0` | None | Physical Balance | Total physical units in warehouse/branch |
| `reserved_qty` | `reservedQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `reserved_qty >= 0` | None | Active Commitments | Stock locked for 5-minute checkout sessions |
| `transfer_reserved_qty` | `transferReservedQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `transfer_reserved_qty >= 0` | None | Transfer Holds | Stock locked for approved outgoing branch transfers |
| `damaged_qty` | `damagedQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `damaged_qty >= 0` | None | Quarantine | Damaged/quarantined units (non-sellable) |
| `in_transit_qty` | `inTransitQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `in_transit_qty >= 0` | None | In-Transit | Incoming stock dispatched from another branch |
| `safety_stock_qty` | `safetyStockQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `safety_stock_qty >= 0` | None | Alert Threshold | Low stock warning threshold |
| `reorder_threshold_qty` | `reorderThresholdQty` | `DECIMAL(12, 3)` | No | `0.000` | None | None | Reorder Level | Automated reorder suggestion level |
| `reorder_target_qty` | `reorderTargetQty` | `DECIMAL(12, 3)` | No | `0.000` | None | None | Order Target | Target replenishment quantity |
| `last_movement_at` | `lastMovementAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Auditable | Timestamp of most recent stock adjustment |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Record creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Last update timestamp |

**Table Invariants & Triggers**:
- CHECK `chk_ib_balance`: `on_hand_qty >= (reserved_qty + transfer_reserved_qty + damaged_qty)`
- Trigger `trg_check_inventory_balance_tenant`: Strictly enforces that `branch_id.vendor_id` matches `listing_variant_id.listing.vendor_id`. Cross-tenant balances are blocked.

---

### 2. `inventory_movements`
Immutable, append-only financial and physical inventory movement ledger.
- **Physical Table**: `inventory_movements` | **Prisma Model**: `InventoryMovement`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Unique movement UUID |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index `(branch_id, created_at DESC)` | Branch Scope | Originating branch location |
| `listing_variant_id` | `listingVariantId` | `UUID` | No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | Index `(listing_variant_id, created_at DESC)` | Product Variant | SKU variant moved |
| `movement_type` | `movementType` | `VARCHAR(40)` | No | None | CHECK `chk_im_type` (19 types) | Index `(movement_type, created_at DESC)` | Classification | Reason for stock change |
| `quantity_delta` | `quantityDelta` | `DECIMAL(12, 3)` | No | `0.000` | None | None | Ledger Change | Positive, negative, or zero (for reservation holds) |
| `balance_after_on_hand` | `balanceAfterOnHand` | `DECIMAL(12, 3)` | No | None | None | None | Snapshot | Physical on-hand balance after movement |
| `balance_after_reserved` | `balanceAfterReserved` | `DECIMAL(12, 3)` | No | None | None | None | Snapshot | Active reservation balance after movement |
| `balance_after_transfer_reserved` | `balanceAfterTransferReserved` | `DECIMAL(12, 3)` | No | `0.000` | None | None | Snapshot | Transfer reserved balance after movement |
| `balance_after_damaged` | `balanceAfterDamaged` | `DECIMAL(12, 3)` | No | `0.000` | None | None | Snapshot | Damaged quarantine balance after movement |
| `reference_document_type` | `referenceDocumentType` | `VARCHAR(50)` | Yes | None | None | None | Correlation | `STOCK_RESERVATION`, `ORDER`, `STOCK_TRANSFER`, etc. |
| `reference_document_id` | `referenceDocumentId` | `VARCHAR(100)` | Yes | None | None | None | Correlation ID | External order or transfer correlation UUID |
| `reason` | `reason` | `TEXT` | Yes | None | None | None | Audit | Operational justification |
| `performed_by_user_id` | `performedByUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Actor | Staff user initiating movement |
| `idempotency_key` | `idempotencyKey` | `VARCHAR(100)` | Yes | None | None | Index `idx_im_idempotency` | Deduplication | Unique key preventing duplicate adjustments |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | Order Index | Immutable | Movement creation timestamp |

**Table Invariants & Triggers**:
- Trigger `trg_prevent_inventory_movement_mutation`: Strictly blocks `UPDATE` or `DELETE` on all rows.

---

### 3. `stock_reservations`
Ephemeral 5-minute stock holds preventing overselling during checkout.
- **Physical Table**: `stock_reservations` | **Prisma Model**: `StockReservation`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Unique reservation UUID |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index `(branch_id)` | Branch Scope | Branch fulfilling checkout |
| `listing_variant_id` | `listingVariantId` | `UUID` | No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | Index `(listing_variant_id)` | SKU | Item reserved |
| `checkout_session_id` | `checkoutSessionId` | `VARCHAR(100)` | No | None | None | Index `(checkout_session_id)` | Session | Correlated checkout session |
| `quantity` | `quantity` | `DECIMAL(12, 3)` | No | None | CHECK `quantity > 0` | None | Locked Amount | Quantity held |
| `reservation_status` | `reservationStatus` | `VARCHAR(30)` | No | `'PENDING'` | CHECK `IN ('PENDING', 'CONSUMED', 'RELEASED_EXPIRED', 'RELEASED_CANCELLED')` | Index `(reservation_status, expires_at)` | State Machine | Active or released state |
| `expires_at` | `expiresAt` | `TIMESTAMPTZ(6)` | No | None | None | Reaper Index | TTL | Absolute expiry timestamp (now + 5 mins) |
| `consumed_at` | `consumedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Fulfillment | When converted to confirmed order |
| `released_at` | `releasedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Release | When returned to sellable pool |
| `user_id` | `userId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Customer | Customer holding stock |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Last update timestamp |

---

# Domain 24: Branch-to-Branch Stock Transfers

### 4. `stock_transfers`
Inter-branch transfer requests, approvals, dispatch, and receipt.
- **Physical Table**: `stock_transfers` | **Prisma Model**: `StockTransfer`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Unique transfer UUID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE CASCADE | Index `(vendor_id, status)` | Tenant | Business entity owning transfer |
| `source_branch_id` | `sourceBranchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index `(source_branch_id)` | Origin | Dispatching branch |
| `target_branch_id` | `targetBranchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index `(target_branch_id)` | Destination | Receiving branch |
| `transfer_number` | `transferNumber` | `VARCHAR(50)` | No | None | Unique `(transfer_number)` | None | Reference | e.g. 'TRF-261102-ABC123' |
| `status` | `status` | `VARCHAR(30)` | No | `'REQUESTED'` | CHECK `chk_st_status` | Status Index | State Machine | `REQUESTED`, `APPROVED`, `DISPATCHED`, `RECEIVED`, `EXCEPTION`, `CANCELLED` |
| `requested_by_user_id` | `requestedByUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Staff | Requester user ID |
| `approved_by_user_id` | `approvedByUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Staff | Approver user ID |
| `dispatched_by_user_id` | `dispatchedByUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Staff | Dispatcher user ID |
| `received_by_user_id` | `receivedByUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Staff | Receiver user ID |
| `rejection_reason` | `rejectionReason` | `TEXT` | Yes | None | None | None | Notes | Explanation if rejected |
| `cancellation_reason` | `cancellationReason` | `TEXT` | Yes | None | None | None | Notes | Explanation if cancelled |
| `tracking_number` | `trackingNumber` | `VARCHAR(100)` | Yes | None | None | None | Logistics | Shipping tracking code |
| `carrier` | `carrier` | `VARCHAR(100)` | Yes | None | None | None | Logistics | Internal fleet or courier |
| `notes` | `notes` | `TEXT` | Yes | None | None | None | Notes | Operational instructions |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | Order Index | Immutable | Transfer creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Last update timestamp |

**Table Invariants & Triggers**:
- Trigger `trg_check_stock_transfer_tenant`: Strictly enforces that `source_branch_id.vendor_id` and `target_branch_id.vendor_id` both match `vendor_id`.

---

### 5. `stock_transfer_items`
Line item quantities, dispatches, receipts, and variance categories.
- **Physical Table**: `stock_transfer_items` | **Prisma Model**: `StockTransferItem`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Unique line item UUID |
| `transfer_id` | `transferId` | `UUID` | No | None | FK -> `stock_transfers(id)` ON DELETE CASCADE | Unique composite `(transfer_id, listing_variant_id)` | Header | Parent transfer |
| `listing_variant_id` | `listingVariantId` | `UUID` | No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | None | Variant | Item SKU transferred |
| `requested_qty` | `requestedQty` | `DECIMAL(12, 3)` | No | None | CHECK `requested_qty > 0` | None | Requirement | Quantity requested |
| `dispatched_qty` | `dispatchedQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `dispatched_qty >= 0` | None | Shipment | Quantity shipped |
| `received_qty` | `receivedQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `received_qty >= 0` | None | Receipt | Intact quantity received |
| `damaged_qty` | `damagedQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `damaged_qty >= 0` | None | Defect | Damaged in transit |
| `missing_qty` | `missingQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `missing_qty >= 0` | None | Shortage | Shortage during transit |
| `excess_qty` | `excessQty` | `DECIMAL(12, 3)` | No | `0.000` | CHECK `excess_qty >= 0` | None | Surplus | Unplanned excess units |
| `discrepancy_reason` | `discrepancyReason` | `TEXT` | Yes | None | None | None | Justification | Variance explanation |

---

# Domain 25: POS Integration Foundation

### 6. `pos_integration_configs`
Physical store POS software configuration and credentials.
- **Physical Table**: `pos_integration_configs` | **Prisma Model**: `PosIntegrationConfig`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Unique config UUID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE CASCADE | Index `(vendor_id, is_active)` | Tenant | Business entity |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Unique composite `(branch_id, provider_name)` | Location | Specific physical store |
| `provider_name` | `providerName` | `VARCHAR(50)` | No | None | None | None | Software | e.g. 'PETPOOJA', 'POSIST', 'SQUARE' |
| `sync_mode` | `syncMode` | `VARCHAR(30)` | No | `'WEBHOOK_PUSH'` | None | None | Protocol | `WEBHOOK_PUSH`, `POLL_SYNC`, `HYBRID` |
| `api_key_hash` | `apiKeyHash` | `VARCHAR(255)` | Yes | None | None | None | Hashed Secret | SHA-256 hash of API key |
| `webhook_secret_hash` | `webhookSecretHash` | `VARCHAR(255)` | Yes | None | None | None | Hashed Secret | SHA-256 hash of webhook signing secret |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | None | Status | Whether sync is active |
| `settings_json` | `settingsJson` | `JSONB` | No | `'{}'` | None | None | Configuration | Provider-specific terminal/printer mappings |
| `last_sync_at` | `lastSyncAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Telemetry | Last successful sync timestamp |
| `last_sync_status` | `lastSyncStatus` | `VARCHAR(30)` | Yes | None | None | None | Telemetry | 'SUCCESS', 'FAILED' |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Last update timestamp |

---

### 7. `pos_sync_events`
Inbound POS physical store sales, returns, and inventory sync event audit queue.
- **Physical Table**: `pos_sync_events` | **Prisma Model**: `PosSyncEvent`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Unique event UUID |
| `config_id` | `configId` | `UUID` | No | None | FK -> `pos_integration_configs(id)` ON DELETE CASCADE | Unique composite `(config_id, external_event_id)` | Provider Config | POS terminal config link |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE CASCADE | None | Tenant | Business entity |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Index `(branch_id, processing_status)` | Branch | Branch where transaction took place |
| `external_event_id` | `externalEventId` | `VARCHAR(100)` | No | None | None | Idempotency Key | POS bill/transaction ID (deduplication) |
| `event_type` | `eventType` | `VARCHAR(40)` | No | None | None | None | Event | `SALE`, `RETURN`, `INVENTORY_SYNC` |
| `external_sku` | `externalSku` | `VARCHAR(100)` | No | None | None | Index `(external_sku)` | Product ID | POS barcode / SKU string |
| `listing_variant_id` | `listingVariantId` | `UUID` | Yes | None | FK -> `listing_variants(id)` ON DELETE SET NULL | None | Catalog Variant | Resolved internal listing variant |
| `quantity_delta` | `quantityDelta` | `DECIMAL(12, 3)` | No | None | None | None | Units | Quantity delta |
| `raw_payload_json` | `rawPayloadJson` | `JSONB` | No | `'{}'` | None | None | Full Payload | Complete payload for auditing |
| `processing_status` | `processingStatus` | `VARCHAR(30)` | No | `'PENDING'` | None | None | State | `PENDING`, `COMPLETED`, `UNKNOWN_SKU`, `FAILED` |
| `failure_reason` | `failureReason` | `TEXT` | Yes | None | None | None | Error | Reason if processing failed |
| `processed_at` | `processedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Telemetry | Processing completion timestamp |
| `occurred_at` | `occurredAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | Order Index | Event Time | When the sale occurred at physical register |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Ingestion timestamp |

---

# Domain 26: Inventory Reconciliation & Exceptions

### 8. `inventory_reconciliations`
Cycle count variances, transfer shortages, and POS exception resolution workflows.
- **Physical Table**: `inventory_reconciliations` | **Prisma Model**: `InventoryReconciliationRecord`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Unique reconciliation record UUID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE CASCADE | Index `(vendor_id, status)` | Tenant | Business entity |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Index `(branch_id, status)` | Branch | Branch where variance detected |
| `listing_variant_id` | `listingVariantId` | `UUID` | No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | None | Variant | Item SKU with variance |
| `expected_qty` | `expectedQty` | `DECIMAL(12, 3)` | No | None | None | None | System Count | Expected on-hand units in system |
| `actual_qty` | `actualQty` | `DECIMAL(12, 3)` | No | None | None | None | Physical Count | Actual counted physical units |
| `discrepancy_delta` | `discrepancyDelta` | `DECIMAL(12, 3)` | No | None | None | None | Variance | `actual_qty - expected_qty` |
| `discrepancy_type` | `discrepancyType` | `VARCHAR(40)` | No | None | None | Index `(discrepancy_type)` | Classification | `CYCLE_COUNT_SURPLUS`, `CYCLE_COUNT_DEFICIT`, `TRANSFER_DAMAGED`, `TRANSFER_SHORTAGE`, `TRANSFER_EXCESS`, `POS_NEGATIVE_STOCK`, `POS_UNKNOWN_SKU` |
| `status` | `status` | `VARCHAR(30)` | No | `'OPEN'` | None | Status Index | State | `OPEN`, `RESOLVED`, `INVESTIGATING` |
| `resolution_notes` | `resolutionNotes` | `TEXT` | Yes | None | None | None | Audit | Operational rationale for resolution |
| `resolved_by_user_id` | `resolvedByUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Manager | Staff user approving resolution |
| `resolved_at` | `resolvedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Resolution | When discrepancy was resolved |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | Order Index | Immutable | Detection timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Last update timestamp |


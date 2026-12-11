-- =========================================================================
-- WYNKIE — Phase 4 POS & Ledger CHECK Constraint Synchronization
-- Forward-only additive extension of inventory_movements and
-- vendor_ledger_entries CHECK constraints for POS sales, returns, tax,
-- discounts, transfers, and group-commerce refund liability accounting.
-- =========================================================================

-- 1. Extend inventory_movements movement_type check constraint for POS operations
ALTER TABLE "inventory_movements" DROP CONSTRAINT IF EXISTS "chk_im_type";
ALTER TABLE "inventory_movements" ADD CONSTRAINT "chk_im_type" CHECK ("movement_type" IN (
  'OPENING_BALANCE',
  'PURCHASE_RECEIPT',
  'ONLINE_SALE_CONSUME',
  'OFFLINE_POS_SALE',
  'POS_SALE',
  'CUSTOMER_RETURN',
  'POS_RETURN_RESTOCK',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'MANUAL_ADJUSTMENT',
  'DAMAGE_WRITE_OFF',
  'EXPIRY_DISPOSAL',
  'RESERVATION_HOLD',
  'RESERVATION_RELEASE_EXPIRED',
  'RESERVATION_RELEASE_CANCELLED',
  'TRANSFER_RESERVE',
  'TRANSFER_RELEASE',
  'DAMAGED_QUARANTINE',
  'QUARANTINE_RESTORE',
  'POS_SYNC_ADJUSTMENT',
  'IMPORT_BATCH_UPDATE',
  'RECONCILIATION_CORRECTION'
));

-- 2. Synchronize inventory_movements quantity_delta check constraint with
--    transfer reservations, quarantine transitions, and POS damaged returns
ALTER TABLE "inventory_movements" DROP CONSTRAINT IF EXISTS "chk_im_delta";
ALTER TABLE "inventory_movements" ADD CONSTRAINT "chk_im_delta" CHECK (
  (
    "movement_type" IN (
      'RESERVATION_HOLD',
      'RESERVATION_RELEASE_EXPIRED',
      'RESERVATION_RELEASE_CANCELLED',
      'TRANSFER_RESERVE',
      'TRANSFER_RELEASE',
      'DAMAGED_QUARANTINE',
      'QUARANTINE_RESTORE'
    ) AND "quantity_delta" = 0
  ) OR (
    "movement_type" = 'DAMAGE_WRITE_OFF' AND "quantity_delta" <= 0
  ) OR (
    "movement_type" NOT IN (
      'RESERVATION_HOLD',
      'RESERVATION_RELEASE_EXPIRED',
      'RESERVATION_RELEASE_CANCELLED',
      'TRANSFER_RESERVE',
      'TRANSFER_RELEASE',
      'DAMAGED_QUARANTINE',
      'QUARANTINE_RESTORE',
      'DAMAGE_WRITE_OFF'
    ) AND "quantity_delta" <> 0
  )
);

-- 3. Extend vendor_ledger_entries account_type check constraint for POS & group commerce
ALTER TABLE "vendor_ledger_entries" DROP CONSTRAINT IF EXISTS "chk_vle_account";
ALTER TABLE "vendor_ledger_entries" ADD CONSTRAINT "chk_vle_account" CHECK ("account_type" IN (
  'ASSET_GATEWAY_CLEARING',
  'ASSET_POS_CASH_DRAWER',
  'ASSET_POS_CARD_TERMINAL',
  'LIABILITY_VENDOR_PAYABLE',
  'LIABILITY_REFUND_PAYABLE',
  'LIABILITY_CUSTOMER_REFUND_PAYABLE',
  'LIABILITY_DELIVERY_PAYABLE',
  'LIABILITY_DISPUTE_HOLD',
  'LIABILITY_TAX_PAYABLE',
  'REVENUE_PLATFORM_COMMISSION',
  'REVENUE_POS_SALES',
  'REVENUE_POS_SALES_RETURN',
  'EXPENSE_COMMISSION_CLAWBACK',
  'EXPENSE_PROMOTIONAL_SUBSIDY',
  'EXPENSE_VENDOR_DISCOUNT',
  'BANK_PAYOUT_CLEARING'
));

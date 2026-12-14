// =========================================================================
// ONE KEEP — Part 5 Test Suite: Inventory, Stock Reservations,
// Branch Transfers, POS Integration, Bulk Imports & Reconciliation
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const InventoryRepository = require('../src/repositories/InventoryRepository');
const StockTransferRepository = require('../src/repositories/StockTransferRepository');
const PosRepository = require('../src/repositories/PosRepository');
const InventoryImportRepository = require('../src/repositories/InventoryImportRepository');
const ReconciliationRepository = require('../src/repositories/ReconciliationRepository');
const InventoryService = require('../src/modules/inventory/inventory.service');
const { createApp } = require('../src/app');

/**
 * Creates an in-memory Prisma client simulator that accurately mirrors
 * PostgreSQL transactional semantics, conditional updates, check constraints,
 * and ledger immutability for Part 5 test execution.
 */
function createPart5MockPrisma() {
  const state = {
    vendors: new Map(),
    branches: new Map(),
    variants: new Map(),
    balances: new Map(),
    reservations: new Map(),
    movements: [],
    transfers: new Map(),
    transferItems: new Map(),
    posConfigs: new Map(),
    posEvents: new Map(),
    importJobs: new Map(),
    importRows: new Map(),
    reconciliations: new Map(),
  };

  const client = {
    state,
    vendorBranch: {
      findFirst: async ({ where }) => {
        for (const b of state.branches.values()) {
          let match = true;
          if (where.id && b.id !== where.id) match = false;
          if (where.vendorId && b.vendorId !== where.vendorId) match = false;
          if (match) return { ...b };
        }
        return null;
      },
    },
    listingVariant: {
      findFirst: async ({ where }) => {
        for (const v of state.variants.values()) {
          let match = true;
          const targetSku = where.vendorSku || where.sku;
          if (where.id && v.id !== where.id) match = false;
          if (targetSku && (v.vendorSku || v.sku) !== targetSku) match = false;
          if (where.listing && where.listing.vendorId) {
            if (v.vendorId !== where.listing.vendorId) match = false;
          }
          if (match) return { ...v, vendorSku: v.vendorSku || v.sku, variantTitle: v.variantTitle || v.title };
        }
        return null;
      },
      findMany: async ({ where }) => {
        const results = [];
        const skuFilter = where.vendorSku || where.sku;
        for (const v of state.variants.values()) {
          let match = true;
          if (skuFilter && skuFilter.in && !skuFilter.in.includes(v.vendorSku || v.sku)) match = false;
          if (where.listing && where.listing.vendorId && v.vendorId !== where.listing.vendorId) match = false;
          if (match) results.push({ ...v, vendorSku: v.vendorSku || v.sku, variantTitle: v.variantTitle || v.title });
        }
        return results;
      },
    },
    inventoryBalance: {
      findUnique: async ({ where, include }) => {
        const key = `${where.branchId_listingVariantId.branchId}:${where.branchId_listingVariantId.listingVariantId}`;
        const b = state.balances.get(key);
        if (!b) return null;
        if (!include) return { ...b };
        const branch = state.branches.get(b.branchId) || { id: b.branchId, vendorId: vendorA };
        const v = state.variants.get(b.listingVariantId) || { id: b.listingVariantId, vendorId: branch.vendorId };
        return {
          ...b,
          branch,
          listingVariant: { id: v.id, listingId: v.listingId || null, listing: { id: v.listingId || null, vendorId: v.vendorId } },
        };
      },
      delete: async ({ where }) => {
        const key = `${where.branchId_listingVariantId.branchId}:${where.branchId_listingVariantId.listingVariantId}`;
        const existing = state.balances.get(key);
        state.balances.delete(key);
        return existing || null;
      },
      findMany: async ({ where }) => {
        const results = [];
        for (const b of state.balances.values()) {
          let match = true;
          if (where.branchId && b.branchId !== where.branchId) match = false;
          if (where.listingVariantId) {
            if (typeof where.listingVariantId === 'object' && where.listingVariantId.in) {
              if (!where.listingVariantId.in.includes(b.listingVariantId)) match = false;
            } else if (b.listingVariantId !== where.listingVariantId) {
              match = false;
            }
          }
          if (match) {
            const branch = state.branches.get(b.branchId) || { id: b.branchId, name: 'Main Branch', branchCode: 'B01', vendorId: 'v1' };
            const variant = state.variants.get(b.listingVariantId) || { id: b.listingVariantId, sku: 'SKU-1', title: 'Test Variant', mrp: 100, sellingPrice: 90 };
            results.push({ ...b, branch, variant });
          }
        }
        return results;
      },
      count: async ({ where }) => {
        let cnt = 0;
        for (const b of state.balances.values()) {
          if (where.branchId && b.branchId !== where.branchId) continue;
          cnt++;
        }
        return cnt;
      },
      create: async ({ data }) => {
        const id = data.id || `bal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = {
          id,
          branchId: data.branchId,
          listingVariantId: data.listingVariantId,
          onHandQty: new Prisma.Decimal(data.onHandQty || 0),
          reservedQty: new Prisma.Decimal(data.reservedQty || 0),
          transferReservedQty: new Prisma.Decimal(data.transferReservedQty || 0),
          damagedQty: new Prisma.Decimal(data.damagedQty || 0),
          inTransitQty: new Prisma.Decimal(data.inTransitQty || 0),
          safetyStockQty: new Prisma.Decimal(data.safetyStockQty || 0),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.balances.set(`${data.branchId}:${data.listingVariantId}`, record);
        return { ...record };
      },
    },
    stockReservation: {
      findUnique: async ({ where }) => {
        const r = state.reservations.get(where.id);
        return r ? { ...r } : null;
      },
      findMany: async ({ where, take }) => {
        const results = [];
        for (const r of state.reservations.values()) {
          if (where.reservationStatus && r.reservationStatus !== where.reservationStatus) continue;
          if (where.expiresAt && where.expiresAt.lt && !(r.expiresAt < where.expiresAt.lt)) continue;
          results.push({ ...r });
          if (take && results.length >= take) break;
        }
        return results;
      },
      create: async ({ data }) => {
        const id = data.id || `res-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const record = {
          id,
          ...data,
          quantity: new Prisma.Decimal(data.quantity),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.reservations.set(id, record);
        return { ...record };
      },
    },
    inventoryMovement: {
      create: async ({ data }) => {
        const id = `mov-${state.movements.length + 1}`;
        const record = {
          id,
          ...data,
          quantityDelta: new Prisma.Decimal(data.quantityDelta || 0),
          balanceAfterOnHand: new Prisma.Decimal(data.balanceAfterOnHand || 0),
          balanceAfterReserved: new Prisma.Decimal(data.balanceAfterReserved || 0),
          balanceAfterTransferReserved: new Prisma.Decimal(data.balanceAfterTransferReserved || 0),
          balanceAfterDamaged: new Prisma.Decimal(data.balanceAfterDamaged || 0),
          createdAt: new Date(),
        };
        state.movements.push(record);
        return record;
      },
      findFirst: async ({ where }) => {
        if (where.idempotencyKey) {
          const found = state.movements.find((m) => m.idempotencyKey === where.idempotencyKey);
          return found ? { ...found } : null;
        }
        return null;
      },
      findMany: async ({ where, take, skip = 0 }) => {
        const filtered = state.movements.filter((m) => {
          if (where.branchId && m.branchId !== where.branchId) return false;
          if (where.listingVariantId && m.listingVariantId !== where.listingVariantId) return false;
          if (where.movementType && m.movementType !== where.movementType) return false;
          return true;
        });
        return filtered.slice(skip, skip + (take || 50));
      },
      count: async ({ where }) => {
        return state.movements.filter((m) => {
          if (where.branchId && m.branchId !== where.branchId) return false;
          return true;
        }).length;
      },
    },
    stockTransfer: {
      findFirst: async ({ where }) => {
        const t = state.transfers.get(where.id);
        if (!t) return null;
        if (where.vendorId && t.vendorId !== where.vendorId) return null;
        const items = Array.from(state.transferItems.values()).filter((ti) => ti.transferId === t.id);
        return { ...t, items };
      },
      findMany: async ({ where, take, skip = 0 }) => {
        const results = [];
        for (const t of state.transfers.values()) {
          if (where.vendorId && t.vendorId !== where.vendorId) continue;
          if (where.status && t.status !== where.status) continue;
          const items = Array.from(state.transferItems.values()).filter((ti) => ti.transferId === t.id);
          results.push({ ...t, items });
        }
        return results.slice(skip, skip + (take || 50));
      },
      count: async ({ where }) => {
        let cnt = 0;
        for (const t of state.transfers.values()) {
          if (where.vendorId && t.vendorId !== where.vendorId) continue;
          if (where.status && t.status !== where.status) continue;
          cnt++;
        }
        return cnt;
      },
      create: async ({ data, include }) => {
        const id = data.id || `trf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = {
          id,
          vendorId: data.vendorId,
          sourceBranchId: data.sourceBranchId,
          targetBranchId: data.targetBranchId,
          transferNumber: data.transferNumber,
          status: data.status,
          requestedByUserId: data.requestedByUserId,
          notes: data.notes,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.transfers.set(id, record);

        const items = [];
        if (data.items && data.items.create) {
          for (const itemData of data.items.create) {
            const itemId = `ti-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const itemRecord = {
              id: itemId,
              transferId: id,
              listingVariantId: itemData.listingVariantId,
              requestedQty: new Prisma.Decimal(itemData.requestedQty),
              dispatchedQty: new Prisma.Decimal(itemData.dispatchedQty || 0),
              receivedQty: new Prisma.Decimal(itemData.receivedQty || 0),
              damagedQty: new Prisma.Decimal(itemData.damagedQty || 0),
              missingQty: new Prisma.Decimal(itemData.missingQty || 0),
              excessQty: new Prisma.Decimal(itemData.excessQty || 0),
            };
            state.transferItems.set(itemId, itemRecord);
            items.push(itemRecord);
          }
        }

        return { ...record, items };
      },
      update: async ({ where, data }) => {
        const t = state.transfers.get(where.id);
        if (!t) throw new Error('Transfer not found');
        Object.assign(t, data, { updatedAt: new Date() });
        const items = Array.from(state.transferItems.values()).filter((ti) => ti.transferId === t.id);
        return { ...t, items };
      },
    },
    stockTransferItem: {
      update: async ({ where, data }) => {
        const ti = state.transferItems.get(where.id);
        if (!ti) throw new Error('Transfer item not found');
        Object.assign(ti, data);
        return { ...ti };
      },
    },
    posIntegrationConfig: {
      upsert: async ({ where, create, update }) => {
        const key = `${where.branchId_providerName.branchId}:${where.branchId_providerName.providerName}`;
        let cfg = state.posConfigs.get(key);
        if (!cfg) {
          cfg = {
            id: `poscfg-${Date.now()}`,
            ...create,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          state.posConfigs.set(key, cfg);
        } else {
          Object.assign(cfg, update, { updatedAt: new Date() });
        }
        return { ...cfg };
      },
      update: async ({ where, data }) => {
        for (const cfg of state.posConfigs.values()) {
          if (cfg.id === where.id) {
            Object.assign(cfg, data, { updatedAt: new Date() });
            return { ...cfg };
          }
        }
        return null;
      },
    },
    posSyncEvent: {
      findUnique: async ({ where }) => {
        for (const e of state.posEvents.values()) {
          if (e.configId === where.configId_externalEventId.configId && e.externalEventId === where.configId_externalEventId.externalEventId) {
            return { ...e };
          }
        }
        return null;
      },
      create: async ({ data }) => {
        const id = `posevt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = {
          id,
          ...data,
          createdAt: new Date(),
        };
        state.posEvents.set(id, record);
        return { ...record };
      },
      findMany: async ({ where, take, skip = 0 }) => {
        const results = Array.from(state.posEvents.values());
        return results.slice(skip, skip + (take || 50));
      },
      count: async () => state.posEvents.size,
    },
    importJob: {
      findFirst: async ({ where }) => {
        const j = state.importJobs.get(where.id);
        if (!j) return null;
        if (where.vendorId && j.vendorId !== where.vendorId) return null;
        const rows = Array.from(state.importRows.values()).filter((r) => r.importJobId === j.id);
        return { ...j, rows };
      },
      create: async ({ data }) => {
        const id = `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = {
          id,
          vendorId: data.vendorId,
          branchId: data.branchId || null,
          jobType: data.jobType,
          totalRows: data.totalRows,
          processedRows: data.processedRows,
          successfulRows: data.successfulRows,
          failedRows: data.failedRows,
          status: data.status,
          previewSummaryJson: data.previewSummaryJson,
          createdByUserId: data.createdByUserId,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.importJobs.set(id, record);

        if (data.rows && data.rows.create) {
          for (const r of data.rows.create) {
            const rowId = `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            state.importRows.set(rowId, {
              id: rowId,
              importJobId: id,
              rowIndex: r.rowIndex,
              rawDataJson: r.rawDataJson,
              status: r.status,
              validationErrorsJson: r.validationErrorsJson,
            });
          }
        }

        return { ...record };
      },
      update: async ({ where, data }) => {
        const j = state.importJobs.get(where.id);
        if (!j) throw new Error('Job not found');
        Object.assign(j, data, { updatedAt: new Date() });
        return { ...j };
      },
      findMany: async ({ take, skip = 0 }) => {
        return Array.from(state.importJobs.values()).slice(skip, skip + (take || 50));
      },
      count: async () => state.importJobs.size,
    },
    importRow: {
      update: async ({ where, data }) => {
        const r = state.importRows.get(where.id);
        if (!r) throw new Error('Row not found');
        Object.assign(r, data);
        return { ...r };
      },
    },
    inventoryReconciliationRecord: {
      create: async ({ data }) => {
        const id = `recon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const record = {
          id,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.reconciliations.set(id, record);
        return { ...record };
      },
      findFirst: async ({ where }) => {
        const r = state.reconciliations.get(where.id);
        if (!r) return null;
        if (where.vendorId && r.vendorId !== where.vendorId) return null;
        return { ...r };
      },
      update: async ({ where, data }) => {
        const r = state.reconciliations.get(where.id);
        if (!r) throw new Error('Reconciliation record not found');
        Object.assign(r, data, { updatedAt: new Date() });
        return { ...r };
      },
      findMany: async ({ where, take, skip = 0 }) => {
        const results = [];
        for (const r of state.reconciliations.values()) {
          if (where.vendorId && r.vendorId !== where.vendorId) continue;
          if (where.status && r.status !== where.status) continue;
          results.push({ ...r });
        }
        return results.slice(skip, skip + (take || 50));
      },
      count: async ({ where }) => {
        let cnt = 0;
        for (const r of state.reconciliations.values()) {
          if (where.vendorId && r.vendorId !== where.vendorId) continue;
          if (where.status && r.status !== where.status) continue;
          cnt++;
        }
        return cnt;
      },
    },
    $transaction: async (fn) => {
      return fn(client);
    },
    $executeRaw: async (queryParts, ...values) => {
      const sql = queryParts.strings ? queryParts.strings.join('?') : String(queryParts);

      // 1. Stock reservation status transitions
      if (sql.includes('UPDATE stock_reservations')) {
        let targetStatus = null;
        if (sql.includes("'CONSUMED'")) targetStatus = 'CONSUMED';
        else if (sql.includes("'RELEASED_EXPIRED'")) targetStatus = 'RELEASED_EXPIRED';
        else if (sql.includes("'RELEASED_CANCELLED'")) targetStatus = 'RELEASED_CANCELLED';

        const resId = values[0];
        const res = state.reservations.get(resId);
        if (res && res.reservationStatus === 'PENDING') {
          res.reservationStatus = targetStatus;
          if (targetStatus === 'CONSUMED') res.consumedAt = new Date();
          else res.releasedAt = new Date();
          res.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 2. Reserve stock increment: (on_hand_qty - (reserved_qty + transfer_reserved_qty + damaged_qty)) >= requestedQty
      if (sql.includes('UPDATE inventory_balances') && sql.includes('reserved_qty = reserved_qty +')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);

        if (!bal) return 0;
        const committed = bal.reservedQty.add(bal.transferReservedQty).add(bal.damagedQty);
        const available = bal.onHandQty.sub(committed);

        if (available.gte(qty)) {
          bal.reservedQty = bal.reservedQty.add(qty);
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 3. Transfer reserve increment at source branch
      if (sql.includes('UPDATE inventory_balances') && sql.includes('transfer_reserved_qty = transfer_reserved_qty +')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);

        if (!bal) return 0;
        const committed = bal.reservedQty.add(bal.transferReservedQty).add(bal.damagedQty);
        const available = bal.onHandQty.sub(committed);

        if (available.gte(qty)) {
          bal.transferReservedQty = bal.transferReservedQty.add(qty);
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 4. Release transfer reservation
      if (sql.includes('UPDATE inventory_balances') && sql.includes('transfer_reserved_qty = GREATEST(0, transfer_reserved_qty -')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        bal.transferReservedQty = Prisma.Decimal.max(new Prisma.Decimal(0), bal.transferReservedQty.sub(qty));
        bal.updatedAt = new Date();
        return 1;
      }

      // 5. Dispatch transfer: decrement on_hand and transfer_reserved at source
      if (sql.includes('UPDATE inventory_balances') && sql.includes('transfer_reserved_qty = transfer_reserved_qty -') && sql.includes('on_hand_qty = on_hand_qty -')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[2];
        const listingVariantId = values[3];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        if (bal.transferReservedQty.gte(qty) && bal.onHandQty.gte(qty)) {
          bal.onHandQty = bal.onHandQty.sub(qty);
          bal.transferReservedQty = bal.transferReservedQty.sub(qty);
          bal.lastMovementAt = new Date();
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 6. Receive transfer at target: decrement in_transit, increment on_hand & damaged
      if (sql.includes('UPDATE inventory_balances') && sql.includes('in_transit_qty = GREATEST(0, in_transit_qty -') && sql.includes('on_hand_qty = on_hand_qty +')) {
        const requested = new Prisma.Decimal(values[0]);
        const received = new Prisma.Decimal(values[1]);
        const excess = new Prisma.Decimal(values[2]);
        const damaged = new Prisma.Decimal(values[3]);
        const damaged2 = new Prisma.Decimal(values[4]);
        const branchId = values[5];
        const listingVariantId = values[6];

        const key = `${branchId}:${listingVariantId}`;
        let bal = state.balances.get(key);
        if (!bal) {
          bal = {
            id: `bal-${Date.now()}`,
            branchId,
            listingVariantId,
            onHandQty: new Prisma.Decimal(0),
            reservedQty: new Prisma.Decimal(0),
            transferReservedQty: new Prisma.Decimal(0),
            damagedQty: new Prisma.Decimal(0),
            inTransitQty: requested,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          state.balances.set(key, bal);
        }

        bal.inTransitQty = Prisma.Decimal.max(new Prisma.Decimal(0), bal.inTransitQty.sub(requested));
        bal.onHandQty = bal.onHandQty.add(received).add(excess).add(damaged);
        bal.damagedQty = bal.damagedQty.add(damaged);
        bal.lastMovementAt = new Date();
        bal.updatedAt = new Date();
        return 1;
      }

      // 7. Upsert target branch in-transit during dispatch
      if (sql.includes('INSERT INTO inventory_balances') && sql.includes('in_transit_qty')) {
        const branchId = values[0];
        const listingVariantId = values[1];
        const qty = new Prisma.Decimal(values[2]);
        const key = `${branchId}:${listingVariantId}`;
        let bal = state.balances.get(key);
        if (!bal) {
          bal = {
            id: `bal-${Date.now()}`,
            branchId,
            listingVariantId,
            onHandQty: new Prisma.Decimal(0),
            reservedQty: new Prisma.Decimal(0),
            transferReservedQty: new Prisma.Decimal(0),
            damagedQty: new Prisma.Decimal(0),
            inTransitQty: qty,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          state.balances.set(key, bal);
        } else {
          bal.inTransitQty = bal.inTransitQty.add(qty);
          bal.updatedAt = new Date();
        }
        return 1;
      }

      // 8. Consume stock: decrement on_hand_qty and reserved_qty
      if (sql.includes('UPDATE inventory_balances') && sql.includes('on_hand_qty = on_hand_qty -') && sql.includes('reserved_qty = reserved_qty -')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[2];
        const listingVariantId = values[3];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        bal.onHandQty = bal.onHandQty.sub(qty);
        bal.reservedQty = bal.reservedQty.sub(qty);
        bal.lastMovementAt = new Date();
        bal.updatedAt = new Date();
        return 1;
      }

      // 9. Release stock: decrement reserved_qty
      if (sql.includes('UPDATE inventory_balances') && sql.includes('reserved_qty = GREATEST(0, reserved_qty -')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        bal.reservedQty = Prisma.Decimal.max(new Prisma.Decimal(0), bal.reservedQty.sub(qty));
        bal.updatedAt = new Date();
        return 1;
      }

      // 10. Manual adjustments
      if (sql.includes('UPDATE inventory_balances') && sql.includes('on_hand_qty = on_hand_qty +')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        const newOnHand = bal.onHandQty.add(qty);
        const locked = bal.reservedQty.add(bal.transferReservedQty).add(bal.damagedQty);
        if (newOnHand.gte(locked)) {
          bal.onHandQty = newOnHand;
          bal.lastMovementAt = new Date();
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 11. Damaged quarantine
      if (sql.includes('UPDATE inventory_balances') && sql.includes('damaged_qty = damaged_qty +')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        const committed = bal.reservedQty.add(bal.transferReservedQty).add(bal.damagedQty);
        const available = bal.onHandQty.sub(committed);
        if (available.gte(qty)) {
          bal.damagedQty = bal.damagedQty.add(qty);
          bal.lastMovementAt = new Date();
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 12. Quarantine restore
      if (sql.includes('UPDATE inventory_balances') && sql.includes('damaged_qty = damaged_qty -') && !sql.includes('on_hand_qty = on_hand_qty -')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        if (bal.damagedQty.gte(qty)) {
          bal.damagedQty = bal.damagedQty.sub(qty);
          bal.lastMovementAt = new Date();
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 13. Damage write-off
      if (sql.includes('UPDATE inventory_balances') && sql.includes('on_hand_qty = on_hand_qty -') && sql.includes('damaged_qty = damaged_qty -')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[2];
        const listingVariantId = values[3];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        if (bal.damagedQty.gte(qty) && bal.onHandQty.gte(qty)) {
          bal.onHandQty = bal.onHandQty.sub(qty);
          bal.damagedQty = bal.damagedQty.sub(qty);
          bal.lastMovementAt = new Date();
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 14. Expiry disposal
      if (sql.includes('UPDATE inventory_balances') && sql.includes('on_hand_qty = on_hand_qty -') && !sql.includes('damaged_qty = damaged_qty -') && !sql.includes('reserved_qty')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        const committed = bal.reservedQty.add(bal.transferReservedQty).add(bal.damagedQty);
        const available = bal.onHandQty.sub(committed);
        if (available.gte(qty)) {
          bal.onHandQty = bal.onHandQty.sub(qty);
          bal.lastMovementAt = new Date();
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 15. POS Sale: decrement on_hand_qty GREATEST(0, on_hand_qty - saleQty)
      if (sql.includes('UPDATE inventory_balances') && sql.includes('on_hand_qty = GREATEST(0, on_hand_qty -')) {
        const qty = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        bal.onHandQty = Prisma.Decimal.max(new Prisma.Decimal(0), bal.onHandQty.sub(qty));
        bal.lastMovementAt = new Date();
        bal.updatedAt = new Date();
        return 1;
      }

      // 16. Absolute set balance (for bulk import and reconciliation)
      if (sql.includes('UPDATE inventory_balances') && sql.includes('on_hand_qty =') && !sql.includes('on_hand_qty +') && !sql.includes('on_hand_qty -')) {
        const targetOnHand = new Prisma.Decimal(values[0]);
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);
        if (!bal) return 0;
        const locked = bal.reservedQty.add(bal.transferReservedQty).add(bal.damagedQty);
        if (targetOnHand.gte(locked)) {
          bal.onHandQty = targetOnHand;
          bal.lastMovementAt = new Date();
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      return 1;
    },
  };

  return client;
}

describe('ONE KEEP — Part 5: Inventory, Stock Reservations, Transfers & POS', () => {
  let mockPrisma;
  let inventoryRepo;
  let stockTransferRepo;
  let posRepo;
  let importRepo;
  let reconciliationRepo;
  let service;

  const vendorA = '00000000-0000-0000-0000-000000000001';
  const vendorB = '00000000-0000-0000-0000-000000000002';
  const branchA1 = '11111111-1111-1111-1111-111111111111';
  const branchA2 = '11111111-1111-1111-1111-111111111112';
  const branchB1 = '22222222-2222-2222-2222-222222222221';
  const variant1 = '33333333-3333-3333-3333-333333333331';
  const variant2 = '33333333-3333-3333-3333-333333333332';
  const user1 = '44444444-4444-4444-4444-444444444441';

  beforeEach(() => {
    mockPrisma = createPart5MockPrisma();

    // Populate baseline vendor & branch topology
    mockPrisma.state.branches.set(branchA1, { id: branchA1, vendorId: vendorA, name: 'Vendor A Flagship', branchCode: 'VA-01' });
    mockPrisma.state.branches.set(branchA2, { id: branchA2, vendorId: vendorA, name: 'Vendor A West', branchCode: 'VA-02' });
    mockPrisma.state.branches.set(branchB1, { id: branchB1, vendorId: vendorB, name: 'Vendor B Main', branchCode: 'VB-01' });

    // Populate listing variants
    mockPrisma.state.variants.set(variant1, { id: variant1, vendorId: vendorA, sku: 'VA-SKU-100', title: 'Organic Basmati Rice (1kg)' });
    mockPrisma.state.variants.set(variant2, { id: variant2, vendorId: vendorA, sku: 'VA-SKU-200', title: 'Cold-Pressed Mustard Oil (1L)' });

    inventoryRepo = new InventoryRepository(mockPrisma);
    stockTransferRepo = new StockTransferRepository(mockPrisma);
    posRepo = new PosRepository(mockPrisma);
    importRepo = new InventoryImportRepository(mockPrisma);
    reconciliationRepo = new ReconciliationRepository(mockPrisma);

    service = new InventoryService({
      prisma: mockPrisma,
      inventoryRepo,
      stockTransferRepo,
      posRepo,
      importRepo,
      reconciliationRepo,
    });
  });

  // ==========================================
  // SECTION 1: DECIMAL PRECISION & CONSTRAINTS
  // ==========================================
  describe('1. Decimal Precision & Balance Invariants', () => {
    it('supports 3-decimal fractional/weighted inventory quantities (e.g. 1.250 kg)', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('10.250'),
          reservedQty: new Prisma.Decimal('1.500'),
          transferReservedQty: new Prisma.Decimal('0.750'),
          damagedQty: new Prisma.Decimal('0.000'),
          inTransitQty: new Prisma.Decimal('0.000'),
        },
      });

      const res = await inventoryRepo.getBranchInventory({ branchId: branchA1 });
      assert.strictEqual(res.items.length, 1);
      const item = res.items[0];
      assert.strictEqual(item.onHandQty.toString(), '10.25');
      assert.strictEqual(item.reservedQty.toString(), '1.5');
      assert.strictEqual(item.transferReservedQty.toString(), '0.75');
      // Available = 10.250 - 1.500 - 0.750 = 8.000
      assert.strictEqual(item.availableQty.toString(), '8');
    });

    it('enforces available stock calculation considering transfer_reserved and damaged quantities', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('20.000'),
          reservedQty: new Prisma.Decimal('5.000'),
          transferReservedQty: new Prisma.Decimal('3.000'),
          damagedQty: new Prisma.Decimal('2.000'),
        },
      });

      // Total committed = 5 + 3 + 2 = 10. Available = 10.
      // Attempting to reserve 11 must fail with INSUFFICIENT_STOCK
      const failRes = await inventoryRepo.atomicReserveStock({
        branchId: branchA1,
        listingVariantId: variant1,
        requestedQty: '11.000',
        checkoutSessionId: 'cs_test_overflow',
      });
      assert.strictEqual(failRes.success, false);
      assert.strictEqual(failRes.error, 'INSUFFICIENT_STOCK');

      // Attempting to reserve exactly 10 must succeed
      const passRes = await inventoryRepo.atomicReserveStock({
        branchId: branchA1,
        listingVariantId: variant1,
        requestedQty: '10.000',
        checkoutSessionId: 'cs_test_exact',
      });
      assert.strictEqual(passRes.success, true);
    });
  });

  // ==========================================
  // SECTION 2: CONCURRENCY & ZERO-OVERSELLING
  // ==========================================
  describe('2. Atomic Reservations & Concurrency Protection', () => {
    it('guarantees 0-overselling under 50 concurrent requests competing for 10 units', async () => {
      // Setup balance with 10 units
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('10.000'),
          reservedQty: new Prisma.Decimal('0.000'),
        },
      });

      // Launch 50 concurrent 1-unit reservation requests
      const concurrentRequests = Array.from({ length: 50 }, (_, i) =>
        inventoryRepo.atomicReserveStock({
          branchId: branchA1,
          listingVariantId: variant1,
          requestedQty: '1.000',
          checkoutSessionId: `cs_race_${i}`,
        })
      );

      const results = await Promise.all(concurrentRequests);
      const successes = results.filter((r) => r.success);
      const failures = results.filter((r) => !r.success);

      assert.strictEqual(successes.length, 10, 'Exactly 10 requests must succeed');
      assert.strictEqual(failures.length, 40, 'Exactly 40 requests must receive insufficient stock error');

      // Verify balance state: reserved = 10.000, available = 0
      const finalBal = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(finalBal.reservedQty.toString(), '10');
      assert.strictEqual(finalBal.onHandQty.toString(), '10');
    });

    it('enforces 5-minute TTL on reservations and allows reaper to release expired stock', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('5.000'),
          reservedQty: new Prisma.Decimal('0.000'),
        },
      });

      const res = await inventoryRepo.atomicReserveStock({
        branchId: branchA1,
        listingVariantId: variant1,
        requestedQty: '3.000',
        checkoutSessionId: 'cs_ttl_test',
        ttlMinutes: 5,
      });

      assert.strictEqual(res.success, true);
      const reservation = mockPrisma.state.reservations.get(res.reservationId);
      const fiveMinsMs = 5 * 60 * 1000;
      const expectedExpiry = Date.now() + fiveMinsMs;
      assert.ok(Math.abs(reservation.expiresAt.getTime() - expectedExpiry) < 5000);

      // Simulate expiry by backdating expiresAt
      reservation.expiresAt = new Date(Date.now() - 10000);

      // Run reaper sweep
      const sweepRes = await inventoryRepo.releaseExpiredReservations(100);
      assert.strictEqual(sweepRes.releasedCount, 1);

      // Verify stock restored
      const restoredBal = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(restoredBal.reservedQty.toString(), '0');

      // Verify audit movement created
      const reaperMov = mockPrisma.state.movements.find((m) => m.movementType === 'RESERVATION_RELEASE_EXPIRED');
      assert.ok(reaperMov);
      assert.strictEqual(reaperMov.referenceDocumentId, res.reservationId);
    });

    it('consumes reservation upon checkout payment fulfillment and decrements on-hand', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('10.000'),
          reservedQty: new Prisma.Decimal('0.000'),
        },
      });

      const res = await inventoryRepo.atomicReserveStock({
        branchId: branchA1,
        listingVariantId: variant1,
        requestedQty: '2.000',
        checkoutSessionId: 'cs_consume_test',
      });

      const consumeRes = await inventoryRepo.consumeReservation({
        reservationId: res.reservationId,
        referenceOrderId: 'ord_12345',
        performedByUserId: user1,
        allowInternalFulfillment: true,
      });

      assert.strictEqual(consumeRes.success, true);

      // Verify balance: on_hand = 8, reserved = 0
      const bal = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(bal.onHandQty.toString(), '8');
      assert.strictEqual(bal.reservedQty.toString(), '0');

      // Verify movement
      const mov = mockPrisma.state.movements.find((m) => m.movementType === 'ONLINE_SALE_CONSUME');
      assert.ok(mov);
      assert.strictEqual(mov.quantityDelta.toString(), '-2');
      assert.strictEqual(mov.referenceDocumentId, 'ord_12345');
    });
  });

  // ==========================================
  // SECTION 3: STOCK ADJUSTMENTS & MOVEMENTS
  // ==========================================
  describe('3. Stock Adjustments & Immutable Movement Ledger', () => {
    it('applies manual adjustments, quarantine, restore, and write-off', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('20.000'),
          reservedQty: new Prisma.Decimal('0.000'),
          damagedQty: new Prisma.Decimal('0.000'),
        },
      });

      // 1. DAMAGED_QUARANTINE: quarantine 5 units
      const qRes = await inventoryRepo.adjustStock({
        branchId: branchA1,
        listingVariantId: variant1,
        adjustmentType: 'DAMAGED_QUARANTINE',
        quantityDelta: '5.000',
        reason: 'Water damage during storage',
      });
      assert.strictEqual(qRes.balance.damagedQty.toString(), '5');
      assert.strictEqual(qRes.balance.availableQty.toString(), '15');

      // 2. QUARANTINE_RESTORE: restore 2 units after inspection
      const rRes = await inventoryRepo.adjustStock({
        branchId: branchA1,
        listingVariantId: variant1,
        adjustmentType: 'QUARANTINE_RESTORE',
        quantityDelta: '2.000',
        reason: 'Inspected and certified undamaged',
      });
      assert.strictEqual(rRes.balance.damagedQty.toString(), '3');
      assert.strictEqual(rRes.balance.availableQty.toString(), '17');

      // 3. DAMAGE_WRITE_OFF: write off remaining 3 damaged units
      const wRes = await inventoryRepo.adjustStock({
        branchId: branchA1,
        listingVariantId: variant1,
        adjustmentType: 'DAMAGE_WRITE_OFF',
        quantityDelta: '3.000',
        reason: 'Disposed of damaged goods',
      });
      assert.strictEqual(wRes.balance.damagedQty.toString(), '0');
      assert.strictEqual(wRes.balance.onHandQty.toString(), '17');
      assert.strictEqual(wRes.balance.availableQty.toString(), '17');
    });

    it('enforces idempotency key on stock adjustments preventing duplicate executions', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('50.000'),
        },
      });

      const key = 'adj-idempotency-test-001';

      // First execution
      const res1 = await inventoryRepo.adjustStock({
        branchId: branchA1,
        listingVariantId: variant1,
        adjustmentType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '10.000',
        reason: 'Cycle count add',
        idempotencyKey: key,
      });
      assert.strictEqual(res1.success, true);
      assert.strictEqual(res1.balance.onHandQty.toString(), '60');

      // Duplicate execution with same idempotency key
      const res2 = await inventoryRepo.adjustStock({
        branchId: branchA1,
        listingVariantId: variant1,
        adjustmentType: 'MANUAL_ADJUSTMENT',
        quantityDelta: '10.000',
        reason: 'Cycle count add duplicate',
        idempotencyKey: key,
      });
      assert.strictEqual(res2.success, true);
      assert.strictEqual(res2.isDuplicate, true);
      // Balance must NOT have been incremented again
      assert.strictEqual(res2.balance.onHandQty.toString(), '60');
    });

    it('accepts negative delta for DAMAGE_WRITE_OFF and rejects invalid adjustments with HTTP 400 AppError instead of 500', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('20.000'),
          reservedQty: new Prisma.Decimal('1.000'),
          damagedQty: new Prisma.Decimal('4.000'),
        },
      });

      const writeOff = await service.adjustStock({
        branchId: branchA1,
        listingVariantId: variant1,
        adjustmentType: 'DAMAGE_WRITE_OFF',
        quantityDelta: -2,
        reason: 'Broken unit write-off',
      });
      assert.strictEqual(writeOff.balance.damagedQty.toString(), '2');
      assert.strictEqual(writeOff.balance.onHandQty.toString(), '18');

      await assert.rejects(
        () =>
          service.adjustStock({
            branchId: branchA1,
            listingVariantId: variant1,
            adjustmentType: 'MANUAL_ADJUSTMENT',
            quantityDelta: 0,
            reason: 'Zero change test',
          }),
        (err) => err.statusCode === 400
      );

      await assert.rejects(
        () =>
          service.adjustStock({
            branchId: branchA1,
            listingVariantId: variant1,
            adjustmentType: 'DAMAGED_QUARANTINE',
            quantityDelta: -2,
            reason: 'Invalid negative quarantine',
          }),
        (err) => err.statusCode === 400
      );
    });

    it('deletes branch inventory item cleanly when unreserved and blocks deletion with 409 when reserved stock exists', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('15.000'),
          reservedQty: new Prisma.Decimal('1.000'),
          damagedQty: new Prisma.Decimal('0.000'),
        },
      });

      await assert.rejects(
        () =>
          service.deleteBranchInventoryItem({
            branchId: branchA1,
            listingVariantId: variant1,
            vendorId: vendorA,
            performedByUserId: user1,
          }),
        (err) => err.statusCode === 409
      );

      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('15.000'),
          reservedQty: new Prisma.Decimal('0.000'),
          damagedQty: new Prisma.Decimal('0.000'),
        },
      });

      const deleted = await service.deleteBranchInventoryItem({
        branchId: branchA1,
        listingVariantId: variant1,
        vendorId: vendorA,
        performedByUserId: user1,
      });
      assert.strictEqual(deleted.deleted, true);
      assert.strictEqual(deleted.zeroedOnHandQty, 15);
      const after = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(after, null);
    });
  });

  // ==========================================
  // SECTION 4: BRANCH-TO-BRANCH TRANSFERS
  // ==========================================
  describe('4. Branch Transfers Lifecycle & Discrepancy Tracking', () => {
    it('rejects cross-tenant transfers between branches of different vendors', async () => {
      await assert.rejects(
        () =>
          stockTransferRepo.createTransferRequest({
            vendorId: vendorA,
            sourceBranchId: branchA1,
            targetBranchId: branchB1, // Belongs to vendor B!
            requestedByUserId: user1,
            items: [{ listingVariantId: variant1, requestedQty: '5.000' }],
          }),
        /Target branch .* does not belong to vendor/
      );
    });

    it('executes full transfer state machine: REQUESTED -> APPROVED -> DISPATCHED -> RECEIVED', async () => {
      // Setup source branch with 20 units
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('20.000'),
          transferReservedQty: new Prisma.Decimal('0.000'),
        },
      });

      // 1. Create Transfer Request
      const transfer = await stockTransferRepo.createTransferRequest({
        vendorId: vendorA,
        sourceBranchId: branchA1,
        targetBranchId: branchA2,
        requestedByUserId: user1,
        items: [{ listingVariantId: variant1, requestedQty: '5.000' }],
      });
      assert.strictEqual(transfer.status, 'REQUESTED');

      // 2. Approve Transfer: locks transfer_reserved_qty = 5 at source
      const approved = await stockTransferRepo.approveTransfer({
        transferId: transfer.id,
        vendorId: vendorA,
        approvedByUserId: user1,
      });
      assert.strictEqual(approved.status, 'APPROVED');
      const srcBalAfterApprove = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(srcBalAfterApprove.transferReservedQty.toString(), '5');

      // 3. Dispatch Transfer: source on_hand -= 5, transfer_reserved -= 5; target in_transit += 5
      const dispatched = await stockTransferRepo.dispatchTransfer({
        transferId: transfer.id,
        vendorId: vendorA,
        dispatchedByUserId: user1,
        trackingNumber: 'TRK-98765',
        carrier: 'Internal Shuttle',
      });
      assert.strictEqual(dispatched.status, 'DISPATCHED');
      const srcBalAfterDispatch = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(srcBalAfterDispatch.onHandQty.toString(), '15');
      assert.strictEqual(srcBalAfterDispatch.transferReservedQty.toString(), '0');

      const tgtBalAfterDispatch = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA2, listingVariantId: variant1 } },
      });
      assert.strictEqual(tgtBalAfterDispatch.inTransitQty.toString(), '5');

      // 4. Receive Transfer: target in_transit -= 5, target on_hand += 5
      const received = await stockTransferRepo.receiveTransfer({
        transferId: transfer.id,
        vendorId: vendorA,
        receivedByUserId: user1,
        items: [{ listingVariantId: variant1, receivedQty: '5.000' }],
      });
      assert.strictEqual(received.status, 'RECEIVED');

      const tgtBalFinal = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA2, listingVariantId: variant1 } },
      });
      assert.strictEqual(tgtBalFinal.inTransitQty.toString(), '0');
      assert.strictEqual(tgtBalFinal.onHandQty.toString(), '5');
    });

    it('handles damaged and missing items on receipt and generates reconciliation records', async () => {
      // Setup source branch with 10 units
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('10.000'),
          transferReservedQty: new Prisma.Decimal('0.000'),
        },
      });

      const transfer = await stockTransferRepo.createTransferRequest({
        vendorId: vendorA,
        sourceBranchId: branchA1,
        targetBranchId: branchA2,
        requestedByUserId: user1,
        items: [{ listingVariantId: variant1, requestedQty: '10.000' }],
      });

      await stockTransferRepo.approveTransfer({ transferId: transfer.id, vendorId: vendorA, approvedByUserId: user1 });
      await stockTransferRepo.dispatchTransfer({ transferId: transfer.id, vendorId: vendorA, dispatchedByUserId: user1 });

      // Receive with discrepancy: 7 intact, 2 damaged, 1 missing
      const received = await stockTransferRepo.receiveTransfer({
        transferId: transfer.id,
        vendorId: vendorA,
        receivedByUserId: user1,
        items: [
          {
            listingVariantId: variant1,
            receivedQty: '7.000',
            damagedQty: '2.000',
            missingQty: '1.000',
            discrepancyReason: 'Package crushed during road transit',
          },
        ],
      });

      assert.strictEqual(received.status, 'EXCEPTION');

      // Target balance check: intact (7) + damaged (2) = 9 on hand, 2 damaged quarantined
      const tgtBal = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA2, listingVariantId: variant1 } },
      });
      assert.strictEqual(tgtBal.damagedQty.toString(), '2');
      assert.strictEqual(tgtBal.inTransitQty.toString(), '0');

      // Verify reconciliation exception was created
      const reconExceptions = Array.from(mockPrisma.state.reconciliations.values());
      assert.strictEqual(reconExceptions.length, 1);
      assert.strictEqual(reconExceptions[0].discrepancyType, 'TRANSFER_DAMAGED');
    });
  });

  // ==========================================
  // SECTION 5: POS INTEGRATION & WEBHOOKS
  // ==========================================
  describe('5. POS Integration & Security', () => {
    const webhookSecret = 'test-pos-webhook-secret-xyz';

    it('verifies valid HMAC-SHA256 signature and rejects tampered payloads', () => {
      const payload = { event: 'SALE', sku: 'VA-SKU-100', qty: 2 };
      const timestamp = new Date().toISOString();
      const signedContent = `${timestamp}.${JSON.stringify(payload)}`;
      const validSig = crypto.createHmac('sha256', webhookSecret).update(signedContent).digest('hex');

      // Valid signature passes
      const validRes = posRepo.verifyHmacSignature({
        rawPayload: payload,
        signatureHeader: validSig,
        timestampHeader: timestamp,
        webhookSecret,
      });
      assert.strictEqual(validRes.isValid, true);

      // Tampered payload fails
      const tamperedRes = posRepo.verifyHmacSignature({
        rawPayload: { ...payload, qty: 99 },
        signatureHeader: validSig,
        timestampHeader: timestamp,
        webhookSecret,
      });
      assert.strictEqual(tamperedRes.isValid, false);
    });

    it('enforces timestamp replay defense: rejects requests older than 5 minutes', () => {
      const payload = { event: 'SALE' };
      const oldTimestamp = new Date(Date.now() - 360000).toISOString(); // 6 mins ago
      const signedContent = `${oldTimestamp}.${JSON.stringify(payload)}`;
      const sig = crypto.createHmac('sha256', webhookSecret).update(signedContent).digest('hex');

      const replayRes = posRepo.verifyHmacSignature({
        rawPayload: payload,
        signatureHeader: sig,
        timestampHeader: oldTimestamp,
        webhookSecret,
      });
      assert.strictEqual(replayRes.isValid, false);
      assert.ok(replayRes.error.includes('replay tolerance window'));
    });

    it('deduplicates identical POS events idempotently without double-decrementing stock', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('100.000'),
        },
      });

      const configId = 'cfg-pos-123';
      const externalEventId = 'pos-bill-778899';

      // First event ingestion
      const res1 = await posRepo.ingestEvent({
        configId,
        vendorId: vendorA,
        branchId: branchA1,
        externalEventId,
        eventType: 'SALE',
        externalSku: 'VA-SKU-100',
        listingVariantId: variant1,
        quantityDelta: '-3.000',
      });
      assert.strictEqual(res1.isDuplicate, false);
      assert.strictEqual(res1.status, 'COMPLETED');
      assert.strictEqual(res1.balance.onHandQty.toString(), '97');

      // Replay of same event
      const res2 = await posRepo.ingestEvent({
        configId,
        vendorId: vendorA,
        branchId: branchA1,
        externalEventId,
        eventType: 'SALE',
        externalSku: 'VA-SKU-100',
        listingVariantId: variant1,
        quantityDelta: '-3.000',
      });
      assert.strictEqual(res2.isDuplicate, true);
      assert.strictEqual(res2.status, 'COMPLETED');

      // Verify on-hand remained 97 (not 94)
      const finalBal = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(finalBal.onHandQty.toString(), '97');
    });

    it('handles unknown external POS SKU by creating UNKNOWN_SKU event and reconciliation record', async () => {
      const res = await posRepo.ingestEvent({
        configId: 'cfg-pos-123',
        vendorId: vendorA,
        branchId: branchA1,
        externalEventId: 'pos-unknown-sku-event',
        eventType: 'SALE',
        externalSku: 'NON-EXISTENT-SKU',
        quantityDelta: '-1.000',
      });

      assert.strictEqual(res.status, 'UNKNOWN_SKU');
      assert.ok(res.error.includes('not recognized'));
    });
  });

  // ==========================================
  // SECTION 6: BULK INVENTORY IMPORTS
  // ==========================================
  describe('6. Bulk Inventory Import Two-Phase Commit', () => {
    it('executes phase 1 preview without modifying inventory, and phase 2 atomic commit', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('50.000'),
        },
      });

      const rows = [
        { sku: 'VA-SKU-100', quantity: '75.000', action: 'SET_BALANCE', reason: 'Stocktake update' },
        { sku: 'VA-SKU-200', quantity: '20.000', action: 'SET_BALANCE', reason: 'Initial batch' },
      ];

      // Phase 1: Preview
      const previewRes = await importRepo.createImportBatch({
        vendorId: vendorA,
        branchId: branchA1,
        fileName: 'inventory_20261102.csv',
        fileFormat: 'CSV',
        rows,
        userId: user1,
      });

      assert.strictEqual(previewRes.status, 'VALIDATED');
      assert.strictEqual(previewRes.preview.totalRows, 2);
      assert.strictEqual(previewRes.preview.canConfirm, true);

      // Verify stock has NOT changed yet in Phase 1
      const balBefore = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(balBefore.onHandQty.toString(), '50');

      // Phase 2: Explicit Vendor Confirmation
      const confirmRes = await importRepo.confirmImportBatch({
        importJobId: previewRes.importJobId,
        vendorId: vendorA,
        branchId: branchA1,
        confirmedByUserId: user1,
      });

      assert.strictEqual(confirmRes.success, true);
      assert.strictEqual(confirmRes.successfulRows, 2);

      // Verify balances updated in Phase 2
      const bal1 = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(bal1.onHandQty.toString(), '75');

      const bal2 = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant2 } },
      });
      assert.strictEqual(bal2.onHandQty.toString(), '20');

      // Verify movements created
      const importMovs = mockPrisma.state.movements.filter((m) => m.movementType === 'IMPORT_BATCH_UPDATE');
      assert.strictEqual(importMovs.length, 2);
    });

    it('rejects confirmation if preview detected validation errors', async () => {
      const rows = [
        { sku: 'VA-SKU-UNKNOWN-999', quantity: '10.000', action: 'SET_BALANCE' }, // Invalid SKU
      ];

      const previewRes = await importRepo.createImportBatch({
        vendorId: vendorA,
        branchId: branchA1,
        fileName: 'bad_import.csv',
        fileFormat: 'CSV',
        rows,
        userId: user1,
      });

      assert.strictEqual(previewRes.preview.canConfirm, false);

      await assert.rejects(
        () =>
          importRepo.confirmImportBatch({
            importJobId: previewRes.importJobId,
            vendorId: vendorA,
            branchId: branchA1,
            confirmedByUserId: user1,
          }),
        /Import batch contains validation errors/
      );
    });
  });

  // ==========================================
  // SECTION 7: RECONCILIATIONS & EXCEPTIONS
  // ==========================================
  describe('7. Reconciliation Audits & Exception Workflows', () => {
    it('detects cycle count discrepancy and resolves it via physical count acceptance', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('100.000'),
        },
      });

      // Audit reveals only 95 units physically present (deficit of 5)
      const auditRes = await reconciliationRepo.runReconciliationAudit({
        vendorId: vendorA,
        branchId: branchA1,
        physicalCounts: [{ listingVariantId: variant1, countedQty: '95.000' }],
        notes: 'Monthly physical stocktake',
      });

      assert.strictEqual(auditRes.discrepancyCount, 1);
      const exception = auditRes.exceptions[0];
      assert.strictEqual(exception.discrepancyType, 'CYCLE_COUNT_DEFICIT');
      assert.strictEqual(exception.discrepancyDelta.toString(), '-5');

      // Resolve exception by accepting physical count
      const resolved = await reconciliationRepo.resolveDiscrepancy({
        reconciliationId: exception.id,
        vendorId: vendorA,
        resolutionAction: 'ACCEPT_PHYSICAL_COUNT',
        resolutionNotes: 'Shrinkage verified and approved by inventory manager',
        resolvedByUserId: user1,
      });

      assert.strictEqual(resolved.status, 'RESOLVED');

      // Balance must now reflect physical count (95)
      const bal = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(bal.onHandQty.toString(), '95');

      // Movement ledger must record RECONCILIATION_CORRECTION
      const reconMov = mockPrisma.state.movements.find((m) => m.movementType === 'RECONCILIATION_CORRECTION');
      assert.ok(reconMov);
      assert.strictEqual(reconMov.quantityDelta.toString(), '-5');
    });

    it('resolves discrepancy by dismiss-investigated without altering balance', async () => {
      await mockPrisma.inventoryBalance.create({
        data: {
          branchId: branchA1,
          listingVariantId: variant1,
          onHandQty: new Prisma.Decimal('50.000'),
        },
      });

      const auditRes = await reconciliationRepo.runReconciliationAudit({
        vendorId: vendorA,
        branchId: branchA1,
        physicalCounts: [{ listingVariantId: variant1, countedQty: '48.000' }],
      });

      const exception = auditRes.exceptions[0];

      const resolved = await reconciliationRepo.resolveDiscrepancy({
        reconciliationId: exception.id,
        vendorId: vendorA,
        resolutionAction: 'DISMISS_INVESTIGATED',
        resolutionNotes: 'Items were temporarily staged at packing table, recount matches 50',
        resolvedByUserId: user1,
      });

      assert.strictEqual(resolved.status, 'RESOLVED');

      // Balance remains untouched at 50
      const bal = await mockPrisma.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId: branchA1, listingVariantId: variant1 } },
      });
      assert.strictEqual(bal.onHandQty.toString(), '50');
    });
  });

  // ==========================================
  // SECTION 8: HTTP REST ENDPOINTS & SECURITY
  // ==========================================
  describe('8. HTTP REST Endpoints & Authentication Controls', () => {
    const { setPrismaClient } = require('../src/infrastructure/prisma/client');
    const { createTestToken } = require('../src/infrastructure/auth/supabaseAuth');
    const http = require('http');
    const { PassThrough } = require('stream');

    function dispatch(app, options = {}) {
      return new Promise((resolve) => {
        const { method = 'GET', url = '/', headers = {}, body = null } = options;
        const reqSocket = new PassThrough();
        const req = new http.IncomingMessage(reqSocket);
        req.method = method;
        req.url = url;

        const formattedHeaders = {
          host: 'localhost',
          'x-forwarded-for': '127.0.0.1',
          ...headers,
        };

        let bodyBuffer = null;
        if (body) {
          bodyBuffer = typeof body === 'string' ? Buffer.from(body) : Buffer.from(JSON.stringify(body));
          formattedHeaders['content-type'] = formattedHeaders['content-type'] || 'application/json';
          formattedHeaders['content-length'] = bodyBuffer.length;
        }
        req.headers = formattedHeaders;

        const resSocket = new PassThrough();
        const res = new http.ServerResponse(req);
        res.assignSocket(resSocket);

        const chunks = [];
        res.write = function (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          return true;
        };

        res.end = function (chunk) {
          if (chunk) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const rawBody = Buffer.concat(chunks).toString('utf8');
          let parsedBody = null;
          try {
            parsedBody = JSON.parse(rawBody);
          } catch {
            parsedBody = rawBody;
          }
          resolve({
            statusCode: res.statusCode,
            headers: res.getHeaders(),
            body: parsedBody,
          });
        };

        app.handle(req, res);

        if (bodyBuffer) {
          req.push(bodyBuffer);
        }
        req.push(null);
      });
    }

    it('rejects unauthenticated requests to protected inventory endpoints with HTTP 401', async () => {
      setPrismaClient(mockPrisma);
      const app = createApp();

      // 1. GET branch inventory without auth
      const res1 = await dispatch(app, {
        method: 'GET',
        url: `/api/v1/inventory/branches/${branchA1}`,
      });
      assert.strictEqual(res1.statusCode, 401);

      // 2. POST adjust inventory without auth
      const res2 = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/inventory/branches/${branchA1}/adjust`,
        body: {
          listingVariantId: variant1,
          adjustmentType: 'MANUAL_ADJUSTMENT',
          quantityDelta: 5,
          reason: 'Test adjustment',
        },
      });
      assert.strictEqual(res2.statusCode, 401);

      // 3. POST reservations without auth
      const res3 = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/inventory/reservations',
        body: {
          branchId: branchA1,
          listingVariantId: variant1,
          requestedQty: 1,
          checkoutSessionId: 'cs-unauth',
        },
      });
      assert.strictEqual(res3.statusCode, 401);
    });

    it('rejects POS webhook request with invalid signature or expired timestamp', async () => {
      setPrismaClient(mockPrisma);
      const app = createApp();

      // Missing signature
      const res1 = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/inventory/pos/webhook',
        body: {
          externalEventId: 'pos-test-1',
          eventType: 'SALE',
          externalSku: 'SKU-TEST',
          quantityDelta: -1,
        },
      });
      assert.strictEqual(res1.statusCode, 401);
    });
  });
});

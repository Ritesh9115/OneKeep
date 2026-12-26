// =========================================================================
// ONE KEEP — Stock Transfer Repository
// Same-vendor branch-to-branch inventory transfers with atomic reservations,
// multi-branch in-transit tracking, and discrepancy reconciliation.
// =========================================================================

const { Prisma } = require('@prisma/client');

class StockTransferRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Create a branch-to-branch stock transfer request.
   * Status starts as 'REQUESTED'. No stock is locked until approval.
   * 
   * @param {Object} params
   * @param {string} params.vendorId - Tenant vendor UUID
   * @param {string} params.sourceBranchId - Origin branch UUID
   * @param {string} params.targetBranchId - Destination branch UUID
   * @param {string} params.requestedByUserId - Staff/Manager requesting the transfer
   * @param {string} [params.notes] - Operational notes
   * @param {Array<{listingVariantId: string, requestedQty: number|string}>} params.items - Transfer line items
   */
  async createTransferRequest({
    vendorId,
    sourceBranchId,
    targetBranchId,
    requestedByUserId,
    notes = null,
    items,
  }) {
    if (sourceBranchId === targetBranchId) {
      throw new Error('Source and target branch cannot be the same branch');
    }

    if (!items || items.length === 0) {
      throw new Error('Transfer must include at least one item');
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Verify branches belong to this vendor
      const [srcBranch, tgtBranch] = await Promise.all([
        tx.vendorBranch.findFirst({ where: { id: sourceBranchId, vendorId } }),
        tx.vendorBranch.findFirst({ where: { id: targetBranchId, vendorId } }),
      ]);

      if (!srcBranch) throw new Error(`Source branch ${sourceBranchId} does not belong to vendor ${vendorId}`);
      if (!tgtBranch) throw new Error(`Target branch ${targetBranchId} does not belong to vendor ${vendorId}`);

      // 2. Validate all listing variants belong to vendor
      for (const item of items) {
        const qtyDecimal = new Prisma.Decimal(item.requestedQty);
        if (qtyDecimal.lte(0)) {
          throw new Error(`Requested quantity for variant ${item.listingVariantId} must be positive`);
        }

        const variant = await tx.listingVariant.findFirst({
          where: {
            id: item.listingVariantId,
            listing: { vendorId },
          },
        });

        if (!variant) {
          throw new Error(`Variant ${item.listingVariantId} does not belong to vendor ${vendorId}`);
        }
      }

      // Generate transfer number: TRF-<YYMMDD>-<HEX>
      const datePrefix = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const randomSuffix = Math.random().toString(36).substring(2, 8).toUpperCase();
      const transferNumber = `TRF-${datePrefix}-${randomSuffix}`;

      // 3. Create stock transfer with REQUESTED status
      const transfer = await tx.stockTransfer.create({
        data: {
          vendorId,
          sourceBranchId,
          targetBranchId,
          transferNumber,
          status: 'REQUESTED',
          dispatchNotes: notes,
          items: {
            create: items.map((i) => ({
              listingVariantId: i.listingVariantId,
              // The amount to move. The database keeps one figure and requires it to be above zero.
              dispatchedQty: new Prisma.Decimal(i.requestedQty),
              receivedQty: new Prisma.Decimal(0),
              damagedQty: new Prisma.Decimal(0),
              missingQty: new Prisma.Decimal(0),
              excessQty: new Prisma.Decimal(0),
            })),
          },
        },
        include: {
          items: true,
          sourceBranch: { select: { id: true, name: true, branchCode: true } },
          targetBranch: { select: { id: true, name: true, branchCode: true } },
        },
      });

      return transfer;
    });
  }

  /**
   * Approve a requested transfer and atomically lock transfer_reserved_qty at the source branch.
   * 
   * @param {Object} params
   * @param {string} params.transferId - Stock transfer UUID
   * @param {string} params.vendorId - Tenant vendor UUID
   * @param {string} params.approvedByUserId - Approver UUID
   */
  async approveTransfer({ transferId, vendorId, approvedByUserId }) {
    return this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id: transferId, vendorId },
        include: { items: true },
      });

      if (!transfer) throw new Error('Transfer request not found');
      if (transfer.status !== 'REQUESTED') {
        throw new Error(`Transfer cannot be approved from status '${transfer.status}'`);
      }

      // For each item, atomically reserve stock at source branch
      for (const item of transfer.items) {
        const qty = new Prisma.Decimal(item.requestedQty ?? item.dispatchedQty);

        const updatedRows = await tx.$executeRaw`
          UPDATE inventory_balances
          SET 
            transfer_reserved_qty = transfer_reserved_qty + ${qty},
            updated_at = CURRENT_TIMESTAMP
          WHERE branch_id = ${transfer.sourceBranchId}::uuid
            AND listing_variant_id = ${item.listingVariantId}::uuid
            AND (on_hand_qty - (reserved_qty + transfer_reserved_qty + damaged_qty)) >= ${qty};
        `;

        if (updatedRows === 0) {
          throw new Error(
            `Insufficient available stock at source branch for variant ${item.listingVariantId} to fulfill transfer reservation of ${qty}`
          );
        }

        const bal = await tx.inventoryBalance.findUnique({
          where: {
            branchId_listingVariantId: {
              branchId: transfer.sourceBranchId,
              listingVariantId: item.listingVariantId,
            },
          },
        });

        // Immutable movement entry for transfer reservation
        await tx.inventoryMovement.create({
          data: {
            branchId: transfer.sourceBranchId,
            listingVariantId: item.listingVariantId,
            movementType: 'TRANSFER_RESERVE',
            quantityDelta: new Prisma.Decimal(0),
            balanceAfterOnHand: bal.onHandQty,
            balanceAfterReserved: bal.reservedQty,
            balanceAfterTransferReserved: bal.transferReservedQty,
            balanceAfterDamaged: bal.damagedQty,
            referenceDocumentType: 'STOCK_TRANSFER',
            referenceDocumentId: transfer.id,
            reason: `Reserved stock for transfer ${transfer.transferNumber}`,
            performedByUserId: approvedByUserId,
          },
        });
      }

      // Update transfer status to APPROVED
      const updatedTransfer = await tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: 'APPROVED',
          approvedByUserId,
          approvedAt: new Date(),
        },
        include: { items: true },
      });

      return updatedTransfer;
    });
  }

  /**
   * Reject a requested transfer (no stock changes needed as stock was not yet reserved).
   * 
   * @param {Object} params
   * @param {string} params.transferId
   * @param {string} params.vendorId
   * @param {string} params.rejectionReason
   */
  async rejectTransfer({ transferId, vendorId, rejectionReason }) {
    return this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id: transferId, vendorId },
      });

      if (!transfer) throw new Error('Transfer request not found');
      if (transfer.status !== 'REQUESTED') {
        throw new Error(`Transfer cannot be rejected from status '${transfer.status}'`);
      }

      return tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: 'REJECTED',
          rejectionReason,
        },
      });
    });
  }

  /**
   * Cancel a transfer.
   * If APPROVED, releases transfer_reserved_qty back to source available stock.
   * If REQUESTED, simply marks CANCELLED.
   * 
   * @param {Object} params
   * @param {string} params.transferId
   * @param {string} params.vendorId
   * @param {string} params.cancelledByUserId
   * @param {string} params.cancellationReason
   */
  async cancelTransfer({ transferId, vendorId, cancelledByUserId, cancellationReason }) {
    return this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id: transferId, vendorId },
        include: { items: true },
      });

      if (!transfer) throw new Error('Transfer request not found');
      if (!['REQUESTED', 'APPROVED'].includes(transfer.status)) {
        throw new Error(`Transfer cannot be cancelled once dispatched or processed (current: ${transfer.status})`);
      }

      // If approved, release transfer_reserved_qty at source
      if (transfer.status === 'APPROVED') {
        for (const item of transfer.items) {
          const qty = new Prisma.Decimal(item.requestedQty ?? item.dispatchedQty);

          await tx.$executeRaw`
            UPDATE inventory_balances
            SET 
              transfer_reserved_qty = GREATEST(0, transfer_reserved_qty - ${qty}),
              updated_at = CURRENT_TIMESTAMP
            WHERE branch_id = ${transfer.sourceBranchId}::uuid
              AND listing_variant_id = ${item.listingVariantId}::uuid;
          `;

          const bal = await tx.inventoryBalance.findUnique({
            where: {
              branchId_listingVariantId: {
                branchId: transfer.sourceBranchId,
                listingVariantId: item.listingVariantId,
              },
            },
          });

          await tx.inventoryMovement.create({
            data: {
              branchId: transfer.sourceBranchId,
              listingVariantId: item.listingVariantId,
              movementType: 'TRANSFER_RELEASE',
              quantityDelta: new Prisma.Decimal(0),
              balanceAfterOnHand: bal.onHandQty,
              balanceAfterReserved: bal.reservedQty,
              balanceAfterTransferReserved: bal.transferReservedQty,
              balanceAfterDamaged: bal.damagedQty,
              referenceDocumentType: 'STOCK_TRANSFER',
              referenceDocumentId: transfer.id,
              reason: `Released transfer reservation for cancelled transfer ${transfer.transferNumber}: ${cancellationReason}`,
              performedByUserId: cancelledByUserId,
            },
          });
        }
      }

      return tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: 'CANCELLED',
          cancellationReason,
        },
      });
    });
  }

  /**
   * Dispatch an approved transfer.
   * Decrements source branch on_hand_qty and transfer_reserved_qty.
   * Increments target branch in_transit_qty (non-sellable until received).
   * 
   * @param {Object} params
   * @param {string} params.transferId
   * @param {string} params.vendorId
   * @param {string} params.dispatchedByUserId
   * @param {string} [params.trackingNumber]
   * @param {string} [params.carrier]
   */
  async dispatchTransfer({
    transferId,
    vendorId,
    dispatchedByUserId,
    trackingNumber = null,
    carrier = null,
  }) {
    return this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id: transferId, vendorId },
        include: { items: true },
      });

      if (!transfer) throw new Error('Transfer not found');
      if (transfer.status !== 'APPROVED') {
        throw new Error(`Transfer must be in APPROVED state before dispatch (current: ${transfer.status})`);
      }

      for (const item of transfer.items) {
        const qty = new Prisma.Decimal(item.requestedQty ?? item.dispatchedQty);

        // 1. Decrement source branch on_hand_qty and transfer_reserved_qty
        const updatedSource = await tx.$executeRaw`
          UPDATE inventory_balances
          SET 
            on_hand_qty = on_hand_qty - ${qty},
            transfer_reserved_qty = transfer_reserved_qty - ${qty},
            last_movement_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE branch_id = ${transfer.sourceBranchId}::uuid
            AND listing_variant_id = ${item.listingVariantId}::uuid
            AND transfer_reserved_qty >= ${qty}
            AND on_hand_qty >= ${qty};
        `;

        if (updatedSource === 0) {
          throw new Error(`Failed to dispatch variant ${item.listingVariantId}: Insufficient transfer reserved stock at source`);
        }

        const srcBal = await tx.inventoryBalance.findUnique({
          where: {
            branchId_listingVariantId: {
              branchId: transfer.sourceBranchId,
              listingVariantId: item.listingVariantId,
            },
          },
        });

        // Audit log for TRANSFER_OUT at source branch
        await tx.inventoryMovement.create({
          data: {
            branchId: transfer.sourceBranchId,
            listingVariantId: item.listingVariantId,
            movementType: 'TRANSFER_OUT',
            quantityDelta: qty.negated(),
            balanceAfterOnHand: srcBal.onHandQty,
            balanceAfterReserved: srcBal.reservedQty,
            balanceAfterTransferReserved: srcBal.transferReservedQty,
            balanceAfterDamaged: srcBal.damagedQty,
            referenceDocumentType: 'STOCK_TRANSFER',
            referenceDocumentId: transfer.id,
            reason: `Dispatched to branch ${transfer.targetBranchId} (Transfer ${transfer.transferNumber})`,
            performedByUserId: dispatchedByUserId,
          },
        });

        // 2. Ensure target branch balance record exists, then increment in_transit_qty
        await tx.$executeRaw`
          INSERT INTO inventory_balances (
            id, branch_id, listing_variant_id, on_hand_qty, reserved_qty,
            transfer_reserved_qty, damaged_qty, in_transit_qty, created_at, updated_at
          ) VALUES (
            gen_random_uuid(), ${transfer.targetBranchId}::uuid, ${item.listingVariantId}::uuid,
            0.000, 0.000, 0.000, 0.000, ${qty}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
          )
          ON CONFLICT (branch_id, listing_variant_id) DO UPDATE
          SET 
            in_transit_qty = inventory_balances.in_transit_qty + ${qty},
            updated_at = CURRENT_TIMESTAMP;
        `;

        // Update item's dispatchedQty
        await tx.stockTransferItem.update({
          where: { id: item.id },
          data: { dispatchedQty: qty },
        });
      }

      // Update transfer status to DISPATCHED
      return tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: 'DISPATCHED',
          dispatchedByUserId,
          dispatchedAt: new Date(),
          ...(carrier || trackingNumber
            ? { dispatchNotes: [transfer.dispatchNotes, carrier, trackingNumber].filter(Boolean).join(' • ') }
            : {}),
        },
        include: { items: true },
      });
    });
  }

  /**
   * Receive a dispatched transfer at the target branch.
   * Handles full receipts, partial receipts, damaged items, and missing items.
   * Discrepancies automatically generate inventory_reconciliations records.
   * 
   * @param {Object} params
   * @param {string} params.transferId
   * @param {string} params.vendorId
   * @param {string} params.receivedByUserId
   * @param {Array<{
   *   listingVariantId: string,
   *   receivedQty: number|string,
   *   damagedQty?: number|string,
   *   missingQty?: number|string,
   *   excessQty?: number|string,
   *   discrepancyReason?: string
   * }>} params.items - Receipt breakdown per variant
   */
  async receiveTransfer({ transferId, vendorId, receivedByUserId, items }) {
    return this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id: transferId, vendorId },
        include: { items: true },
      });

      if (!transfer) throw new Error('Transfer not found');
      if (!['DISPATCHED', 'PARTIALLY_RECEIVED'].includes(transfer.status)) {
        throw new Error(`Transfer must be in DISPATCHED or PARTIALLY_RECEIVED state to receive (current: ${transfer.status})`);
      }

      let hasAnyDiscrepancy = false;

      for (const receiptItem of items) {
        const lineItem = transfer.items.find((i) => i.listingVariantId === receiptItem.listingVariantId);
        if (!lineItem) {
          throw new Error(`Item ${receiptItem.listingVariantId} is not part of this transfer`);
        }

        const requested = new Prisma.Decimal(lineItem.requestedQty ?? lineItem.dispatchedQty);
        const received = new Prisma.Decimal(receiptItem.receivedQty || 0);
        const damaged = new Prisma.Decimal(receiptItem.damagedQty || 0);
        const missing = new Prisma.Decimal(receiptItem.missingQty || 0);
        const excess = new Prisma.Decimal(receiptItem.excessQty || 0);

        if (received.lt(0) || damaged.lt(0) || missing.lt(0) || excess.lt(0)) {
          throw new Error('Quantities cannot be negative');
        }

        const isDiscrepant = damaged.gt(0) || missing.gt(0) || excess.gt(0) || !received.equals(requested);
        if (isDiscrepant) hasAnyDiscrepancy = true;

        // 1. Decrement target branch in_transit_qty by the full in-transit expectation (requested)
        // 2. Increment target branch on_hand_qty by (received + excess)
        // 3. Increment target branch damaged_qty by damaged
        await tx.$executeRaw`
          UPDATE inventory_balances
          SET 
            in_transit_qty = GREATEST(0, in_transit_qty - ${requested}),
            on_hand_qty = on_hand_qty + ${received} + ${excess} + ${damaged},
            damaged_qty = damaged_qty + ${damaged},
            last_movement_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE branch_id = ${transfer.targetBranchId}::uuid
            AND listing_variant_id = ${receiptItem.listingVariantId}::uuid;
        `;

        const tgtBal = await tx.inventoryBalance.findUnique({
          where: {
            branchId_listingVariantId: {
              branchId: transfer.targetBranchId,
              listingVariantId: receiptItem.listingVariantId,
            },
          },
        });

        // Audit log for TRANSFER_IN at target branch
        const sellableReceived = received.plus(excess);
        if (sellableReceived.gt(0)) {
          await tx.inventoryMovement.create({
            data: {
              branchId: transfer.targetBranchId,
              listingVariantId: receiptItem.listingVariantId,
              movementType: 'TRANSFER_IN',
              quantityDelta: sellableReceived,
              balanceAfterOnHand: tgtBal.onHandQty,
              balanceAfterReserved: tgtBal.reservedQty,
              balanceAfterTransferReserved: tgtBal.transferReservedQty,
              balanceAfterDamaged: tgtBal.damagedQty,
              referenceDocumentType: 'STOCK_TRANSFER',
              referenceDocumentId: transfer.id,
              reason: `Received from branch ${transfer.sourceBranchId} (Transfer ${transfer.transferNumber})`,
              performedByUserId: receivedByUserId,
            },
          });
        }

        // Audit log for DAMAGED_QUARANTINE if damaged items received
        if (damaged.gt(0)) {
          await tx.inventoryMovement.create({
            data: {
              branchId: transfer.targetBranchId,
              listingVariantId: receiptItem.listingVariantId,
              movementType: 'DAMAGED_QUARANTINE',
              quantityDelta: new Prisma.Decimal(0),
              balanceAfterOnHand: tgtBal.onHandQty,
              balanceAfterReserved: tgtBal.reservedQty,
              balanceAfterTransferReserved: tgtBal.transferReservedQty,
              balanceAfterDamaged: tgtBal.damagedQty,
              referenceDocumentType: 'STOCK_TRANSFER',
              referenceDocumentId: transfer.id,
              reason: `Damaged in transit for Transfer ${transfer.transferNumber}: ${receiptItem.discrepancyReason || 'Carrier damage'}`,
              performedByUserId: receivedByUserId,
            },
          });
        }

        // Update transfer item record
        await tx.stockTransferItem.update({
          where: { id: lineItem.id },
          data: {
            receivedQty: received,
            damagedQty: damaged,
            missingQty: missing,
            excessQty: excess,
            discrepancyReason: receiptItem.discrepancyReason,
          },
        });

        // If discrepant, create an inventory reconciliation exception record
        if (isDiscrepant) {
          const discrepancyDelta = received.plus(excess).minus(requested);
          await tx.inventoryReconciliationRecord.create({
            data: {
              vendorId,
              branchId: transfer.targetBranchId,
              listingVariantId: receiptItem.listingVariantId,
              expectedQty: requested,
              actualQty: received.plus(excess),
              discrepancyDelta,
              discrepancyType: damaged.gt(0)
                ? 'TRANSFER_DAMAGED'
                : missing.gt(0)
                ? 'TRANSFER_SHORTAGE'
                : 'TRANSFER_EXCESS',
              status: 'OPEN',
              resolutionNotes: receiptItem.discrepancyReason || `Transfer ${transfer.transferNumber} discrepancy`,
            },
          });
        }
      }

      // Final status: RECEIVED if fully matching, EXCEPTION if any discrepancy
      const finalStatus = hasAnyDiscrepancy ? 'EXCEPTION' : 'RECEIVED';

      return tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: finalStatus,
          receivedByUserId,
          receivedAt: new Date(),
        },
        include: { items: true },
      });
    });
  }

  /**
   * Get full details of a stock transfer.
   * 
   * @param {Object} params
   * @param {string} params.transferId
   * @param {string} params.vendorId
   */
  async getTransferDetails({ transferId, vendorId }) {
    return this.prisma.stockTransfer.findFirst({
      where: { id: transferId, vendorId },
      include: {
        sourceBranch: { select: { id: true, name: true, branchCode: true, city: true } },
        targetBranch: { select: { id: true, name: true, branchCode: true, city: true } },
        approvedBy: { select: { id: true, displayName: true } },
        dispatchedBy: { select: { id: true, displayName: true } },
        receivedBy: { select: { id: true, displayName: true } },
        items: {
          include: {
            listingVariant: {
              select: { id: true, vendorSku: true, variantTitle: true, listing: { select: { title: true } } },
            },
          },
        },
      },
    });
  }

  /**
   * List transfers with status filtering and pagination.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} [params.branchId] - Either source or target branch
   * @param {string} [params.status]
   * @param {number} [params.limit=50]
   * @param {number} [params.offset=0]
   */
  async listTransfers({ vendorId, branchId = null, status = null, limit = 50, offset = 0 }) {
    const where = { vendorId };

    if (branchId) {
      where.OR = [{ sourceBranchId: branchId }, { targetBranchId: branchId }];
    }

    if (status) {
      where.status = status;
    }

    const [total, transfers] = await Promise.all([
      this.prisma.stockTransfer.count({ where }),
      this.prisma.stockTransfer.findMany({
        where,
        include: {
          sourceBranch: { select: { id: true, name: true, branchCode: true } },
          targetBranch: { select: { id: true, name: true, branchCode: true } },
          items: {
            select: {
              id: true,
              listingVariantId: true,
              dispatchedQty: true,
              receivedQty: true,
              listingVariant: { select: { variantTitle: true, listing: { select: { title: true } } } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(limit, 100),
        skip: offset,
      }),
    ]);

    return { total, transfers, limit, offset };
  }
}

module.exports = StockTransferRepository;

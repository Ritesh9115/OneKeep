// =========================================================================
// ONE KEEP — Inventory Reconciliation & Exception Repository
// Tracks cycle count variances, transfer shortages, and POS anomalies.
// Enforces auditable reconciliation workflows and ledger corrections.
// =========================================================================

const { Prisma } = require('@prisma/client');

class ReconciliationRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Run a physical inventory cycle count audit against recorded balances.
   * Discrepancies generate OPEN reconciliation exception records.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.branchId
   * @param {Array<{listingVariantId: string, countedQty: number|string}>} params.physicalCounts
   * @param {string} [params.notes]
   */
  async runReconciliationAudit({ vendorId, branchId, physicalCounts, notes = null }) {
    // Verify branch belongs to vendor
    const branch = await this.prisma.vendorBranch.findFirst({
      where: { id: branchId, vendorId },
    });
    if (!branch) throw new Error(`Branch ${branchId} does not belong to vendor ${vendorId}`);

    return this.prisma.$transaction(async (tx) => {
      let matchedCount = 0;
      let discrepancyCount = 0;
      const createdExceptions = [];

      for (const item of physicalCounts) {
        const countedDecimal = new Prisma.Decimal(item.countedQty);
        if (countedDecimal.lt(0)) {
          throw new Error('Counted physical quantity cannot be negative');
        }

        const balance = await tx.inventoryBalance.findUnique({
          where: {
            branchId_listingVariantId: {
              branchId,
              listingVariantId: item.listingVariantId,
            },
          },
        });

        const expectedOnHand = balance ? new Prisma.Decimal(balance.onHandQty) : new Prisma.Decimal(0);
        const delta = countedDecimal.minus(expectedOnHand);

        if (delta.equals(0)) {
          matchedCount++;
        } else {
          discrepancyCount++;
          const discrepancyType = delta.gt(0) ? 'CYCLE_COUNT_SURPLUS' : 'CYCLE_COUNT_DEFICIT';

          const record = await tx.inventoryReconciliationRecord.create({
            data: {
              vendorId,
              branchId,
              listingVariantId: item.listingVariantId,
              expectedQty: expectedOnHand,
              actualQty: countedDecimal,
              discrepancyDelta: delta,
              discrepancyType,
              status: 'OPEN',
              resolutionNotes: notes || `Cycle count audit discrepancy of ${delta}`,
            },
            include: {
              listingVariant: { select: { id: true, vendorSku: true, variantTitle: true, listing: { select: { title: true } } } },
            },
          });

          createdExceptions.push(record);
        }
      }

      return {
        totalAudited: physicalCounts.length,
        matchedCount,
        discrepancyCount,
        exceptions: createdExceptions,
      };
    });
  }

  /**
   * Resolve an inventory discrepancy exception.
   * 
   * @param {Object} params
   * @param {string} params.reconciliationId - Exception UUID
   * @param {string} params.vendorId - Tenant vendor UUID
   * @param {string} params.resolutionAction - 'ACCEPT_PHYSICAL_COUNT' or 'DISMISS_INVESTIGATED'
   * @param {string} params.resolutionNotes - Operational rationale
   * @param {string} params.resolvedByUserId - Staff/Manager resolving
   */
  async resolveDiscrepancy({
    reconciliationId,
    vendorId,
    resolutionAction,
    resolutionNotes,
    resolvedByUserId,
  }) {
    const validActions = ['ACCEPT_PHYSICAL_COUNT', 'DISMISS_INVESTIGATED'];
    if (!validActions.includes(resolutionAction)) {
      throw new Error(`Invalid resolution action: ${resolutionAction}. Expected one of: ${validActions.join(', ')}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const record = await tx.inventoryReconciliationRecord.findFirst({
        where: { id: reconciliationId, vendorId },
      });

      if (!record) throw new Error('Reconciliation record not found');
      if (record.status !== 'OPEN') {
        throw new Error(`Reconciliation record is already ${record.status}`);
      }

      // If accepting physical count, adjust on-hand inventory balance and log ledger movement
      if (resolutionAction === 'ACCEPT_PHYSICAL_COUNT') {
        const targetOnHand = new Prisma.Decimal(record.actualQty);
        const delta = new Prisma.Decimal(record.discrepancyDelta);

        // Update inventory balance
        await tx.$executeRaw`
          UPDATE inventory_balances
          SET 
            on_hand_qty = ${targetOnHand},
            last_movement_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE branch_id = ${record.branchId}::uuid
            AND listing_variant_id = ${record.listingVariantId}::uuid
            AND ${targetOnHand} >= (reserved_qty + transfer_reserved_qty + damaged_qty);
        `;

        const updatedBal = await tx.inventoryBalance.findUnique({
          where: {
            branchId_listingVariantId: {
              branchId: record.branchId,
              listingVariantId: record.listingVariantId,
            },
          },
        });

        // Write immutable audit ledger movement
        await tx.inventoryMovement.create({
          data: {
            branchId: record.branchId,
            listingVariantId: record.listingVariantId,
            movementType: 'RECONCILIATION_CORRECTION',
            quantityDelta: delta,
            balanceAfterOnHand: updatedBal.onHandQty,
            balanceAfterReserved: updatedBal.reservedQty,
            balanceAfterTransferReserved: updatedBal.transferReservedQty,
            balanceAfterDamaged: updatedBal.damagedQty,
            referenceDocumentType: 'INVENTORY_RECONCILIATION',
            referenceDocumentId: record.id,
            reason: `Discrepancy resolved (${resolutionAction}): ${resolutionNotes}`,
            performedByUserId: resolvedByUserId,
            idempotencyKey: `RECON-${record.id}`,
          },
        });
      }

      // Update reconciliation record
      const updatedRecord = await tx.inventoryReconciliationRecord.update({
        where: { id: reconciliationId },
        data: {
          status: 'RESOLVED',
          resolutionNotes: `[${resolutionAction}] ${resolutionNotes}`,
          resolvedByUserId,
          resolvedAt: new Date(),
        },
      });

      return updatedRecord;
    });
  }

  /**
   * List inventory reconciliation exceptions with filtering and pagination.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} [params.branchId]
   * @param {string} [params.status] - 'OPEN', 'RESOLVED'
   * @param {string} [params.discrepancyType]
   * @param {number} [params.limit=50]
   * @param {number} [params.offset=0]
   */
  async listExceptions({
    vendorId,
    branchId = null,
    status = null,
    discrepancyType = null,
    limit = 50,
    offset = 0,
  }) {
    const where = { vendorId };
    if (branchId) where.branchId = branchId;
    if (status) where.status = status;
    if (discrepancyType) where.discrepancyType = discrepancyType;

    const [total, exceptions] = await Promise.all([
      this.prisma.inventoryReconciliationRecord.count({ where }),
      this.prisma.inventoryReconciliationRecord.findMany({
        where,
        include: {
          listingVariant: { select: { id: true, vendorSku: true, variantTitle: true, listing: { select: { title: true } } } },
          branch: { select: { id: true, name: true, branchCode: true } },
          resolvedByUser: { select: { id: true, displayName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(limit, 100),
        skip: offset,
      }),
    ]);

    return { total, exceptions, limit, offset };
  }
}

module.exports = ReconciliationRepository;


// =========================================================================
// ONE KEEP — Inventory Service (Part 5)
// Domain service coordinating multi-branch stock levels, atomic reservations,
// branch transfers, POS sync events, bulk imports, and reconciliation.
// =========================================================================

const { getPrismaClient } = require('../../infrastructure/prisma/client');
const {
  InventoryRepository,
  StockTransferRepository,
  PosRepository,
  InventoryImportRepository,
  ReconciliationRepository,
} = require('../../repositories');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class InventoryService {
  /**
   * @param {Object} [deps]
   * @param {InventoryRepository} [deps.inventoryRepo]
   * @param {StockTransferRepository} [deps.stockTransferRepo]
   * @param {PosRepository} [deps.posRepo]
   * @param {InventoryImportRepository} [deps.importRepo]
   * @param {ReconciliationRepository} [deps.reconciliationRepo]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor(deps = {}) {
    const prisma = deps.prisma || getPrismaClient();
    this.prisma = prisma;
    this.inventoryRepo = deps.inventoryRepo || new InventoryRepository(prisma);
    this.stockTransferRepo = deps.stockTransferRepo || new StockTransferRepository(prisma);
    this.posRepo = deps.posRepo || new PosRepository(prisma);
    this.importRepo = deps.importRepo || new InventoryImportRepository(prisma);
    this.reconciliationRepo = deps.reconciliationRepo || new ReconciliationRepository(prisma);
  }

  // ==========================================
  // 1. INVENTORY BALANCES & ADJUSTMENTS
  // ==========================================

  async getBranchInventory({ branchId, vendorId, search, categoryId, lowStockOnly, limit, offset }) {
    return this.inventoryRepo.getBranchInventory({
      branchId,
      vendorId,
      search,
      categoryId,
      lowStockOnly,
      limit,
      offset,
    });
  }

  async getVariantStockAcrossBranches({ listingVariantId, vendorId, allowedBranchIds = null }) {
    if (vendorId && typeof this.prisma?.listingVariant?.findFirst === 'function') {
      const variant = await this.prisma.listingVariant.findFirst({
        where: { id: listingVariantId },
        include: { listing: { select: { vendorId: true } } },
      });
      if (variant && (variant.vendorId || variant.listing?.vendorId) && (variant.vendorId || variant.listing?.vendorId) !== vendorId) {
        throw new AppError('Unauthorized: variant does not belong to requested vendor', 403, ErrorCodes.FORBIDDEN);
      }
    }
    const result = await this.inventoryRepo.getVariantStockAcrossBranches({
      listingVariantId,
      vendorId,
    });
    if (Array.isArray(allowedBranchIds) && Array.isArray(result?.branches)) {
      result.branches = result.branches.filter((b) => allowedBranchIds.includes(b.branchId || b.branch?.id));
    }
    return result;
  }

  async getInventoryMovementHistory({ branchId, listingVariantId, movementType, startDate, endDate, limit, offset }) {
    return this.inventoryRepo.getInventoryMovementHistory({
      branchId,
      listingVariantId,
      movementType,
      startDate,
      endDate,
      limit,
      offset,
    });
  }

  async adjustStock({
    branchId,
    listingVariantId,
    adjustmentType,
    quantityDelta,
    reason,
    performedByUserId,
    idempotencyKey,
    referenceDocumentType,
    referenceDocumentId,
  }) {
    try {
      return await this.inventoryRepo.adjustStock({
        branchId,
        listingVariantId,
        adjustmentType,
        quantityDelta,
        reason,
        performedByUserId,
        idempotencyKey,
        referenceDocumentType,
        referenceDocumentId,
      });
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      if (
        err?.message &&
        (err.message.includes('Insufficient') ||
          err.message.includes('Invalid adjustment') ||
          err.message.includes('must be') ||
          err.message.includes('positive') ||
          err.message.includes('non-zero'))
      ) {
        throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
      }
      throw err;
    }
  }

  async deleteBranchInventoryItem({ branchId, listingVariantId, vendorId, performedByUserId }) {
    return this.inventoryRepo.deleteBranchInventoryItem({
      branchId,
      listingVariantId,
      vendorId,
      performedByUserId,
    });
  }

  // ==========================================
  // 2. STOCK RESERVATIONS
  // ==========================================

  async reserveStock({ branchId, listingVariantId, requestedQty, checkoutSessionId, userId, ttlMinutes }) {
    const result = await this.inventoryRepo.atomicReserveStock({
      branchId,
      listingVariantId,
      requestedQty,
      checkoutSessionId,
      userId,
      ttlMinutes,
    });

    if (!result.success) {
      throw new AppError('Insufficient inventory stock for requested reservation', 409, ErrorCodes.CONFLICT, {
        reason: result.error,
      });
    }

    return result;
  }

  async consumeReservation({ reservationId, referenceOrderId, performedByUserId, allowInternalFulfillment = false }) {
    try {
      return await this.inventoryRepo.consumeReservation({
        reservationId,
        referenceOrderId,
        performedByUserId,
        allowInternalFulfillment,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async cancelReservation({ reservationId, userId, reason, allowSystemCancel = false }) {
    try {
      return await this.inventoryRepo.cancelReservation({
        reservationId,
        userId,
        reason,
        allowSystemCancel,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async releaseExpiredReservations(batchLimit = 100) {
    return this.inventoryRepo.releaseExpiredReservations(batchLimit);
  }

  // ==========================================
  // 3. BRANCH-TO-BRANCH STOCK TRANSFERS
  // ==========================================

  async createTransferRequest({ vendorId, sourceBranchId, targetBranchId, requestedByUserId, notes, items }) {
    try {
      return await this.stockTransferRepo.createTransferRequest({
        vendorId,
        sourceBranchId,
        targetBranchId,
        requestedByUserId,
        notes,
        items,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async approveTransfer({ transferId, vendorId, approvedByUserId }) {
    try {
      return await this.stockTransferRepo.approveTransfer({
        transferId,
        vendorId,
        approvedByUserId,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async rejectTransfer({ transferId, vendorId, rejectionReason }) {
    try {
      return await this.stockTransferRepo.rejectTransfer({
        transferId,
        vendorId,
        rejectionReason,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async cancelTransfer({ transferId, vendorId, cancelledByUserId, cancellationReason }) {
    try {
      return await this.stockTransferRepo.cancelTransfer({
        transferId,
        vendorId,
        cancelledByUserId,
        cancellationReason,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async dispatchTransfer({ transferId, vendorId, dispatchedByUserId, trackingNumber, carrier }) {
    try {
      return await this.stockTransferRepo.dispatchTransfer({
        transferId,
        vendorId,
        dispatchedByUserId,
        trackingNumber,
        carrier,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async receiveTransfer({ transferId, vendorId, receivedByUserId, items }) {
    try {
      return await this.stockTransferRepo.receiveTransfer({
        transferId,
        vendorId,
        receivedByUserId,
        items,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async getTransferDetails({ transferId, vendorId }) {
    const transfer = await this.stockTransferRepo.getTransferDetails({ transferId, vendorId });
    if (!transfer) {
      throw new AppError('Stock transfer not found', 404, ErrorCodes.NOT_FOUND);
    }
    return transfer;
  }

  async listTransfers({ vendorId, branchId, status, limit, offset }) {
    return this.stockTransferRepo.listTransfers({ vendorId, branchId, status, limit, offset });
  }

  // ==========================================
  // 4. POS INTEGRATION
  // ==========================================

  async configurePos({ vendorId, branchId, providerName, syncMode, apiKey, webhookSecret, settingsJson, isActive }) {
    if (vendorId && branchId && typeof this.prisma?.vendorBranch?.findFirst === 'function') {
      const branch = await this.prisma.vendorBranch.findFirst({
        where: { id: branchId, vendorId },
      });
      if (!branch) {
        throw new AppError('Branch does not belong to the selected vendor', 403, ErrorCodes.FORBIDDEN);
      }
    }
    try {
      return await this.posRepo.createOrUpdateConfig({
        vendorId,
        branchId,
        providerName,
        syncMode,
        apiKey,
        webhookSecret,
        settingsJson,
        isActive,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async ingestPosWebhook({ configId, vendorId, branchId, rawPayload, signatureHeader, timestampHeader, webhookSecret, eventData }) {
    // 1. Verify HMAC and timestamp replay tolerance
    const secret = webhookSecret || process.env.POS_WEBHOOK_SECRET || 'onekeep_pos_default_secret';
    const verification = this.posRepo.verifyHmacSignature({
      rawPayload,
      signatureHeader,
      timestampHeader,
      webhookSecret: secret,
    });

    if (!verification.isValid) {
      throw new AppError(verification.error || 'POS Webhook signature verification failed', 401, ErrorCodes.UNAUTHORIZED);
    }

    // 2. Ingest event
    return this.posRepo.ingestEvent({
      configId,
      vendorId,
      branchId,
      externalEventId: eventData.externalEventId,
      eventType: eventData.eventType,
      externalSku: eventData.externalSku,
      listingVariantId: eventData.listingVariantId,
      quantityDelta: eventData.quantityDelta,
      rawPayloadJson: rawPayload,
      occurredAt: eventData.occurredAt ? new Date(eventData.occurredAt) : new Date(),
    });
  }

  async listPosSyncEvents({ vendorId = null, configId, branchId, processingStatus, limit, offset }) {
    return this.posRepo.listSyncEvents({ vendorId, configId, branchId, processingStatus, limit, offset });
  }

  // ==========================================
  // 5. BULK INVENTORY IMPORTS
  // ==========================================

  async previewImportBatch({ vendorId, branchId, fileName, fileFormat, rows, userId }) {
    try {
      return await this.importRepo.createImportBatch({
        vendorId,
        branchId,
        fileName,
        fileFormat,
        rows,
        userId,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async confirmImportBatch({ importJobId, vendorId, branchId, confirmedByUserId }) {
    try {
      return await this.importRepo.confirmImportBatch({
        importJobId,
        vendorId,
        branchId,
        confirmedByUserId,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async getImportJob({ importJobId, vendorId }) {
    const job = await this.importRepo.getImportJob({ importJobId, vendorId });
    if (!job) {
      throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
    }
    return job;
  }

  async listImportJobs({ vendorId, limit, offset }) {
    return this.importRepo.listImportJobs({ vendorId, limit, offset });
  }

  // ==========================================
  // 6. RECONCILIATION & EXCEPTIONS
  // ==========================================

  async runReconciliationAudit({ vendorId, branchId, physicalCounts, notes }) {
    try {
      return await this.reconciliationRepo.runReconciliationAudit({
        vendorId,
        branchId,
        physicalCounts,
        notes,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async resolveDiscrepancy({ reconciliationId, vendorId, resolutionAction, resolutionNotes, resolvedByUserId }) {
    try {
      return await this.reconciliationRepo.resolveDiscrepancy({
        reconciliationId,
        vendorId,
        resolutionAction,
        resolutionNotes,
        resolvedByUserId,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.message === 'Import job not found') {
        throw new AppError('Import job not found', 404, ErrorCodes.NOT_FOUND);
      }
      throw new AppError(err.message, 400, ErrorCodes.BAD_REQUEST);
    }
  }

  async listReconciliationExceptions({ vendorId, branchId, status, discrepancyType, limit, offset }) {
    return this.reconciliationRepo.listExceptions({
      vendorId,
      branchId,
      status,
      discrepancyType,
      limit,
      offset,
    });
  }
}

module.exports = InventoryService;

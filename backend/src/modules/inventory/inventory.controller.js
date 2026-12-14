// =========================================================================
// ONE KEEP — Inventory Controller (Part 5)
// HTTP request handling for inventory balances, stock reservations,
// branch transfers, POS sync events, bulk imports, and reconciliation.
// =========================================================================

const InventoryService = require('./inventory.service');
const {
  adjustStockSchema,
  reserveStockSchema,
  consumeReservationSchema,
  cancelReservationSchema,
  createTransferSchema,
  dispatchTransferSchema,
  receiveTransferSchema,
  rejectTransferSchema,
  cancelTransferSchema,
  posConfigSchema,
  posWebhookEventSchema,
  importBatchSchema,
  reconciliationAuditSchema,
  resolveDiscrepancySchema,
} = require('./inventory.validation');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class InventoryController {
  /**
   * @param {InventoryService} [service]
   */
  constructor(service = null) {
    this.service = service || new InventoryService();

    // Bind all handlers to this instance
    this.getBranchInventory = this.getBranchInventory.bind(this);
    this.getVariantStock = this.getVariantStock.bind(this);
    this.getMovements = this.getMovements.bind(this);
    this.adjustStock = this.adjustStock.bind(this);
    this.deleteBranchInventoryItem = this.deleteBranchInventoryItem.bind(this);
    this.reserveStock = this.reserveStock.bind(this);
    this.consumeReservation = this.consumeReservation.bind(this);
    this.cancelReservation = this.cancelReservation.bind(this);
    this.reapExpiredReservations = this.reapExpiredReservations.bind(this);
    this.createTransfer = this.createTransfer.bind(this);
    this.approveTransfer = this.approveTransfer.bind(this);
    this.rejectTransfer = this.rejectTransfer.bind(this);
    this.cancelTransfer = this.cancelTransfer.bind(this);
    this.dispatchTransfer = this.dispatchTransfer.bind(this);
    this.receiveTransfer = this.receiveTransfer.bind(this);
    this.getTransfer = this.getTransfer.bind(this);
    this.listTransfers = this.listTransfers.bind(this);
    this.configurePos = this.configurePos.bind(this);
    this.handlePosWebhook = this.handlePosWebhook.bind(this);
    this.listPosEvents = this.listPosEvents.bind(this);
    this.previewImport = this.previewImport.bind(this);
    this.confirmImport = this.confirmImport.bind(this);
    this.getImportJob = this.getImportJob.bind(this);
    this.listImportJobs = this.listImportJobs.bind(this);
    this.auditCycleCount = this.auditCycleCount.bind(this);
    this.listExceptions = this.listExceptions.bind(this);
    this.resolveDiscrepancy = this.resolveDiscrepancy.bind(this);
  }

  _resolveVendorId(req) {
    if (req.auth?.isCoreAdmin) {
      return req.vendorScopeId || req.query?.vendorId || req.body?.vendorId || req.headers?.['x-vendor-id'] || null;
    }
    if (req.vendorScopeId) return req.vendorScopeId;
    const scopes = Array.isArray(req.auth?.vendorScopes) ? req.auth.vendorScopes : [];
    const requested = req.headers?.['x-vendor-id'] || req.query?.vendorId || req.body?.vendorId || null;
    if (requested) {
      const matched = scopes.find((vs) => vs.vendorId === requested);
      if (!matched) {
        throw new AppError('Unauthorized: not a member of the requested vendor', 403, ErrorCodes.FORBIDDEN);
      }
      return matched.vendorId;
    }
    if (scopes.length === 1) return scopes[0].vendorId;
    return req.user?.vendorId || null;
  }

  _assertBranchAuthorized(req, branchId) {
    if (!branchId || req.auth?.isCoreAdmin) return;
    const scope = req.vendorScope;
    if (!scope || scope.isCoreAdminOverride || scope.isAllBranches) return;
    if (!Array.isArray(scope.branchIds) || !scope.branchIds.includes(branchId)) {
      throw new AppError('Unauthorized: branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN);
    }
  }

  // 1. INVENTORY BALANCES & AUDIT MOVEMENTS
  async getBranchInventory(req, res, next) {
    try {
      const { branchId } = req.params;
      const { search, categoryId, lowStockOnly, limit, offset } = req.query;
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.getBranchInventory({
        branchId,
        vendorId,
        search,
        categoryId,
        lowStockOnly: lowStockOnly === 'true',
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async getVariantStock(req, res, next) {
    try {
      const { variantId } = req.params;
      const vendorId = this._resolveVendorId(req);
      if (!vendorId) {
        throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
      }

      const result = await this.service.getVariantStockAcrossBranches({
        listingVariantId: variantId,
        vendorId,
        allowedBranchIds:
          !req.auth?.isCoreAdmin && req.vendorScope && !req.vendorScope.isAllBranches
            ? req.vendorScope.branchIds
            : null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async getMovements(req, res, next) {
    try {
      const { branchId } = req.params;
      const { listingVariantId, movementType, startDate, endDate, limit, offset } = req.query;

      const result = await this.service.getInventoryMovementHistory({
        branchId,
        listingVariantId,
        movementType,
        startDate,
        endDate,
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async adjustStock(req, res, next) {
    try {
      const { branchId } = req.params;
      const validated = adjustStockSchema.parse(req.body);

      const result = await this.service.adjustStock({
        branchId,
        listingVariantId: validated.listingVariantId,
        adjustmentType: validated.adjustmentType,
        quantityDelta: validated.quantityDelta,
        reason: validated.reason,
        performedByUserId: req.auth?.userId,
        idempotencyKey: validated.idempotencyKey || req.headers['idempotency-key'],
        referenceDocumentType: validated.referenceDocumentType,
        referenceDocumentId: validated.referenceDocumentId,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  // 2. STOCK RESERVATIONS
  async reserveStock(req, res, next) {
    try {
      const validated = reserveStockSchema.parse(req.body);

      const result = await this.service.reserveStock({
        branchId: validated.branchId,
        listingVariantId: validated.listingVariantId,
        requestedQty: validated.requestedQty,
        checkoutSessionId: validated.checkoutSessionId,
        userId: req.auth?.userId,
        ttlMinutes: validated.ttlMinutes,
      });

      return res.status(201).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async consumeReservation(req, res, next) {
    try {
      const { reservationId } = req.params;
      const validated = consumeReservationSchema.parse(req.body);

      const result = await this.service.consumeReservation({
        reservationId,
        referenceOrderId: validated.referenceOrderId,
        performedByUserId: req.auth?.userId,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async cancelReservation(req, res, next) {
    try {
      const { reservationId } = req.params;
      const validated = cancelReservationSchema.parse(req.body || {});

      const result = await this.service.cancelReservation({
        reservationId,
        userId: req.auth?.userId,
        reason: validated.reason || 'User cancelled checkout',
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async reapExpiredReservations(req, res, next) {
    try {
      const batchLimit = req.query.batchLimit ? parseInt(req.query.batchLimit, 10) : 100;
      const result = await this.service.releaseExpiredReservations(batchLimit);

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  // 3. BRANCH-TO-BRANCH TRANSFERS
  async createTransfer(req, res, next) {
    try {
      const validated = createTransferSchema.parse(req.body);
      const vendorId = this._resolveVendorId(req);

      if (!vendorId) {
        throw new AppError('Vendor context required to initiate transfer', 403, ErrorCodes.FORBIDDEN);
      }

      this._assertBranchAuthorized(req, validated.sourceBranchId);

      const result = await this.service.createTransferRequest({
        vendorId,
        sourceBranchId: validated.sourceBranchId,
        targetBranchId: validated.targetBranchId,
        requestedByUserId: req.auth?.userId,
        notes: validated.notes,
        items: validated.items,
      });

      return res.status(201).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async approveTransfer(req, res, next) {
    try {
      const { transferId } = req.params;
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.approveTransfer({
        transferId,
        vendorId,
        approvedByUserId: req.auth?.userId,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async rejectTransfer(req, res, next) {
    try {
      const { transferId } = req.params;
      const validated = rejectTransferSchema.parse(req.body);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.rejectTransfer({
        transferId,
        vendorId,
        rejectionReason: validated.rejectionReason,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async cancelTransfer(req, res, next) {
    try {
      const { transferId } = req.params;
      const validated = cancelTransferSchema.parse(req.body);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.cancelTransfer({
        transferId,
        vendorId,
        cancelledByUserId: req.auth?.userId,
        cancellationReason: validated.cancellationReason,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async dispatchTransfer(req, res, next) {
    try {
      const { transferId } = req.params;
      const validated = dispatchTransferSchema.parse(req.body || {});
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.dispatchTransfer({
        transferId,
        vendorId,
        dispatchedByUserId: req.auth?.userId,
        trackingNumber: validated.trackingNumber,
        carrier: validated.carrier,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async receiveTransfer(req, res, next) {
    try {
      const { transferId } = req.params;
      const validated = receiveTransferSchema.parse(req.body);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.receiveTransfer({
        transferId,
        vendorId,
        receivedByUserId: req.auth?.userId,
        items: validated.items,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async getTransfer(req, res, next) {
    try {
      const { transferId } = req.params;
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.getTransferDetails({ transferId, vendorId });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async listTransfers(req, res, next) {
    try {
      const { branchId, status, limit, offset } = req.query;
      const vendorId = this._resolveVendorId(req);
      if (branchId) {
        this._assertBranchAuthorized(req, branchId);
      }

      const result = await this.service.listTransfers({
        vendorId,
        branchId,
        status,
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  // 4. POS INTEGRATION
  async configurePos(req, res, next) {
    try {
      const validated = posConfigSchema.parse(req.body);
      const vendorId = this._resolveVendorId(req);
      this._assertBranchAuthorized(req, validated.branchId);

      const result = await this.service.configurePos({
        vendorId,
        branchId: validated.branchId,
        providerName: validated.providerName,
        syncMode: validated.syncMode,
        apiKey: validated.apiKey,
        webhookSecret: validated.webhookSecret,
        settingsJson: validated.settingsJson,
        isActive: validated.isActive,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async handlePosWebhook(req, res, next) {
    try {
      const { configId } = req.query;
      const signatureHeader = req.headers['x-pos-signature'];
      const timestampHeader = req.headers['x-pos-timestamp'];

      const validated = posWebhookEventSchema.parse(req.body);
      const vendorId = req.vendorScopeId || req.body?.vendorId || null;
      const branchId = req.body.branchId || req.params.branchId;

      const result = await this.service.ingestPosWebhook({
        configId,
        vendorId,
        branchId,
        rawPayload: req.body,
        signatureHeader,
        timestampHeader,
        webhookSecret: process.env.POS_WEBHOOK_SECRET,
        eventData: validated,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async listPosEvents(req, res, next) {
    try {
      const { configId, branchId, processingStatus, limit, offset } = req.query;
      const vendorId = this._resolveVendorId(req);
      if (branchId) {
        this._assertBranchAuthorized(req, branchId);
      }

      const result = await this.service.listPosSyncEvents({
        vendorId,
        configId,
        branchId,
        processingStatus,
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  // 5. BULK INVENTORY IMPORTS
  async previewImport(req, res, next) {
    try {
      const validated = importBatchSchema.parse(req.body);
      const vendorId = this._resolveVendorId(req);
      this._assertBranchAuthorized(req, validated.branchId);

      const result = await this.service.previewImportBatch({
        vendorId,
        branchId: validated.branchId,
        fileName: validated.fileName,
        fileFormat: validated.fileFormat,
        rows: validated.rows,
        userId: req.auth?.userId,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async confirmImport(req, res, next) {
    try {
      const { importJobId } = req.params;
      const { branchId } = req.body || {};
      const vendorId = this._resolveVendorId(req);
      if (branchId) {
        this._assertBranchAuthorized(req, branchId);
      }

      const result = await this.service.confirmImportBatch({
        importJobId,
        vendorId,
        branchId,
        confirmedByUserId: req.auth?.userId,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async getImportJob(req, res, next) {
    try {
      const { importJobId } = req.params;
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.getImportJob({ importJobId, vendorId });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async listImportJobs(req, res, next) {
    try {
      const { limit, offset } = req.query;
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.listImportJobs({
        vendorId,
        limit: limit ? parseInt(limit, 10) : 20,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  // 6. RECONCILIATIONS & EXCEPTIONS
  async auditCycleCount(req, res, next) {
    try {
      const validated = reconciliationAuditSchema.parse(req.body);
      const vendorId = this._resolveVendorId(req);
      this._assertBranchAuthorized(req, validated.branchId);

      const result = await this.service.runReconciliationAudit({
        vendorId,
        branchId: validated.branchId,
        physicalCounts: validated.physicalCounts,
        notes: validated.notes,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async listExceptions(req, res, next) {
    try {
      const { branchId, status, discrepancyType, limit, offset } = req.query;
      const vendorId = this._resolveVendorId(req);
      if (branchId) {
        this._assertBranchAuthorized(req, branchId);
      }

      const result = await this.service.listReconciliationExceptions({
        vendorId,
        branchId,
        status,
        discrepancyType,
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async resolveDiscrepancy(req, res, next) {
    try {
      const { reconciliationId } = req.params;
      const validated = resolveDiscrepancySchema.parse(req.body);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.resolveDiscrepancy({
        reconciliationId,
        vendorId,
        resolutionAction: validated.resolutionAction,
        resolutionNotes: validated.resolutionNotes,
        resolvedByUserId: req.auth?.userId,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }

  async deleteBranchInventoryItem(req, res, next) {
    try {
      const { branchId, listingVariantId } = req.params;
      adjustStockSchema.shape.listingVariantId.parse(branchId);
      adjustStockSchema.shape.listingVariantId.parse(listingVariantId);
      this._assertBranchAuthorized(req, branchId);
      const vendorId = this._resolveVendorId(req);

      const result = await this.service.deleteBranchInventoryItem({
        branchId,
        listingVariantId,
        vendorId,
        performedByUserId: req.auth?.userId || null,
      });

      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = InventoryController;


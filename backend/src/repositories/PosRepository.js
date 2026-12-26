// =========================================================================
// ONE KEEP — POS Repository
// Provider-agnostic POS integration, HMAC signature verification,
// replay defense, event deduplication, and atomic stock synchronization.
// =========================================================================

const crypto = require('crypto');
const { Prisma } = require('@prisma/client');

class PosRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Hash secret keys using SHA-256 for secure storage.
   * @param {string} secret
   */
  static hashSecret(secret) {
    if (!secret) return null;
    return crypto.createHash('sha256').update(secret).digest('hex');
  }

  /**
   * Verify HMAC-SHA256 signature and timestamp tolerance for replay attack defense.
   * 
   * @param {Object} params
   * @param {string|Buffer|Object} params.rawPayload - Raw request body
   * @param {string} params.signatureHeader - Received hex signature
   * @param {string|number} params.timestampHeader - Request timestamp header (ISO or ms epoch)
   * @param {string} params.webhookSecret - Secret shared with the POS provider
   * @param {number} [params.toleranceSeconds=300] - 5-minute replay window tolerance
   * @returns {{isValid: boolean, error?: string}}
   */
  verifyHmacSignature({
    rawPayload,
    signatureHeader,
    timestampHeader,
    webhookSecret,
    toleranceSeconds = 300,
  }) {
    if (!signatureHeader || !timestampHeader || !webhookSecret) {
      return { isValid: false, error: 'Missing signature, timestamp, or secret' };
    }

    // 1. Enforce timestamp freshness (Replay attack defense)
    const requestTime = new Date(timestampHeader).getTime();
    if (isNaN(requestTime)) {
      return { isValid: false, error: 'Invalid timestamp format' };
    }

    const now = Date.now();
    const timeDeltaMs = Math.abs(now - requestTime);
    if (timeDeltaMs > toleranceSeconds * 1000) {
      return { isValid: false, error: 'Timestamp outside replay tolerance window (5-minute maximum TTL)' };
    }

    // 2. Compute expected HMAC
    const payloadStr = typeof rawPayload === 'string' ? rawPayload : JSON.stringify(rawPayload);
    const signedContent = `${timestampHeader}.${payloadStr}`;
    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(signedContent)
      .digest('hex');

    // 3. Constant-time comparison to prevent timing attacks
    const sigBuffer = Buffer.from(signatureHeader, 'hex');
    const expectedBuffer = Buffer.from(expectedSignature, 'hex');

    if (sigBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(sigBuffer, expectedBuffer)) {
      return { isValid: false, error: 'Invalid HMAC signature' };
    }

    return { isValid: true };
  }

  /**
   * Configure or update POS integration for a branch.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.branchId
   * @param {string} params.providerName - e.g. 'PETPOOJA', 'POSIST', 'SQUARE', 'CUSTOM'
   * @param {string} [params.syncMode='WEBHOOK_PUSH']
   * @param {string} [params.apiKey]
   * @param {string} [params.webhookSecret]
   * @param {Object} [params.settingsJson={}]
   * @param {boolean} [params.isActive=true]
   */
  async createOrUpdateConfig({
    vendorId,
    branchId,
    providerName,
    syncMode = 'WEBHOOK_PUSH',
    apiKey = null,
    webhookSecret = null,
    settingsJson = {},
    isActive = true,
  }) {
    const apiKeyHash = apiKey ? PosRepository.hashSecret(apiKey) : null;
    const webhookSecretHash = webhookSecret ? PosRepository.hashSecret(webhookSecret) : null;

    // Verify branch belongs to vendor
    const branch = await this.prisma.vendorBranch.findFirst({
      where: { id: branchId, vendorId },
    });
    if (!branch) throw new Error(`Branch ${branchId} does not belong to vendor ${vendorId}`);

    return this.prisma.posIntegrationConfig.upsert({
      where: {
        branchId_providerName: { branchId, providerName },
      },
      create: {
        vendorId,
        branchId,
        providerName,
        syncMode,
        apiKeyHash,
        webhookSecretHash,
        settingsJson,
        isActive,
      },
      update: {
        syncMode,
        ...(apiKeyHash ? { apiKeyHash } : {}),
        ...(webhookSecretHash ? { webhookSecretHash } : {}),
        settingsJson,
        isActive,
        updatedAt: new Date(),
      },
    });
  }

  /**
   * Ingest and process a POS inventory event with idempotency deduplication.
   * 
   * @param {Object} params
   * @param {string} params.configId - POS configuration UUID
   * @param {string} params.vendorId - Tenant vendor UUID
   * @param {string} params.branchId - Branch UUID
   * @param {string} params.externalEventId - Unique ID from the POS provider
   * @param {string} params.eventType - 'SALE', 'RETURN', 'INVENTORY_SYNC'
   * @param {string} params.externalSku - SKU identifier in POS
   * @param {string} [params.listingVariantId] - Optional variant UUID if known
   * @param {number|string} params.quantityDelta - Quantity sold, returned, or absolute count
   * @param {Object} [params.rawPayloadJson={}] - Full raw payload for auditing
   * @param {Date} [params.occurredAt]
   */
  async ingestEvent({
    configId,
    vendorId,
    branchId,
    externalEventId,
    eventType,
    externalSku,
    listingVariantId = null,
    quantityDelta,
    rawPayloadJson = {},
    occurredAt = new Date(),
  }) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Deduplication check: (configId, externalEventId)
      const existing = await tx.posSyncEvent.findUnique({
        where: {
          configId_externalEventId: { configId, externalEventId },
        },
      });

      if (existing) {
        return {
          isDuplicate: true,
          status: existing.processingStatus,
          eventId: existing.id,
          event: existing,
        };
      }

      const qtyDecimal = new Prisma.Decimal(quantityDelta);

      // 2. Resolve listing variant if not provided
      let resolvedVariantId = listingVariantId;
      if (!resolvedVariantId) {
        const variant = await tx.listingVariant.findFirst({
          where: {
            vendorSku: externalSku,
            listing: { vendorId },
          },
          select: { id: true },
        });

        if (variant) {
          resolvedVariantId = variant.id;
        }
      }

      // 3. Handle unknown SKU exception
      if (!resolvedVariantId) {
        const failedEvent = await tx.posSyncEvent.create({
          data: {
            configId,
            vendorId,
            branchId,
            externalEventId,
            eventType,
            externalSku,
            quantityDelta: qtyDecimal,
            rawPayloadJson,
            processingStatus: 'UNKNOWN_SKU',
            failureReason: `External SKU '${externalSku}' could not be resolved to any vendor listing variant`,
            occurredAt,
          },
        });

        // Create an inventory reconciliation exception
        await tx.inventoryReconciliationRecord.create({
          data: {
            vendorId,
            branchId,
            listingVariantId: '00000000-0000-0000-0000-000000000000', // placeholder or skipped if constraint
            expectedQty: new Prisma.Decimal(0),
            actualQty: qtyDecimal,
            discrepancyDelta: qtyDecimal,
            discrepancyType: 'POS_UNKNOWN_SKU',
            status: 'OPEN',
            resolutionNotes: `POS event ${externalEventId} reported unknown SKU: ${externalSku}`,
          },
        }).catch(() => {
          // If foreign key constraint requires a valid variant, bypass or log
        });

        return {
          isDuplicate: false,
          status: 'UNKNOWN_SKU',
          eventId: failedEvent.id,
          error: `External SKU '${externalSku}' not recognized`,
        };
      }

      // 4. Ensure inventory_balance record exists for branch & variant
      let balance = await tx.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId, listingVariantId: resolvedVariantId } },
      });

      if (!balance) {
        balance = await tx.inventoryBalance.create({
          data: {
            branchId,
            listingVariantId: resolvedVariantId,
            onHandQty: new Prisma.Decimal(0),
            reservedQty: new Prisma.Decimal(0),
            transferReservedQty: new Prisma.Decimal(0),
            damagedQty: new Prisma.Decimal(0),
            inTransitQty: new Prisma.Decimal(0),
          },
        });
      }

      // 5. Apply balance update according to POS event type
      let movementType;
      let balanceDelta = qtyDecimal;
      let isNegativeOversell = false;

      if (eventType === 'SALE' || qtyDecimal.lt(0)) {
        movementType = 'OFFLINE_POS_SALE';
        const saleQty = qtyDecimal.abs();
        balanceDelta = saleQty.negated();

        // Check if on_hand is less than requested sale
        if (new Prisma.Decimal(balance.onHandQty).lt(saleQty)) {
          isNegativeOversell = true;
        }

        // Adjust balance (POS physical sales take precedence; if physical stock sold out, adjust on-hand)
        await tx.$executeRaw`
          UPDATE inventory_balances
          SET 
            on_hand_qty = GREATEST(0, on_hand_qty - ${saleQty}),
            last_movement_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE branch_id = ${branchId}::uuid
            AND listing_variant_id = ${resolvedVariantId}::uuid;
        `;
      } else if (eventType === 'RETURN' || (eventType === 'INVENTORY_SYNC' && qtyDecimal.gt(0))) {
        movementType = eventType === 'RETURN' ? 'CUSTOMER_RETURN' : 'POS_SYNC_ADJUSTMENT';
        const returnQty = qtyDecimal.abs();
        balanceDelta = returnQty;

        await tx.$executeRaw`
          UPDATE inventory_balances
          SET 
            on_hand_qty = on_hand_qty + ${returnQty},
            last_movement_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE branch_id = ${branchId}::uuid
            AND listing_variant_id = ${resolvedVariantId}::uuid;
        `;
      } else {
        movementType = 'POS_SYNC_ADJUSTMENT';
        balanceDelta = qtyDecimal;
      }

      // 6. Fetch current balance after update
      const updatedBalance = await tx.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId, listingVariantId: resolvedVariantId } },
      });

      // 7. Write immutable audit ledger movement
      await tx.inventoryMovement.create({
        data: {
          branchId,
          listingVariantId: resolvedVariantId,
          movementType,
          quantityDelta: balanceDelta,
          balanceAfterOnHand: updatedBalance.onHandQty,
          balanceAfterReserved: updatedBalance.reservedQty,
          balanceAfterTransferReserved: updatedBalance.transferReservedQty,
          balanceAfterDamaged: updatedBalance.damagedQty,
          referenceDocumentType: 'POS_SYNC_EVENT',
          referenceDocumentId: externalEventId,
          reason: `POS ${eventType} event: ${externalEventId} (SKU: ${externalSku})`,
          idempotencyKey: `POS-${configId}-${externalEventId}`,
        },
      });

      // 8. If overselling occurred at POS, record reconciliation exception
      if (isNegativeOversell) {
        await tx.inventoryReconciliationRecord.create({
          data: {
            vendorId,
            branchId,
            listingVariantId: resolvedVariantId,
            expectedQty: balance.onHandQty,
            actualQty: updatedBalance.onHandQty,
            discrepancyDelta: balanceDelta,
            discrepancyType: 'POS_NEGATIVE_STOCK',
            status: 'OPEN',
            resolutionNotes: `POS sale ${externalEventId} exceeded recorded on-hand stock (${balance.onHandQty})`,
          },
        });
      }

      // 9. Record completed POS event
      const syncEvent = await tx.posSyncEvent.create({
        data: {
          configId,
          vendorId,
          branchId,
          externalEventId,
          eventType,
          externalSku,
          listingVariantId: resolvedVariantId,
          quantityDelta: qtyDecimal,
          rawPayloadJson,
          processingStatus: 'COMPLETED',
          processedAt: new Date(),
          occurredAt,
        },
      });

      // 10. Update POS config sync status
      await tx.posIntegrationConfig.update({
        where: { id: configId },
        data: {
          lastSyncAt: new Date(),
          lastSyncStatus: 'SUCCESS',
        },
      });

      return {
        isDuplicate: false,
        status: 'COMPLETED',
        eventId: syncEvent.id,
        balance: updatedBalance,
      };
    });
  }

  /**
   * List sync events with status and branch filtering.
   * 
   * @param {Object} params
   * @param {string} [params.configId]
   * @param {string} [params.branchId]
   * @param {string} [params.processingStatus]
   * @param {number} [params.limit=50]
   * @param {number} [params.offset=0]
   */
  async listSyncEvents({
    vendorId = null,
    configId = null,
    branchId = null,
    processingStatus = null,
    limit = 50,
    offset = 0,
  }) {
    const where = {};
    if (vendorId) where.vendorId = vendorId;
    if (configId) where.configId = configId;
    if (branchId) where.branchId = branchId;
    if (processingStatus) where.processingStatus = processingStatus;

    const [total, events] = await Promise.all([
      this.prisma.posSyncEvent.count({ where }),
      this.prisma.posSyncEvent.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        take: Math.min(limit, 100),
        skip: offset,
      }),
    ]);

    return { total, events, limit, offset };
  }
}

module.exports = PosRepository;


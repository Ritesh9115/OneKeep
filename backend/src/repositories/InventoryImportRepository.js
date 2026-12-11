// =========================================================================
// ONE KEEP — Bulk Inventory Import Repository
// CSV / Excel bulk inventory imports with two-phase commit:
// Phase 1: Validation and Preview generation (zero stock alteration)
// Phase 2: Explicit Vendor Confirmation and atomic batch ledger updates
// =========================================================================

const { Prisma } = require('@prisma/client');

class InventoryImportRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Phase 1: Parse, validate, and generate preview for an inventory import batch.
   * Does NOT modify any inventory balances.
   * 
   * @param {Object} params
   * @param {string} params.vendorId - Tenant vendor UUID
   * @param {string} params.branchId - Target branch UUID
   * @param {string} params.fileName - File name
   * @param {string} params.fileFormat - 'CSV' or 'EXCEL'
   * @param {Array<{sku: string, quantity: number|string, action?: string, reason?: string}>} params.rows
   * @param {string} params.userId - Uploader user UUID
   */
  async createImportBatch({
    vendorId,
    branchId,
    fileName,
    fileFormat,
    rows,
    userId,
  }) {
    // 1. Verify branch belongs to vendor
    const branch = await this.prisma.vendorBranch.findFirst({
      where: { id: branchId, vendorId },
    });
    if (!branch) throw new Error(`Branch ${branchId} does not belong to vendor ${vendorId}`);

    if (!rows || rows.length === 0) {
      throw new Error('Import batch must contain at least one row');
    }

    if (rows.length > 5000) {
      throw new Error('Import batch exceeds maximum limit of 5,000 rows per job');
    }

    return this.prisma.$transaction(async (tx) => {
      // 2. Pre-fetch all vendor variants for quick SKU lookup
      const skus = rows.map((r) => r.sku?.trim()).filter(Boolean);
      const variants = await tx.listingVariant.findMany({
        where: {
          vendorSku: { in: skus },
          listing: { vendorId },
        },
        select: { id: true, vendorSku: true, variantTitle: true },
      });
      const variantMap = new Map(variants.map((v) => [v.vendorSku || v.sku, v]));

      // 3. Pre-fetch existing balances for this branch
      const balances = await tx.inventoryBalance.findMany({
        where: {
          branchId,
          listingVariantId: { in: variants.map((v) => v.id) },
        },
      });
      const balanceMap = new Map(balances.map((b) => [b.listingVariantId, b]));

      // 4. Validate each row and prepare preview
      let validRowCount = 0;
      let invalidRowCount = 0;
      let warningsCount = 0;
      const previewRows = [];
      const importRowInserts = [];

      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx];
        const rowNum = idx + 1;
        const sku = row.sku?.trim();
        const action = row.action?.trim()?.toUpperCase() || 'SET_BALANCE'; // SET_BALANCE or ADJUST_DELTA
        const reason = row.reason?.trim() || 'Bulk inventory import';
        const rawQty = row.quantity;

        let status = 'VALIDATED';
        let errorMessage = null;
        let warningMessage = null;
        let projectedOnHand = new Prisma.Decimal(0);
        let delta = new Prisma.Decimal(0);

        if (!sku) {
          status = 'ERROR';
          errorMessage = 'SKU is required';
        } else if (rawQty === undefined || rawQty === null || isNaN(Number(rawQty))) {
          status = 'ERROR';
          errorMessage = 'Valid numerical quantity is required';
        } else {
          const qtyDecimal = new Prisma.Decimal(rawQty);
          const variant = variantMap.get(sku);

          if (!variant) {
            status = 'ERROR';
            errorMessage = `SKU '${sku}' does not match any active listing variant for this vendor`;
          } else {
            const currentBalance = balanceMap.get(variant.id);
            const currentOnHand = currentBalance ? new Prisma.Decimal(currentBalance.onHandQty) : new Prisma.Decimal(0);
            const reserved = currentBalance ? new Prisma.Decimal(currentBalance.reservedQty) : new Prisma.Decimal(0);
            const transferReserved = currentBalance ? new Prisma.Decimal(currentBalance.transferReservedQty) : new Prisma.Decimal(0);
            const damaged = currentBalance ? new Prisma.Decimal(currentBalance.damagedQty) : new Prisma.Decimal(0);
            const locked = reserved.plus(transferReserved).plus(damaged);

            if (action === 'SET_BALANCE') {
              if (qtyDecimal.lt(0)) {
                status = 'ERROR';
                errorMessage = 'Absolute on-hand quantity cannot be negative';
              } else if (qtyDecimal.lt(locked)) {
                status = 'ERROR';
                errorMessage = `New balance (${qtyDecimal}) cannot be lower than locked stock (${locked}: reserved=${reserved}, transfer=${transferReserved}, damaged=${damaged})`;
              } else {
                delta = qtyDecimal.minus(currentOnHand);
                projectedOnHand = qtyDecimal;
              }
            } else if (action === 'ADJUST_DELTA') {
              projectedOnHand = currentOnHand.plus(qtyDecimal);
              if (projectedOnHand.lt(locked)) {
                status = 'ERROR';
                errorMessage = `Resulting stock (${projectedOnHand}) would fall below locked commitments (${locked})`;
              } else {
                delta = qtyDecimal;
              }
            } else {
              status = 'ERROR';
              errorMessage = `Invalid action '${action}'. Expected SET_BALANCE or ADJUST_DELTA`;
            }

            // Warnings for abnormal volume
            if (status === 'VALIDATED') {
              if (delta.abs().gt(10000)) {
                warningMessage = `Large adjustment delta: ${delta}`;
                warningsCount++;
              }
            }
          }
        }

        if (status === 'VALIDATED') {
          validRowCount++;
        } else {
          invalidRowCount++;
        }

        previewRows.push({
          rowNumber: rowNum,
          sku,
          variantId: variantMap.get(sku)?.id || null,
          variantTitle: variantMap.get(sku)?.variantTitle || variantMap.get(sku)?.title || null,
          action,
          quantity: rawQty,
          projectedDelta: delta.toString(),
          projectedOnHand: projectedOnHand.toString(),
          status,
          errorMessage,
          warningMessage,
        });

        importRowInserts.push({
          rowIndex: rowNum,
          rawDataJson: row,
          status: status === 'VALIDATED' ? 'PENDING' : 'ERROR',
          matchedEntityType: variantMap.get(sku) ? 'LISTING_VARIANT' : null,
          matchedEntityId: variantMap.get(sku)?.id || null,
          validationErrorsJson: errorMessage ? { error: errorMessage } : null,
        });
      }

      const previewSummaryJson = {
        fileName: fileName || 'import.csv',
        fileFormat: fileFormat || 'CSV',
        totalRows: rows.length,
        validRows: validRowCount,
        invalidRows: invalidRowCount,
        warningsCount,
        canConfirm: invalidRowCount === 0,
        previewRows: previewRows.slice(0, 100), // First 100 rows in preview summary
      };

      // 5. Create import_jobs record with status VALIDATED (satisfied by chk_ij_status)
      const importJob = await tx.importJob.create({
        data: {
          vendorId,
          branchId,
          jobType: 'INVENTORY_BALANCES',
          totalRows: rows.length,
          processedRows: 0,
          successfulRows: 0,
          failedRows: invalidRowCount,
          status: 'VALIDATED',
          previewSummaryJson,
          createdByUserId: userId,
          rows: {
            create: importRowInserts,
          },
        },
      });

      return {
        importJobId: importJob.id,
        status: importJob.status,
        validCount: validRowCount,
        invalidCount: invalidRowCount,
        rows: previewSummaryJson.previewRows,
        preview: previewSummaryJson,
      };
    });
  }

  /**
   * Phase 2: Explicit Vendor Confirmation of a validated import batch.
   * Atomically executes inventory updates and ledger movements.
   * 
   * @param {Object} params
   * @param {string} params.importJobId
   * @param {string} params.vendorId
   * @param {string} params.branchId
   * @param {string} params.confirmedByUserId
   */
  async confirmImportBatch({ importJobId, vendorId, branchId, confirmedByUserId }) {
    return this.prisma.$transaction(async (tx) => {
      const job = await tx.importJob.findFirst({
        where: { id: importJobId, vendorId },
        include: { rows: true },
      });

      if (!job) throw new Error('Import job not found');
      if (!['VALIDATED', 'PREVIEW_READY'].includes(job.status)) {
        throw new Error(`Import job cannot be confirmed from status '${job.status}'`);
      }

      const preview = job.previewSummaryJson;
      if (!preview || !preview.canConfirm) {
        throw new Error('Import batch contains validation errors and cannot be confirmed');
      }

      // 1. Update job status to PROCESSING
      await tx.importJob.update({
        where: { id: importJobId },
        data: { status: 'PROCESSING' },
      });

      let successfulRows = 0;
      let failedRows = 0;

      // 2. Apply rows
      for (const row of job.rows) {
        if (row.status !== 'PENDING') {
          failedRows++;
          continue;
        }

        try {
          const payload = row.rawDataJson || row.rawPayloadJson || {};
          const rowNum = row.rowIndex ?? row.rowNumber;
          const sku = payload.sku?.trim();
          const action = payload.action?.trim()?.toUpperCase() || 'SET_BALANCE';
          const reason = payload.reason || `Import job ${job.id}`;
          const qty = new Prisma.Decimal(payload.quantity);

          // Find variant
          const variant = await tx.listingVariant.findFirst({
            where: { vendorSku: sku, listing: { vendorId } },
          });

          if (!variant) throw new Error(`SKU ${sku} not found`);

          // Ensure balance record exists
          let balance = await tx.inventoryBalance.findUnique({
            where: { branchId_listingVariantId: { branchId, listingVariantId: variant.id } },
          });

          if (!balance) {
            balance = await tx.inventoryBalance.create({
              data: {
                branchId,
                listingVariantId: variant.id,
                onHandQty: new Prisma.Decimal(0),
                reservedQty: new Prisma.Decimal(0),
                transferReservedQty: new Prisma.Decimal(0),
                damagedQty: new Prisma.Decimal(0),
                inTransitQty: new Prisma.Decimal(0),
              },
            });
          }

          let delta;
          if (action === 'SET_BALANCE') {
            delta = qty.minus(balance.onHandQty);
            await tx.$executeRaw`
              UPDATE inventory_balances
              SET 
                on_hand_qty = ${qty},
                last_movement_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
              WHERE branch_id = ${branchId}::uuid
                AND listing_variant_id = ${variant.id}::uuid;
            `;
          } else {
            delta = qty;
            await tx.$executeRaw`
              UPDATE inventory_balances
              SET 
                on_hand_qty = on_hand_qty + ${qty},
                last_movement_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
              WHERE branch_id = ${branchId}::uuid
                AND listing_variant_id = ${variant.id}::uuid;
            `;
          }

          const updatedBal = await tx.inventoryBalance.findUnique({
            where: { branchId_listingVariantId: { branchId, listingVariantId: variant.id } },
          });

          // Write immutable audit movement
          await tx.inventoryMovement.create({
            data: {
              branchId,
              listingVariantId: variant.id,
              movementType: 'IMPORT_BATCH_UPDATE',
              quantityDelta: delta,
              balanceAfterOnHand: updatedBal.onHandQty,
              balanceAfterReserved: updatedBal.reservedQty,
              balanceAfterTransferReserved: updatedBal.transferReservedQty,
              balanceAfterDamaged: updatedBal.damagedQty,
              referenceDocumentType: 'IMPORT_JOB',
              referenceDocumentId: job.id,
              reason: `${reason} (Row ${rowNum})`,
              performedByUserId: confirmedByUserId,
              idempotencyKey: `IMPORT-${job.id}-${rowNum}`,
            },
          });

          await tx.importRow.update({
            where: { id: row.id },
            data: { status: 'MATCHED_CANONICAL' },
          });

          successfulRows++;
        } catch (err) {
          await tx.importRow.update({
            where: { id: row.id },
            data: { status: 'ERROR', validationErrorsJson: { error: err.message } },
          });
          failedRows++;
        }
      }

      // 3. Mark job COMPLETED
      const finalJob = await tx.importJob.update({
        where: { id: importJobId },
        data: {
          status: failedRows === 0 ? 'COMPLETED' : 'PARTIALLY_FAILED',
          processedRows: successfulRows + failedRows,
          successfulRows,
          failedRows,
          completedAt: new Date(),
        },
      });

      return {
        success: true,
        importJobId: finalJob.id,
        status: finalJob.status,
        successfulRows,
        failedRows,
      };
    });
  }

  /**
   * Get details of an import job.
   */
  async getImportJob({ importJobId, vendorId }) {
    return this.prisma.importJob.findFirst({
      where: { id: importJobId, vendorId },
      include: {
        createdBy: { select: { id: true, displayName: true, email: true } },
      },
    });
  }

  /**
   * List import jobs for a vendor/branch.
   */
  async listImportJobs({ vendorId, limit = 20, offset = 0 }) {
    const where = { vendorId, jobType: { in: ['INVENTORY_BALANCES', 'INVENTORY_IMPORT'] } };
    const [total, jobs] = await Promise.all([
      this.prisma.importJob.count({ where }),
      this.prisma.importJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: Math.min(limit, 50),
        skip: offset,
      }),
    ]);

    return { total, jobs, limit, offset };
  }
}

module.exports = InventoryImportRepository;


// =========================================================================
// WYNKIE — POS & Advanced Store Operations Service (Phase 4)
// Handles POS registers, shifts, drawer reconciliation, barcode lookup,
// split-tender payments (Cash/UPI/Card), atomic stock deduction, GST invoices,
// returns with inspection disposition, exchanges, and operational reports.
// =========================================================================

const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const InvoiceService = require('../../services/InvoiceService');
const CorePaymentService = require('../../services/PaymentService');
const { toPaise, formatPaise } = require('../../shared/utils/money');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const SUPERVISOR_ROLES = new Set(['VENDOR_OWNER', 'OWNER', 'VENDOR_MANAGER', 'STORE_MANAGER', 'VENDOR_ADMIN']);

function isSupervisorRole(role) {
  return SUPERVISOR_ROLES.has(String(role || '').toUpperCase());
}

class PosService {
  constructor({ prisma = null, invoiceService = null, corePaymentService = null } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.invoiceService = invoiceService || new InvoiceService({ prisma: this.prisma });
    this.corePaymentService = corePaymentService || new CorePaymentService({ prisma: this.prisma });
  }

  // =========================================================================
  // 1. PRODUCT & BARCODE LOOKUP
  // =========================================================================

  async lookupProducts({ vendorId, branchId, query = '', barcode = '' }) {
    if (!vendorId || !branchId) {
      throw new AppError('vendorId and branchId are required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    let variantIdsFromBarcode = null;
    if (barcode && barcode.trim()) {
      const cleanBarcode = barcode.trim();
      const identifiers = await this.prisma.productIdentifier.findMany({
        where: {
          vendorId,
          idValue: cleanBarcode,
          listingVariantId: { not: null },
        },
        select: { listingVariantId: true, idType: true, idValue: true },
      });
      variantIdsFromBarcode = identifiers.map((i) => i.listingVariantId).filter(Boolean);
      if (variantIdsFromBarcode.length === 0) {
        return { items: [], matchedBy: 'BARCODE_NOT_FOUND' };
      }
    }

    const where = {
      isActive: true,
      listing: {
        vendorId,
        isAvailablePos: true,
        listingStatus: { in: ['PUBLISHED', 'ACTIVE'] },
      },
      ...(variantIdsFromBarcode ? { id: { in: variantIdsFromBarcode } } : {}),
      ...(query && query.trim()
        ? {
            OR: [
              { variantTitle: { contains: query.trim(), mode: 'insensitive' } },
              { vendorSku: { contains: query.trim(), mode: 'insensitive' } },
              { listing: { title: { contains: query.trim(), mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const variants = await this.prisma.listingVariant.findMany({
      where,
      take: 30,
      include: {
        listing: {
          select: {
            id: true,
            title: true,
            categoryId: true,
            vendorId: true,
            catalogProduct: { select: { hsnCode: true, taxRate: true } },
          },
        },
        productIdentifiers: {
          select: { idType: true, idValue: true },
        },
        inventoryBalances: {
          where: { branchId },
          select: { onHandQty: true, reservedQty: true, transferReservedQty: true, damagedQty: true },
        },
      },
    });

    const items = variants.map((v) => {
      const bal = v.inventoryBalances?.[0];
      const sellableQty = bal
        ? Math.max(
            0,
            Number(bal.onHandQty || 0) -
              Number(bal.reservedQty || 0) -
              Number(bal.transferReservedQty || 0) -
              Number(bal.damagedQty || 0)
          )
        : 0;
      const taxRate = Number(v.attributesJson?.taxRate ?? v.listing?.catalogProduct?.taxRate ?? 0);
      return {
        listingVariantId: v.id,
        listingId: v.listingId,
        title: v.listing?.title || v.variantTitle,
        variantTitle: v.variantTitle,
        sku: v.vendorSku,
        sellingPrice: v.sellingPrice?.toString(),
        mrp: v.mrp?.toString(),
        taxRate,
        hsnCode: v.attributesJson?.hsnCode || v.listing?.catalogProduct?.hsnCode || null,
        sellableQty,
        barcodes: v.productIdentifiers || [],
      };
    });

    return { items, matchedBy: variantIdsFromBarcode ? 'BARCODE' : 'SEARCH' };
  }

  // =========================================================================
  // 2. REGISTERS & SHIFTS
  // =========================================================================

  async createRegister(vendorId, { branchId, registerCode, registerName, assignedUserIds = [] }) {
    const branch = await this.prisma.vendorBranch.findFirst({
      where: { id: branchId, vendorId },
      select: { id: true },
    });
    if (!branch) {
      throw new AppError('Branch does not belong to this vendor', 403, ErrorCodes.FORBIDDEN);
    }

    return this.prisma.posRegister.create({
      data: {
        vendorId,
        branchId,
        registerCode: registerCode.trim().toUpperCase(),
        registerName: registerName.trim(),
        assignedUserIdsJson: assignedUserIds,
        isActive: true,
      },
    });
  }

  async listRegisters(vendorId, branchId = null) {
    const where = { vendorId };
    if (branchId) where.branchId = branchId;
    return this.prisma.posRegister.findMany({
      where,
      orderBy: { createdAt: 'asc' },
    });
  }

  async openShift({ vendorId, branchId, registerId, cashierUserId, openingFloat }) {
    const register = await this.prisma.posRegister.findUnique({ where: { id: registerId } });
    if (!register || register.vendorId !== vendorId || register.branchId !== branchId) {
      throw new AppError('Register not found in authorized vendor branch', 403, ErrorCodes.FORBIDDEN);
    }
    if (!register.isActive) {
      throw new AppError('Register is inactive', 400, ErrorCodes.BAD_REQUEST);
    }

    const openingDecimal = new Prisma.Decimal(openingFloat);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existingOpen = await tx.posShift.findFirst({
          where: { registerId, status: 'OPEN' },
        });
        if (existingOpen) {
          throw new AppError('An OPEN shift already exists on this register', 409, ErrorCodes.CONFLICT);
        }

        const shift = await tx.posShift.create({
          data: {
            vendorId,
            branchId,
            registerId,
            cashierUserId,
            status: 'OPEN',
            openingFloat: openingDecimal,
          },
        });

        await tx.posDrawerMovement.create({
          data: {
            shiftId: shift.id,
            vendorId,
            branchId,
            movementType: 'OPENING_FLOAT',
            amount: openingDecimal,
            reason: 'Shift opening float',
            performedByUserId: cashierUserId,
            idempotencyKey: `shift_open_${shift.id}`,
          },
        });

        return shift;
      });
    } catch (err) {
      if (err?.code === 'P2002') {
        throw new AppError('Concurrent shift opening conflict: register already has an OPEN shift', 409, ErrorCodes.CONFLICT);
      }
      throw err;
    }
  }

  async recordDrawerMovement({ vendorId, branchId, shiftId, movementType, amount, reason, performedByUserId, idempotencyKey }) {
    const existing = await this.prisma.posDrawerMovement.findUnique({ where: { idempotencyKey } });
    if (existing) return existing;

    const shift = await this.prisma.posShift.findUnique({ where: { id: shiftId } });
    if (!shift || shift.vendorId !== vendorId || shift.branchId !== branchId) {
      throw new AppError('Shift not found in authorized branch', 403, ErrorCodes.FORBIDDEN);
    }
    if (shift.status !== 'OPEN') {
      throw new AppError('Drawer movements are only permitted on an OPEN shift', 422, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.posDrawerMovement.create({
      data: {
        shiftId,
        vendorId,
        branchId,
        movementType,
        amount: new Prisma.Decimal(amount),
        reason,
        performedByUserId,
        idempotencyKey,
      },
    });
  }

  async getShiftSummary(shiftId, vendorId) {
    const shift = await this.prisma.posShift.findUnique({
      where: { id: shiftId },
      include: {
        drawerMovements: { orderBy: { createdAt: 'asc' } },
        sales: { include: { tenders: true } },
      },
    });
    if (!shift || shift.vendorId !== vendorId) {
      throw new AppError('Shift not found', 404, ErrorCodes.NOT_FOUND);
    }

    let openingFloatPaise = 0;
    let cashSalesPaise = 0;
    let cashChangePaise = 0;
    let cashRefundsPaise = 0;
    let cashDropsPaise = 0;
    let adjustmentsPaise = 0;

    for (const m of shift.drawerMovements || []) {
      const p = toPaise(m.amount || 0);
      switch (m.movementType) {
        case 'OPENING_FLOAT':
          openingFloatPaise += p;
          break;
        case 'CASH_SALE':
          cashSalesPaise += p;
          break;
        case 'CASH_CHANGE':
          cashChangePaise += p;
          break;
        case 'CASH_REFUND':
          cashRefundsPaise += p;
          break;
        case 'CASH_DROP':
          cashDropsPaise += p;
          break;
        case 'ADJUSTMENT':
          adjustmentsPaise += p;
          break;
      }
    }

    const expectedClosingPaise =
      openingFloatPaise + cashSalesPaise - cashChangePaise - cashRefundsPaise - cashDropsPaise + adjustmentsPaise;

    let upiTotalPaise = 0;
    let cardTotalPaise = 0;
    for (const s of shift.sales || []) {
      if (s.status === 'VOIDED') continue;
      for (const t of s.tenders || []) {
        if (t.paymentMethod === 'UPI' && t.status === 'VERIFIED') upiTotalPaise += toPaise(t.amount);
        if (t.paymentMethod === 'CARD' && ['VERIFIED', 'EXTERNALLY_CONFIRMED'].includes(t.status)) {
          cardTotalPaise += toPaise(t.amount);
        }
      }
    }

    return {
      shift,
      reconciliation: {
        openingFloat: formatPaise(openingFloatPaise),
        cashReceived: formatPaise(cashSalesPaise),
        cashChangeGiven: formatPaise(cashChangePaise),
        cashRefunds: formatPaise(cashRefundsPaise),
        cashDrops: formatPaise(cashDropsPaise),
        authorizedCashAdjustments: formatPaise(adjustmentsPaise),
        expectedClosingCash: formatPaise(expectedClosingPaise),
        upiTotal: formatPaise(upiTotalPaise),
        cardTotal: formatPaise(cardTotalPaise),
      },
    };
  }

  async closeShift({ vendorId, branchId, shiftId, actualCountedCash, actorUserId, actorRole, approvalNotes = null }) {
    const summary = await this.getShiftSummary(shiftId, vendorId);
    const shift = summary.shift;
    if (shift.branchId !== branchId) {
      throw new AppError('Shift belongs to another branch', 403, ErrorCodes.FORBIDDEN);
    }
    if (shift.status === 'CLOSED') {
      throw new AppError('Shift is already CLOSED', 409, ErrorCodes.CONFLICT);
    }

    const expectedPaise = toPaise(summary.reconciliation.expectedClosingCash);
    const actualPaise = toPaise(actualCountedCash);
    const variancePaise = actualPaise - expectedPaise;

    // Non-supervisors cannot finalize a shift with cash variance without supervisor review
    const isSupervisor = isSupervisorRole(actorRole);
    if (shift.cashierUserId !== actorUserId && !isSupervisor) {
      throw new AppError('Only the shift cashier or a supervisor can close this shift', 403, ErrorCodes.FORBIDDEN);
    }

    const nextStatus = variancePaise !== 0 && !isSupervisor ? 'VARIANCE_REVIEW' : 'CLOSED';

    const updated = await this.prisma.posShift.update({
      where: { id: shiftId },
      data: {
        status: nextStatus,
        expectedClosingCash: new Prisma.Decimal(formatPaise(expectedPaise)),
        actualCountedCash: new Prisma.Decimal(formatPaise(actualPaise)),
        cashVariance: new Prisma.Decimal(formatPaise(variancePaise)),
        approvedByUserId: isSupervisor ? actorUserId : null,
        approvalNotes,
        closedAt: nextStatus === 'CLOSED' ? new Date() : null,
      },
    });

    return { shift: updated, reconciliation: summary.reconciliation };
  }

  // =========================================================================
  // 3. POS SALE, SPLIT TENDER, ATOMIC INVENTORY & GST INVOICE
  // =========================================================================

  async createSale(payload, { vendorId, userId, role }) {
    const existing = await this.prisma.posSale.findUnique({
      where: { idempotencyKey: payload.idempotencyKey },
      include: { items: true, tenders: true, invoice: true },
    });
    if (existing) {
      return { isDuplicate: true, sale: existing };
    }

    const shift = await this.prisma.posShift.findUnique({ where: { id: payload.shiftId } });
    if (!shift || shift.vendorId !== vendorId || shift.branchId !== payload.branchId || shift.registerId !== payload.registerId) {
      throw new AppError('Shift or register does not match authorized vendor branch', 403, ErrorCodes.FORBIDDEN);
    }
    if (shift.status !== 'OPEN') {
      throw new AppError('Cannot create POS sale on a non-OPEN shift', 422, ErrorCodes.VALIDATION_ERROR);
    }

    const variantIds = payload.items.map((i) => i.listingVariantId);
    const variants = await this.prisma.listingVariant.findMany({
      where: {
        id: { in: variantIds },
        isActive: true,
        listing: { vendorId },
      },
      include: {
        listing: {
          select: {
            id: true,
            title: true,
            vendorId: true,
            catalogProduct: { select: { hsnCode: true, taxRate: true } },
          },
        },
      },
    });
    const variantById = new Map(variants.map((v) => [v.id, v]));

    let subtotalPaise = 0;
    const computedLines = [];
    for (const line of payload.items) {
      const variant = variantById.get(line.listingVariantId);
      if (!variant) {
        throw new AppError(`Listing variant ${line.listingVariantId} not found for this vendor`, 404, ErrorCodes.NOT_FOUND);
      }
      const qty = Number(line.quantity);
      const unitPaise = toPaise(variant.sellingPrice);
      const lineSubPaise = Math.round(unitPaise * qty);
      const taxRate = Number(variant.attributesJson?.taxRate ?? variant.listing?.catalogProduct?.taxRate ?? 0);
      subtotalPaise += lineSubPaise;
      computedLines.push({
        variant,
        qty,
        unitPaise,
        lineSubPaise,
        taxRate,
      });
    }

    // Server-side discount validation
    let discountPaise = 0;
    let discountReason = null;
    if (payload.discount && Number(payload.discount.value) > 0) {
      if (payload.discount.type === 'FIXED_AMOUNT') {
        discountPaise = toPaise(payload.discount.value);
      } else {
        discountPaise = Math.round((subtotalPaise * Number(payload.discount.value)) / 100);
      }
      if (discountPaise > subtotalPaise) {
        throw new AppError('Discount cannot exceed subtotal', 422, ErrorCodes.VALIDATION_ERROR);
      }
      if (discountPaise > Math.round(subtotalPaise * 0.1) && !isSupervisorRole(role)) {
        throw new AppError('Discounts above 10% require Supervisor/Manager authorization', 403, ErrorCodes.FORBIDDEN);
      }
      discountReason = payload.discount.reason;
    }

    // Allocate discount & compute authoritative tax from configured product/variant tax rates
    let taxPaise = 0;
    const saleItemsData = computedLines.map((l, idx) => {
      const share = subtotalPaise > 0 ? l.lineSubPaise / subtotalPaise : 0;
      const lineDiscountPaise = idx === computedLines.length - 1
        ? discountPaise - computedLines.slice(0, idx).reduce((acc, x) => acc + Math.round(discountPaise * (subtotalPaise > 0 ? x.lineSubPaise / subtotalPaise : 0)), 0)
        : Math.round(discountPaise * share);
      const taxablePaise = Math.max(0, l.lineSubPaise - lineDiscountPaise);
      const lineTaxPaise = Math.round(taxablePaise * l.taxRate);
      taxPaise += lineTaxPaise;
      return {
        listingVariantId: l.variant.id,
        itemTitleSnapshot: l.variant.listing?.title || l.variant.variantTitle,
        skuSnapshot: l.variant.vendorSku,
        hsnCodeSnapshot: l.variant.attributesJson?.hsnCode || l.variant.listing?.catalogProduct?.hsnCode || null,
        quantity: new Prisma.Decimal(l.qty),
        unitPrice: new Prisma.Decimal(formatPaise(l.unitPaise)),
        discountAmount: new Prisma.Decimal(formatPaise(lineDiscountPaise)),
        taxRate: new Prisma.Decimal(l.taxRate.toFixed(4)),
        taxAmount: new Prisma.Decimal(formatPaise(lineTaxPaise)),
        totalAmount: new Prisma.Decimal(formatPaise(taxablePaise + lineTaxPaise)),
      };
    });

    const totalPaise = Math.max(0, subtotalPaise - discountPaise + taxPaise);

    // Exact split-tender reconciliation
    const tenderSumPaise = payload.tenders.reduce((sum, t) => sum + toPaise(t.amount), 0);
    if (tenderSumPaise !== totalPaise) {
      throw new AppError(
        `Tender sum (${formatPaise(tenderSumPaise)}) must equal exact sale total (${formatPaise(totalPaise)})`,
        422,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    let hasPendingUpi = false;
    const tendersData = payload.tenders.map((t, idx) => {
      const amtPaise = toPaise(t.amount);
      if (t.paymentMethod === 'CASH') {
        const receivedPaise = t.cashReceived != null ? toPaise(t.cashReceived) : amtPaise;
        if (receivedPaise < amtPaise) {
          throw new AppError('Cash received cannot be less than cash tender amount', 422, ErrorCodes.VALIDATION_ERROR);
        }
        return {
          paymentMethod: 'CASH',
          amount: new Prisma.Decimal(formatPaise(amtPaise)),
          cashReceived: new Prisma.Decimal(formatPaise(receivedPaise)),
          cashChangeGiven: new Prisma.Decimal(formatPaise(receivedPaise - amtPaise)),
          status: 'VERIFIED',
          recordedByUserId: userId,
          verifiedAt: new Date(),
        };
      }
      if (t.paymentMethod === 'CARD') {
        if (!t.externalTerminalRef || !t.externalTerminalRef.trim()) {
          throw new AppError('External terminal reference is required for physical CARD tender', 422, ErrorCodes.VALIDATION_ERROR);
        }
        return {
          paymentMethod: 'CARD',
          amount: new Prisma.Decimal(formatPaise(amtPaise)),
          status: 'EXTERNALLY_CONFIRMED',
          externalTerminalRef: t.externalTerminalRef.trim(),
          recordedByUserId: userId,
          verifiedAt: new Date(),
        };
      }
      // UPI: remains PENDING until verified Cashfree webhook / server status
      hasPendingUpi = true;
      const gatewayOrderId = `POS_UPI_${Date.now()}_${idx}`;
      return {
        paymentMethod: 'UPI',
        amount: new Prisma.Decimal(formatPaise(amtPaise)),
        status: 'PENDING',
        gatewayProvider: 'CASHFREE',
        gatewayOrderId,
        qrPayload: `upi://pay?pa=wynkie.pos@icici&pn=WYNKIE+POS&am=${formatPaise(amtPaise)}&cu=INR&tr=${gatewayOrderId}`,
        recordedByUserId: userId,
      };
    });

    const saleNumber = `POS-${Date.now()}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;

    const result = await this.prisma.$transaction(async (tx) => {
      const sale = await tx.posSale.create({
        data: {
          saleNumber,
          vendorId,
          branchId: payload.branchId,
          registerId: payload.registerId,
          shiftId: payload.shiftId,
          cashierUserId: userId,
          customerId: payload.customerId || null,
          walkInCustomerName: payload.walkInCustomerName || 'Walk-in Customer',
          walkInCustomerPhone: payload.walkInCustomerPhone || null,
          customerGstin: payload.customerGstin || null,
          status: hasPendingUpi ? 'PENDING_PAYMENT' : 'COMPLETED',
          subtotalAmount: new Prisma.Decimal(formatPaise(subtotalPaise)),
          discountAmount: new Prisma.Decimal(formatPaise(discountPaise)),
          taxAmount: new Prisma.Decimal(formatPaise(taxPaise)),
          totalAmount: new Prisma.Decimal(formatPaise(totalPaise)),
          discountReason,
          discountApprovedByUserId: discountPaise > 0 && isSupervisorRole(role) ? userId : null,
          exchangeFromSaleId: payload.exchangeFromSaleId || null,
          idempotencyKey: payload.idempotencyKey,
          completedAt: hasPendingUpi ? null : new Date(),
          items: { create: saleItemsData },
          tenders: { create: tendersData },
        },
        include: { items: true, tenders: true },
      });

      if (!hasPendingUpi) {
        await this._finalizeSaleStockDrawerAndInvoice(sale, tx);
      }

      return tx.posSale.findUnique({
        where: { id: sale.id },
        include: { items: true, tenders: true, invoice: true },
      });
    });

    return { isDuplicate: false, sale: result };
  }

  async _finalizeSaleStockDrawerAndInvoice(sale, tx) {
    // 1. Atomic stock deduction + immutable InventoryMovement
    for (const item of sale.items) {
      const bal = await tx.inventoryBalance.findUnique({
        where: {
          branchId_listingVariantId: {
            branchId: sale.branchId,
            listingVariantId: item.listingVariantId,
          },
        },
      });
      const sellable = bal
        ? Number(bal.onHandQty || 0) - Number(bal.reservedQty || 0) - Number(bal.transferReservedQty || 0) - Number(bal.damagedQty || 0)
        : 0;
      const qty = Number(item.quantity);
      if (sellable < qty) {
        throw new AppError(
          `Insufficient sellable stock for ${item.itemTitleSnapshot} (available: ${sellable}, requested: ${qty})`,
          422,
          ErrorCodes.VALIDATION_ERROR
        );
      }

      if (typeof tx.inventoryBalance.updateMany === 'function') {
        const updated = await tx.inventoryBalance.updateMany({
          where: {
            branchId: sale.branchId,
            listingVariantId: item.listingVariantId,
            onHandQty: bal.onHandQty,
          },
          data: {
            onHandQty: new Prisma.Decimal(bal.onHandQty).sub(new Prisma.Decimal(qty)),
          },
        });
        if (updated && updated.count === 0) {
          throw new AppError('Concurrent stock modification detected; please retry POS sale', 409, ErrorCodes.CONFLICT);
        }
      }

      await tx.inventoryMovement.create({
        data: {
          branchId: sale.branchId,
          listingVariantId: item.listingVariantId,
          movementType: 'POS_SALE',
          quantityDelta: new Prisma.Decimal(-qty),
          balanceBefore: bal.onHandQty,
          balanceAfter: new Prisma.Decimal(bal.onHandQty).sub(new Prisma.Decimal(qty)),
          referenceDocumentType: 'POS_SALE',
          referenceDocumentId: sale.id,
          performedByUserId: sale.cashierUserId,
          reason: `POS Sale ${sale.saleNumber}`,
          idempotencyKey: `pos_sale_${sale.id}_${item.id}`,
        },
      });
    }

    // 2. Cash drawer movements
    for (const tender of sale.tenders) {
      if (tender.paymentMethod === 'CASH') {
        const received = tender.cashReceived || tender.amount;
        await tx.posDrawerMovement.create({
          data: {
            shiftId: sale.shiftId,
            vendorId: sale.vendorId,
            branchId: sale.branchId,
            movementType: 'CASH_SALE',
            amount: received,
            reason: `Cash received for ${sale.saleNumber}`,
            performedByUserId: sale.cashierUserId,
            posSaleId: sale.id,
            idempotencyKey: `pos_cash_in_${tender.id}`,
          },
        });
        if (Number(tender.cashChangeGiven || 0) > 0) {
          await tx.posDrawerMovement.create({
            data: {
              shiftId: sale.shiftId,
              vendorId: sale.vendorId,
              branchId: sale.branchId,
              movementType: 'CASH_CHANGE',
              amount: tender.cashChangeGiven,
              reason: `Change returned for ${sale.saleNumber}`,
              performedByUserId: sale.cashierUserId,
              posSaleId: sale.id,
              idempotencyKey: `pos_cash_chg_${tender.id}`,
            },
          });
        }
      }
    }

    // 3. Sequential GST Invoice via InvoiceService advisory-locked generator
    const vendor = await tx.vendor.findUnique({
      where: { id: sale.vendorId },
      select: { gstin: true },
    });
    const invoiceNumber = await this.invoiceService._generateNextInvoiceNumber(sale.vendorId, 'POS', undefined, tx);
    await tx.invoice.create({
      data: {
        invoiceNumber,
        documentType: vendor?.gstin ? 'TAX_INVOICE' : 'BILL_OF_SUPPLY',
        isStatutoryEligible: Boolean(vendor?.gstin),
        posSaleId: sale.id,
        vendorId: sale.vendorId,
        customerNameSnapshot: sale.walkInCustomerName || 'Walk-in Customer',
        vendorGstinSnapshot: vendor?.gstin || null,
        subtotalAmount: sale.subtotalAmount,
        taxAmount: sale.taxAmount,
        totalAmount: sale.totalAmount,
        currency: 'INR',
      },
    });
  }

  /**
   * Verified Cashfree webhook / provider confirmation for a POS UPI tender.
   */
  async verifyPosUpiWebhook({ gatewayOrderId, gatewayPaymentId, rawBody, signature, timestamp, headers = {}, status = 'SUCCESS' }) {
    const isValid = this.corePaymentService.verifyWebhookSignature({
      gatewayProvider: 'CASHFREE',
      rawBody,
      signature,
      timestamp,
      headers,
    });
    if (!isValid) {
      throw new AppError('Invalid Cashfree webhook signature', 401, ErrorCodes.UNAUTHORIZED);
    }

    return this.prisma.$transaction(async (tx) => {
      const tender = await tx.posTender.findFirst({
        where: { gatewayOrderId, paymentMethod: 'UPI' },
        include: { sale: { include: { items: true, tenders: true } } },
      });
      if (!tender) {
        throw new AppError(`POS UPI tender not found for ${gatewayOrderId}`, 404, ErrorCodes.NOT_FOUND);
      }
      if (tender.status === 'VERIFIED' || tender.sale?.status === 'COMPLETED') {
        return { isDuplicate: true, saleId: tender.posSaleId, status: tender.sale?.status };
      }

      if (status !== 'SUCCESS') {
        await tx.posTender.update({
          where: { id: tender.id },
          data: { status: status === 'EXPIRED' ? 'EXPIRED' : 'FAILED' },
        });
        return { isDuplicate: false, saleId: tender.posSaleId, status: 'FAILED' };
      }

      await tx.posTender.update({
        where: { id: tender.id },
        data: { status: 'VERIFIED', gatewayPaymentId, verifiedAt: new Date() },
      });

      const updatedSale = await tx.posSale.update({
        where: { id: tender.posSaleId },
        data: { status: 'COMPLETED', completedAt: new Date() },
        include: { items: true, tenders: true },
      });

      await this._finalizeSaleStockDrawerAndInvoice(updatedSale, tx);
      return { isDuplicate: false, saleId: updatedSale.id, status: 'COMPLETED' };
    });
  }

  // =========================================================================
  // 4. RETURNS, EXCHANGES & INVENTORY DISPOSITION
  // =========================================================================

  async processPosReturn(payload, { vendorId, branchId, userId, role }) {
    const existing = await this.prisma.posReturn.findUnique({
      where: { idempotencyKey: payload.idempotencyKey },
      include: { items: true, creditNote: true },
    });
    if (existing) {
      return { isDuplicate: true, posReturn: existing };
    }

    const sale = await this.prisma.posSale.findUnique({
      where: { id: payload.posSaleId },
      include: { items: true, tenders: true, invoice: true },
    });
    if (!sale || sale.vendorId !== vendorId || sale.branchId !== branchId) {
      throw new AppError('POS sale not found in authorized vendor branch', 403, ErrorCodes.FORBIDDEN);
    }
    if (!['COMPLETED', 'PARTIALLY_RETURNED'].includes(sale.status)) {
      throw new AppError(`Cannot return POS sale in status ${sale.status}`, 422, ErrorCodes.VALIDATION_ERROR);
    }

    const saleItemById = new Map(sale.items.map((i) => [i.id, i]));
    let refundSubPaise = 0;
    let refundTaxPaise = 0;
    const returnItemsData = [];

    for (const reqItem of payload.items) {
      const si = saleItemById.get(reqItem.posSaleItemId);
      if (!si) {
        throw new AppError(`Sale item ${reqItem.posSaleItemId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      const remainingQty = Number(si.quantity) - Number(si.returnedQuantity || 0);
      const reqQty = Number(reqItem.quantity);
      if (reqQty > remainingQty) {
        throw new AppError(
          `Return quantity (${reqQty}) exceeds remaining returnable quantity (${remainingQty})`,
          422,
          ErrorCodes.VALIDATION_ERROR
        );
      }
      const ratio = Number(si.quantity) > 0 ? reqQty / Number(si.quantity) : 0;
      const lineTotalPaise = Math.round(toPaise(si.totalAmount) * ratio);
      const lineTaxPaise = Math.round(toPaise(si.taxAmount) * ratio);
      refundTaxPaise += lineTaxPaise;
      refundSubPaise += lineTotalPaise - lineTaxPaise;

      returnItemsData.push({
        posSaleItemId: si.id,
        listingVariantId: si.listingVariantId,
        quantity: new Prisma.Decimal(reqQty),
        refundAmount: new Prisma.Decimal(formatPaise(lineTotalPaise)),
        disposition: reqItem.disposition,
      });
    }

    const totalRefundPaise = refundSubPaise + refundTaxPaise;
    if (totalRefundPaise > 500000 && !isSupervisorRole(role)) {
      throw new AppError('High-value POS returns (> ₹5000) require Supervisor/Manager approval', 403, ErrorCodes.FORBIDDEN);
    }

    const returnNumber = `POSRET-${Date.now()}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;

    const created = await this.prisma.$transaction(async (tx) => {
      const posReturn = await tx.posReturn.create({
        data: {
          returnNumber,
          posSaleId: sale.id,
          vendorId,
          branchId,
          shiftId: payload.shiftId || sale.shiftId,
          refundMethod: payload.refundMethod,
          subtotalAmount: new Prisma.Decimal(formatPaise(refundSubPaise)),
          taxAmount: new Prisma.Decimal(formatPaise(refundTaxPaise)),
          totalAmount: new Prisma.Decimal(formatPaise(totalRefundPaise)),
          reason: payload.reason,
          status: 'COMPLETED',
          approvedByUserId: isSupervisorRole(role) ? userId : null,
          processedByUserId: userId,
          idempotencyKey: payload.idempotencyKey,
          items: { create: returnItemsData },
        },
        include: { items: true },
      });

      // Update returnedQuantity & inspection-aware inventory restoration
      for (const ri of posReturn.items) {
        await tx.posSaleItem.update({
          where: { id: ri.posSaleItemId },
          data: { returnedQuantity: { increment: ri.quantity } },
        });

        const bal = await tx.inventoryBalance.findUnique({
          where: {
            branchId_listingVariantId: { branchId, listingVariantId: ri.listingVariantId },
          },
        });
        if (bal) {
          const qty = Number(ri.quantity);
          if (ri.disposition === 'RESTOCKABLE') {
            await tx.inventoryBalance.update({
              where: { branchId_listingVariantId: { branchId, listingVariantId: ri.listingVariantId } },
              data: { onHandQty: new Prisma.Decimal(bal.onHandQty).add(new Prisma.Decimal(qty)) },
            });
            await tx.inventoryMovement.create({
              data: {
                branchId,
                listingVariantId: ri.listingVariantId,
                movementType: 'POS_RETURN_RESTOCK',
                quantityDelta: new Prisma.Decimal(qty),
                balanceBefore: bal.onHandQty,
                balanceAfter: new Prisma.Decimal(bal.onHandQty).add(new Prisma.Decimal(qty)),
                referenceDocumentType: 'POS_RETURN',
                referenceDocumentId: posReturn.id,
                performedByUserId: userId,
                reason: `Restockable return ${returnNumber}`,
                idempotencyKey: `pos_ret_stock_${posReturn.id}_${ri.id}`,
              },
            });
          } else {
            // DAMAGED or QUARANTINED: NEVER restore sellable stock!
            await tx.inventoryBalance.update({
              where: { branchId_listingVariantId: { branchId, listingVariantId: ri.listingVariantId } },
              data: { damagedQty: new Prisma.Decimal(bal.damagedQty || 0).add(new Prisma.Decimal(qty)) },
            });
            await tx.inventoryMovement.create({
              data: {
                branchId,
                listingVariantId: ri.listingVariantId,
                movementType: ri.disposition === 'DAMAGED' ? 'DAMAGE_WRITE_OFF' : 'DAMAGED_QUARANTINE',
                quantityDelta: new Prisma.Decimal(0),
                balanceBefore: bal.onHandQty,
                balanceAfter: bal.onHandQty,
                referenceDocumentType: 'POS_RETURN',
                referenceDocumentId: posReturn.id,
                performedByUserId: userId,
                reason: `${ri.disposition} return ${returnNumber}`,
                idempotencyKey: `pos_ret_dmg_${posReturn.id}_${ri.id}`,
              },
            });
          }
        }
      }

      if (payload.refundMethod === 'CASH' && (payload.shiftId || sale.shiftId)) {
        await tx.posDrawerMovement.create({
          data: {
            shiftId: payload.shiftId || sale.shiftId,
            vendorId,
            branchId,
            movementType: 'CASH_REFUND',
            amount: new Prisma.Decimal(formatPaise(totalRefundPaise)),
            reason: `Cash refund for ${returnNumber}`,
            performedByUserId: userId,
            posReturnId: posReturn.id,
            idempotencyKey: `pos_ret_cash_${posReturn.id}`,
          },
        });
      }

      const creditNoteNumber = `POSCN-${Date.now()}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;
      await tx.creditNote.create({
        data: {
          creditNoteNumber,
          posReturnId: posReturn.id,
          invoiceId: sale.invoice?.id || null,
          vendorId,
          customerNameSnapshot: sale.walkInCustomerName || 'Walk-in Customer',
          vendorGstinSnapshot: sale.invoice?.vendorGstinSnapshot || null,
          subtotalAmount: posReturn.subtotalAmount,
          taxAmount: posReturn.taxAmount,
          totalAmount: posReturn.totalAmount,
          reason: payload.reason,
        },
      });

      return tx.posReturn.findUnique({
        where: { id: posReturn.id },
        include: { items: true, creditNote: true },
      });
    });

    return { isDuplicate: false, posReturn: created };
  }

  async processPosExchange({ returnData, replacementSale }, actorContext) {
    const returnRes = await this.processPosReturn(returnData, actorContext);
    const saleRes = await this.createSale(
      { ...replacementSale, exchangeFromSaleId: returnData.posSaleId },
      actorContext
    );
    const differencePaise =
      toPaise(saleRes.sale.totalAmount) - toPaise(returnRes.posReturn.totalAmount);
    return {
      posReturn: returnRes.posReturn,
      replacementSale: saleRes.sale,
      netDifference: formatPaise(differencePaise),
    };
  }

  // =========================================================================
  // 5. OPERATIONAL REPORTS (SERVER-SIDE AGGREGATION)
  // =========================================================================

  async getOperationalReports({ vendorId, branchId = null }) {
    const where = { vendorId, status: { in: ['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED'] } };
    if (branchId) where.branchId = branchId;

    const [sales, returns, shifts, lowStock] = await Promise.all([
      this.prisma.posSale.findMany({
        where,
        include: { tenders: true, items: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.posReturn.findMany({
        where: { vendorId, ...(branchId ? { branchId } : {}) },
      }),
      this.prisma.posShift.findMany({
        where: { vendorId, ...(branchId ? { branchId } : {}) },
        orderBy: { openedAt: 'desc' },
        take: 100,
      }),
      this.prisma.inventoryBalance.findMany({
        where: {
          ...(branchId ? { branchId } : {}),
          listingVariant: { listing: { vendorId } },
          onHandQty: { lte: 5 },
        },
        take: 25,
        include: { listingVariant: { select: { variantTitle: true, vendorSku: true } } },
      }),
    ]);

    let totalSalesPaise = 0;
    let totalTaxPaise = 0;
    let totalDiscountsPaise = 0;
    const byPaymentMethod = { CASH: 0, UPI: 0, CARD: 0 };
    const productSales = new Map();

    for (const s of sales) {
      totalSalesPaise += toPaise(s.totalAmount);
      totalTaxPaise += toPaise(s.taxAmount);
      totalDiscountsPaise += toPaise(s.discountAmount);
      for (const t of s.tenders || []) {
        if (byPaymentMethod[t.paymentMethod] != null) {
          byPaymentMethod[t.paymentMethod] += toPaise(t.amount);
        }
      }
      for (const it of s.items || []) {
        const prev = productSales.get(it.listingVariantId) || { sku: it.skuSnapshot, title: it.itemTitleSnapshot, qty: 0, revenuePaise: 0 };
        prev.qty += Number(it.quantity);
        prev.revenuePaise += toPaise(it.totalAmount);
        productSales.set(it.listingVariantId, prev);
      }
    }

    const totalReturnsPaise = returns.reduce((sum, r) => sum + toPaise(r.totalAmount), 0);

    return {
      totals: {
        salesCount: sales.length,
        grossSales: formatPaise(totalSalesPaise),
        taxCollected: formatPaise(totalTaxPaise),
        discountsGiven: formatPaise(totalDiscountsPaise),
        refundsIssued: formatPaise(totalReturnsPaise),
      },
      byPaymentMethod: {
        CASH: formatPaise(byPaymentMethod.CASH),
        UPI: formatPaise(byPaymentMethod.UPI),
        CARD: formatPaise(byPaymentMethod.CARD),
      },
      shifts: shifts.map((sh) => ({
        id: sh.id,
        status: sh.status,
        openingFloat: sh.openingFloat?.toString(),
        expectedClosingCash: sh.expectedClosingCash?.toString(),
        actualCountedCash: sh.actualCountedCash?.toString(),
        cashVariance: sh.cashVariance?.toString(),
      })),
      bestSellingProducts: Array.from(productSales.values())
        .sort((a, b) => b.revenuePaise - a.revenuePaise)
        .slice(0, 10)
        .map((p) => ({ ...p, revenue: formatPaise(p.revenuePaise) })),
      lowStockAlerts: lowStock.map((b) => ({
        branchId: b.branchId,
        listingVariantId: b.listingVariantId,
        sku: b.listingVariant?.vendorSku,
        title: b.listingVariant?.variantTitle,
        onHandQty: b.onHandQty?.toString(),
      })),
    };
  }
}

module.exports = PosService;

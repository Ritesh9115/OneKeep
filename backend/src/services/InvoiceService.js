// =========================================================================
// WYNKIE — Tax Invoicing & Statutory Credit Notes Service (MOD-07)
// Sequential gapless numbering, line-item tax snapshotting, supplier eligibility gating,
// bill of supply handling, and statutory credit notes
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');
const { prisma: defaultPrisma } = require('../infrastructure/prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/**
 * Validates Indian GSTIN format (15 characters)
 * @param {string} taxId
 * @returns {boolean}
 */
function isValidGstin(taxId) {
  if (!taxId || typeof taxId !== 'string') return false;
  const clean = taxId.trim().toUpperCase();
  if (clean === 'UNREGISTERED' || clean.length !== 15) return false;
  return GSTIN_REGEX.test(clean) || /^[0-9]{2}[A-Z0-9]{13}$/.test(clean);
}

/**
 * Derives Indian Financial Year string (e.g. "2026-27" for Nov 2026)
 * @param {Date} [date=new Date()]
 * @returns {string}
 */
function getFinancialYear(date = new Date()) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = d.getMonth() + 1; // 1-12
  return month >= 4 ? `${year}-${String(year + 1).slice(-2)}` : `${year - 1}-${String(year).slice(-2)}`;
}

class InvoiceService {
  /**
   * @param {Object} [params]
   * @param {import('@prisma/client').PrismaClient} [params.prisma]
   */
  constructor({ prisma = null } = {}) {
    this.prisma = prisma || defaultPrisma;
  }

  /**
   * Format sequential invoice number: PREFIX-FY-XXXXX
   * Protected with PostgreSQL transactional advisory lock to prevent concurrency collisions.
   * Note: Uniqueness is guaranteed under concurrent transactions; strict gaplessness is not
   * guaranteed if a caller transaction rolls back after sequence generation.
   */
  async _generateNextInvoiceNumber(vendorId, prefix = 'INV', financialYear = getFinancialYear(), tx = null) {
    const client = tx || this.prisma;

    // Acquire advisory lock scoped to financial year and prefix
    const lockKey = `inv_seq_${financialYear}_${prefix}`;
    if (typeof client.$executeRaw === 'function') {
      await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    }

    const prefixStr = `${prefix}-${financialYear}-`;
    let nextSeq = 1;

    if (typeof client.$queryRaw === 'function') {
      const likePattern = `${prefixStr}%`;
      const rows = await client.$queryRaw`
        SELECT invoice_number AS "invoiceNumber"
        FROM invoices
        WHERE invoice_number LIKE ${likePattern}
        ORDER BY LENGTH(invoice_number) DESC, invoice_number DESC
        LIMIT 1
      `;
      const latest = Array.isArray(rows) ? rows[0] : null;
      if (latest?.invoiceNumber) {
        const match = String(latest.invoiceNumber).match(/-(\d+)$/);
        if (match) nextSeq = parseInt(match[1], 10) + 1;
      }
    } else if (typeof client.invoice?.findMany === 'function') {
      const rows = await client.invoice.findMany({
        where: { invoiceNumber: { startsWith: prefixStr } },
        select: { invoiceNumber: true },
      });
      for (const row of rows) {
        const match = String(row.invoiceNumber || '').match(/-(\d+)$/);
        if (match) {
          const parsed = parseInt(match[1], 10);
          if (parsed >= nextSeq) nextSeq = parsed + 1;
        }
      }
    } else if (typeof client.invoice?.findFirst === 'function') {
      const latest = await client.invoice.findFirst({
        where: { invoiceNumber: { startsWith: prefixStr } },
        orderBy: { invoiceNumber: 'desc' },
        select: { invoiceNumber: true },
      });
      if (latest?.invoiceNumber) {
        const match = String(latest.invoiceNumber).match(/-(\d+)$/);
        if (match) nextSeq = parseInt(match[1], 10) + 1;
      }
    }

    const sequence = String(nextSeq).padStart(5, '0');
    return `${prefixStr}${sequence}`;
  }

  /**
   * Format sequential credit note number: PREFIX-FY-XXXXX
   */
  async _generateNextCreditNoteNumber(vendorId, prefix = 'CRN', financialYear = getFinancialYear(), tx = null) {
    const client = tx || this.prisma;

    const lockKey = `crn_seq_${financialYear}_${prefix}`;
    if (typeof client.$executeRaw === 'function') {
      await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    }

    const prefixStr = `${prefix}-${financialYear}-`;
    let nextSeq = 1;

    if (typeof client.$queryRaw === 'function') {
      const likePattern = `${prefixStr}%`;
      const rows = await client.$queryRaw`
        SELECT credit_note_number AS "creditNoteNumber"
        FROM credit_notes
        WHERE credit_note_number LIKE ${likePattern}
        ORDER BY LENGTH(credit_note_number) DESC, credit_note_number DESC
        LIMIT 1
      `;
      const latest = Array.isArray(rows) ? rows[0] : null;
      if (latest?.creditNoteNumber) {
        const match = String(latest.creditNoteNumber).match(/-(\d+)$/);
        if (match) nextSeq = parseInt(match[1], 10) + 1;
      }
    } else if (typeof client.creditNote?.findMany === 'function') {
      const rows = await client.creditNote.findMany({
        where: { creditNoteNumber: { startsWith: prefixStr } },
        select: { creditNoteNumber: true },
      });
      for (const row of rows) {
        const match = String(row.creditNoteNumber || '').match(/-(\d+)$/);
        if (match) {
          const parsed = parseInt(match[1], 10);
          if (parsed >= nextSeq) nextSeq = parsed + 1;
        }
      }
    } else if (typeof client.creditNote?.findFirst === 'function') {
      const latest = await client.creditNote.findFirst({
        where: { creditNoteNumber: { startsWith: prefixStr } },
        orderBy: { creditNoteNumber: 'desc' },
        select: { creditNoteNumber: true },
      });
      if (latest?.creditNoteNumber) {
        const match = String(latest.creditNoteNumber).match(/-(\d+)$/);
        if (match) nextSeq = parseInt(match[1], 10) + 1;
      }
    }

    const sequence = String(nextSeq).padStart(5, '0');
    return `${prefixStr}${sequence}`;
  }

  /**
   * Calculate invoice projection without persisting to database (Operational Preview)
   */
  async getInvoicePreview({ vendorOrderId }) {
    const vendorOrder = await this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      include: {
        vendor: true,
        customerOrder: true,
        items: true,
      },
    });

    if (!vendorOrder) {
      throw new AppError(`Vendor order ${vendorOrderId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const financialYear = getFinancialYear();
    const isRegisteredGst = isValidGstin(vendorOrder.vendor?.taxIdentifier);
    const documentType = isRegisteredGst ? 'TAX_INVOICE' : 'BILL_OF_SUPPLY';
    const prefix = isRegisteredGst ? 'INV' : 'BOS';

    let subtotalAccumulator = new Prisma.Decimal(0);
    let taxAccumulator = new Prisma.Decimal(0);

    const lines = vendorOrder.items.map((item, index) => {
      const lineSubtotal = new Prisma.Decimal(item.unitPrice).mul(new Prisma.Decimal(item.quantity));
      const lineTax = isRegisteredGst ? new Prisma.Decimal(item.taxAmount || 0) : new Prisma.Decimal(0);
      const lineTotal = lineSubtotal.add(lineTax);

      subtotalAccumulator = subtotalAccumulator.add(lineSubtotal);
      taxAccumulator = taxAccumulator.add(lineTax);

      return {
        lineIndex: index + 1,
        itemTitleSnapshot: item.itemTitleSnapshot,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: isRegisteredGst ? item.taxRate : new Prisma.Decimal(0),
        taxAmount: lineTax,
        totalAmount: lineTotal,
      };
    });

    return {
      previewOnly: true,
      documentType,
      financialYear,
      isStatutoryEligible: isRegisteredGst,
      projectedInvoiceNumber: `${prefix}-${financialYear}-PREVIEW`,
      vendorOrderId,
      vendorId: vendorOrder.vendorId,
      subtotalAmount: subtotalAccumulator,
      taxAmount: taxAccumulator,
      totalAmount: subtotalAccumulator.add(taxAccumulator),
      currency: vendorOrder.currency || 'INR',
      lines,
    };
  }

  /**
   * Generate a tax invoice or bill of supply for a vendor order
   */
  async generateInvoiceForVendorOrder({ vendorOrderId, tx = null }) {
    const execute = async (client) => {
      // 1. Idempotency: return existing invoice if already issued
      const existing = await client.invoice.findFirst({
        where: { vendorOrderId },
        include: { lines: true },
      });
      if (existing) {
        return existing;
      }

      // 2. Fetch vendor order details
      const vendorOrder = await client.vendorOrder.findUnique({
        where: { id: vendorOrderId },
        include: {
          vendor: true,
          customerOrder: true,
          items: true,
        },
      });

      if (!vendorOrder) {
        throw new AppError(`Vendor order ${vendorOrderId} not found`, 404, ErrorCodes.NOT_FOUND);
      }

      // 3. Supplier eligibility gating under DEC-01
      const rawGstin = vendorOrder.vendor?.taxIdentifier;
      const isRegisteredGst = isValidGstin(rawGstin);
      const documentType = isRegisteredGst ? 'TAX_INVOICE' : 'BILL_OF_SUPPLY';
      const prefix = isRegisteredGst ? 'INV' : 'BOS';
      const financialYear = getFinancialYear();

      const invoiceNumber = await this._generateNextInvoiceNumber(vendorOrder.vendorId, prefix, financialYear, client);
      const customerNameSnapshot = vendorOrder.customerOrder?.shippingAddressSnapshot?.recipientName || 'Valued Customer';
      const vendorGstinSnapshot = isRegisteredGst ? rawGstin.trim().toUpperCase() : 'UNREGISTERED';

      let subtotalAccumulator = new Prisma.Decimal(0);
      let taxAccumulator = new Prisma.Decimal(0);

      const linesData = vendorOrder.items.map((item, index) => {
        const lineSubtotal = new Prisma.Decimal(item.unitPrice).mul(new Prisma.Decimal(item.quantity));
        // Unregistered / exempt vendors cannot charge GST under Indian law
        const lineTax = isRegisteredGst ? new Prisma.Decimal(item.taxAmount || 0) : new Prisma.Decimal(0);
        const lineTotal = lineSubtotal.add(lineTax);

        subtotalAccumulator = subtotalAccumulator.add(lineSubtotal);
        taxAccumulator = taxAccumulator.add(lineTax);

        return {
          orderItemId: item.id,
          lineIndex: index + 1,
          itemTitleSnapshot: item.itemTitleSnapshot,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          taxRate: isRegisteredGst ? item.taxRate : new Prisma.Decimal(0),
          taxAmount: lineTax,
          totalAmount: lineTotal,
        };
      });

      const totalAmount = subtotalAccumulator.add(taxAccumulator);

      return client.invoice.create({
        data: {
          invoiceNumber,
          documentType,
          financialYear,
          isStatutoryEligible: isRegisteredGst,
          vendorOrderId,
          vendorId: vendorOrder.vendorId,
          customerNameSnapshot,
          vendorGstinSnapshot,
          subtotalAmount: subtotalAccumulator,
          taxAmount: taxAccumulator,
          totalAmount,
          currency: vendorOrder.currency || 'INR',
          lines: {
            create: linesData,
          },
        },
        include: {
          lines: true,
          vendor: {
            select: {
              id: true,
              tradeName: true,
              legalName: true,
              taxIdentifier: true,
            },
          },
        },
      });
    };

    if (tx) return execute(tx);
    return this.prisma.$transaction(execute, { maxWait: 15000, timeout: 30000 });
  }

  /**
   * Generate a statutory Credit Note for returned/refunded items
   */
  async generateCreditNote({
    vendorOrderId,
    refundId = null,
    invoiceId = null,
    reason,
    items = [],
    tx = null,
  }) {
    const execute = async (client) => {
      // 1. Idempotency check if refundId is supplied
      if (refundId) {
        const existingCn = await client.creditNote.findFirst({
          where: { refundId },
          include: { lines: true },
        });
        if (existingCn) {
          return existingCn;
        }
      }

      // 2. Fetch vendor order
      const vendorOrder = await client.vendorOrder.findUnique({
        where: { id: vendorOrderId },
        include: {
          vendor: true,
          customerOrder: true,
          items: true,
          invoices: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      });

      if (!vendorOrder) {
        throw new AppError(`Vendor order ${vendorOrderId} not found`, 404, ErrorCodes.NOT_FOUND);
      }

      const effectiveInvoiceId = invoiceId || vendorOrder.invoices[0]?.id || null;
      const rawGstin = vendorOrder.vendor?.taxIdentifier;
      const isRegisteredGst = isValidGstin(rawGstin);
      const documentType = isRegisteredGst ? 'TAX_CREDIT_NOTE' : 'COMMERCIAL_CREDIT_NOTE';
      const prefix = isRegisteredGst ? 'CRN' : 'CCN';
      const financialYear = getFinancialYear();

      const creditNoteNumber = await this._generateNextCreditNoteNumber(vendorOrder.vendorId, prefix, financialYear, client);
      const customerNameSnapshot = vendorOrder.customerOrder?.shippingAddressSnapshot?.recipientName || 'Valued Customer';
      const vendorGstinSnapshot = isRegisteredGst ? rawGstin.trim().toUpperCase() : 'UNREGISTERED';

      let subtotalAccumulator = new Prisma.Decimal(0);
      let taxAccumulator = new Prisma.Decimal(0);

      const linesData = [];
      if (items && items.length > 0) {
        items.forEach((item, index) => {
          const matchingOrderItem = vendorOrder.items.find((oi) => oi.id === item.orderItemId);
          const unitPrice = matchingOrderItem ? matchingOrderItem.unitPrice : new Prisma.Decimal(item.unitPrice || 0);
          const taxRate = isRegisteredGst && matchingOrderItem ? matchingOrderItem.taxRate : new Prisma.Decimal(0);
          const qty = new Prisma.Decimal(item.quantity);
          const lineSubtotal = unitPrice.mul(qty);
          const lineTax = isRegisteredGst ? lineSubtotal.mul(taxRate) : new Prisma.Decimal(0);
          const lineTotal = item.refundAmount ? new Prisma.Decimal(item.refundAmount) : lineSubtotal.add(lineTax);

          subtotalAccumulator = subtotalAccumulator.add(lineSubtotal);
          taxAccumulator = taxAccumulator.add(lineTax);

          linesData.push({
            orderItemId: item.orderItemId || null,
            lineIndex: index + 1,
            itemTitleSnapshot: matchingOrderItem ? matchingOrderItem.itemTitleSnapshot : (item.itemTitleSnapshot || 'Returned Item'),
            quantity: qty,
            unitPrice,
            taxRate,
            taxAmount: lineTax,
            totalAmount: lineTotal,
          });
        });
      } else {
        // Full order cancellation credit note
        vendorOrder.items.forEach((item, index) => {
          const lineSubtotal = new Prisma.Decimal(item.unitPrice).mul(new Prisma.Decimal(item.quantity));
          const lineTax = isRegisteredGst ? new Prisma.Decimal(item.taxAmount || 0) : new Prisma.Decimal(0);
          const lineTotal = lineSubtotal.add(lineTax);

          subtotalAccumulator = subtotalAccumulator.add(lineSubtotal);
          taxAccumulator = taxAccumulator.add(lineTax);

          linesData.push({
            orderItemId: item.id,
            lineIndex: index + 1,
            itemTitleSnapshot: item.itemTitleSnapshot,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            taxRate: isRegisteredGst ? item.taxRate : new Prisma.Decimal(0),
            taxAmount: lineTax,
            totalAmount: lineTotal,
          });
        });
      }

      const totalAmount = subtotalAccumulator.add(taxAccumulator);

      return client.creditNote.create({
        data: {
          creditNoteNumber,
          documentType,
          financialYear,
          invoiceId: effectiveInvoiceId,
          vendorOrderId,
          vendorId: vendorOrder.vendorId,
          refundId,
          customerNameSnapshot,
          vendorGstinSnapshot,
          subtotalAmount: subtotalAccumulator,
          taxAmount: taxAccumulator,
          totalAmount,
          currency: vendorOrder.currency || 'INR',
          reason: reason || 'Goods Return / Order Cancellation Adjustment',
          status: 'ISSUED',
          lines: {
            create: linesData,
          },
        },
        include: {
          lines: true,
          vendor: {
            select: {
              id: true,
              tradeName: true,
              legalName: true,
              taxIdentifier: true,
            },
          },
        },
      });
    };

    if (tx) return execute(tx);
    return this.prisma.$transaction(execute, { maxWait: 15000, timeout: 30000 });
  }

  /**
   * Generates a separate B2B Platform Commission Invoice from WYNKIE Marketplace to the Vendor
   * SAC: 998315 (Electronic commerce marketplace facilitation service)
   * Standard 18% GST (9% CGST + 9% SGST or 18% IGST)
   */
  async generateCommissionInvoice({ vendorOrderId, tx = null }) {
    const execute = async (client) => {
      const vendorOrder = await client.vendorOrder.findUnique({
        where: { id: vendorOrderId },
        include: { vendor: true },
      });

      if (!vendorOrder) {
        throw new AppError(`Vendor order ${vendorOrderId} not found`, 404, ErrorCodes.NOT_FOUND);
      }

      const commissionRate = new Prisma.Decimal(vendorOrder.commissionRate || '0.1000');
      const commissionAmount = new Prisma.Decimal(vendorOrder.commissionAmount || '0.00');
      // 18% GST on platform marketplace service commission
      const gstRate = new Prisma.Decimal('0.1800');
      const gstAmount = commissionAmount.mul(gstRate).toDecimalPlaces(2);
      const totalCommissionInvoice = commissionAmount.add(gstAmount);

      const financialYear = getFinancialYear();
      const invoiceNumber = `WYNKIE-COM-${financialYear}-${vendorOrder.vendorOrderNumber}`;

      return {
        invoiceNumber,
        documentType: 'PLATFORM_COMMISSION_INVOICE',
        financialYear,
        platformGstin: process.env.WYNKIE_GSTIN || '27AABCO1234P1Z1',
        sacCode: '998315',
        vendorId: vendorOrder.vendorId,
        vendorLegalName: vendorOrder.vendor.legalName,
        vendorGstin: vendorOrder.vendor.taxIdentifier || 'UNREGISTERED',
        commissionTaxableAmount: commissionAmount,
        cgstAmount: gstAmount.div(2).toDecimalPlaces(2),
        sgstAmount: gstAmount.div(2).toDecimalPlaces(2),
        totalInvoiceAmount: totalCommissionInvoice,
        currency: 'INR',
      };
    };

    if (tx) return execute(tx);
    return this.prisma.$transaction(execute, { maxWait: 15000, timeout: 30000 });
  }

  /**
   * Get invoice for a customer vendor order
   */
  async getInvoiceByVendorOrderId(vendorOrderId, { userId = null, vendorId = null, isCoreAdmin = false } = {}) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { vendorOrderId },
      include: {
        lines: true,
        vendor: {
          select: {
            id: true,
            tradeName: true,
            legalName: true,
            taxIdentifier: true,
          },
        },
        vendorOrder: {
          select: {
            id: true,
            vendorOrderNumber: true,
            totalAmount: true,
            customerOrder: {
              select: {
                id: true,
                userId: true,
                orderNumber: true,
                shippingAddressSnapshot: true,
              },
            },
          },
        },
      },
    });

    if (!invoice) {
      // Auto-generate invoice if order is eligible (after verifying ownership/tenant authorization)
      const order = await this.prisma.vendorOrder.findUnique({
        where: { id: vendorOrderId },
        include: {
          customerOrder: {
            select: { userId: true },
          },
        },
      });
      if (!order) {
        throw new AppError(`Invoice for vendor order ${vendorOrderId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      if (!isCoreAdmin) {
        const isCustomerOwner = Boolean(userId && order.customerOrder?.userId === userId);
        const isVendorOwner = Boolean(vendorId && order.vendorId === vendorId);
        if (!isCustomerOwner && !isVendorOwner) {
          throw new AppError('Unauthorized access to invoice', 403, ErrorCodes.FORBIDDEN);
        }
      }
      if (['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'DELIVERED'].includes(order.fulfillmentStatus)) {
        return this.generateInvoiceForVendorOrder({ vendorOrderId });
      }
      throw new AppError(`Invoice for vendor order ${vendorOrderId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    // Access control verification
    if (!isCoreAdmin) {
      const isCustomerOwner = Boolean(userId && invoice.vendorOrder?.customerOrder?.userId === userId);
      const isVendorOwner = Boolean(vendorId && invoice.vendorId === vendorId);
      if (!isCustomerOwner && !isVendorOwner) {
        throw new AppError('Unauthorized access to invoice', 403, ErrorCodes.FORBIDDEN);
      }
    }

    return invoice;
  }

  /**
   * List invoices for a vendor
   */
  async listVendorInvoices(vendorId, { startDate = null, endDate = null, limit = 20, offset = 0 } = {}) {
    const where = { vendorId };
    if (startDate || endDate) {
      where.invoiceDate = {};
      if (startDate) where.invoiceDate.gte = new Date(startDate);
      if (endDate) where.invoiceDate.lte = new Date(endDate);
    }

    const [items, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { invoiceDate: 'desc' },
        include: {
          lines: true,
          vendorOrder: {
            select: {
              id: true,
              vendorOrderNumber: true,
              fulfillmentStatus: true,
            },
          },
        },
      }),
      this.prisma.invoice.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Get credit note by ID
   */
  async getCreditNoteById(id, { userId = null, vendorId = null, isCoreAdmin = false } = {}) {
    const creditNote = await this.prisma.creditNote.findUnique({
      where: { id },
      include: {
        lines: true,
        vendor: {
          select: {
            id: true,
            tradeName: true,
            legalName: true,
            taxIdentifier: true,
          },
        },
        vendorOrder: {
          select: {
            id: true,
            vendorOrderNumber: true,
            customerOrder: {
              select: {
                id: true,
                userId: true,
              },
            },
          },
        },
      },
    });

    if (!creditNote) {
      throw new AppError(`Credit note ${id} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (!isCoreAdmin) {
      if (userId && creditNote.vendorOrder?.customerOrder?.userId !== userId) {
        throw new AppError('Unauthorized access to credit note', 403, ErrorCodes.FORBIDDEN);
      }
      if (vendorId && creditNote.vendorId !== vendorId) {
        throw new AppError('Unauthorized access to credit note', 403, ErrorCodes.FORBIDDEN);
      }
    }

    return creditNote;
  }
}

InvoiceService.isValidGstin = isValidGstin;
InvoiceService.getFinancialYear = getFinancialYear;

module.exports = InvoiceService;

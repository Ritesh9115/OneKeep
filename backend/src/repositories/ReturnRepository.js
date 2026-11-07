// =========================================================================
// WYNKIE — Return & Exchange Data Access Repository (MOD-07)
// Manages customer return requests, items, and vendor adjudication
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');
const { prisma: defaultPrisma } = require('../infrastructure/prisma/client');

class ReturnRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   */
  constructor(prisma = null) {
    this.prisma = prisma || defaultPrisma;
  }

  /**
   * Create a return request with item lines
   */
  async createReturnRequest({
    vendorOrderId,
    userId,
    requestType = 'RETURN',
    customerReason,
    items,
    tx = null,
  }) {
    const client = tx || this.prisma;
    const returnNumber = `RET-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    return client.returnRequest.create({
      data: {
        returnNumber,
        vendorOrderId,
        userId,
        requestType,
        status: 'REQUESTED',
        customerReason,
        items: {
          create: items.map((i) => ({
            orderItemId: i.orderItemId,
            quantity: new Prisma.Decimal(i.quantity),
            reasonCode: i.reasonCode || 'DAMAGED',
            conditionReport: i.conditionReport || null,
          })),
        },
      },
      include: {
        items: true,
        vendorOrder: {
          include: {
            vendor: true,
            customerOrder: true,
            policySnapshot: true,
          },
        },
      },
    });
  }

  /**
   * Find return request by ID
   */
  async getReturnRequestById(id, tx = null) {
    const client = tx || this.prisma;
    return client.returnRequest.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            orderItem: true,
          },
        },
        vendorOrder: {
          include: {
            vendor: true,
            customerOrder: true,
            policySnapshot: true,
            items: true,
          },
        },
        refund: true,
      },
    });
  }

  /**
   * List return requests for a customer
   */
  async listReturnRequestsForUser(userId, { status = null, limit = 20, offset = 0 } = {}, tx = null) {
    const client = tx || this.prisma;
    const where = { userId };
    if (status) {
      where.status = status;
    }

    const [items, total] = await Promise.all([
      client.returnRequest.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { createdAt: 'desc' },
        include: {
          items: true,
          vendorOrder: {
            select: {
              id: true,
              vendorOrderNumber: true,
              vendorId: true,
              fulfillmentStatus: true,
              vendor: {
                select: {
                  id: true,
                  tradeName: true,
                },
              },
            },
          },
        },
      }),
      client.returnRequest.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * List return requests for a vendor
   */
  async listReturnRequestsForVendor(vendorId, { status = null, limit = 20, offset = 0 } = {}, tx = null) {
    const client = tx || this.prisma;
    const where = {
      vendorOrder: {
        vendorId,
      },
    };
    if (status) {
      where.status = status;
    }

    const [items, total] = await Promise.all([
      client.returnRequest.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { createdAt: 'desc' },
        include: {
          items: {
            include: {
              orderItem: true,
            },
          },
          vendorOrder: {
            select: {
              id: true,
              vendorOrderNumber: true,
              totalAmount: true,
              fulfillmentStatus: true,
            },
          },
          user: {
            select: {
              id: true,
              phoneNumber: true,
            },
          },
        },
      }),
      client.returnRequest.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Update return request status and vendor adjudication response
   */
  async updateReturnRequestStatus({ id, status, vendorResponse = null, refundId = null, tx = null }) {
    const client = tx || this.prisma;
    return client.returnRequest.update({
      where: { id },
      data: {
        status,
        ...(vendorResponse ? { vendorResponse } : {}),
        ...(refundId ? { refundId } : {}),
      },
      include: {
        items: true,
        vendorOrder: true,
        refund: true,
      },
    });
  }
}

module.exports = ReturnRepository;


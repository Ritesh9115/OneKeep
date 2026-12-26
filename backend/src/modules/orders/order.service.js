// =========================================================================
// WYNKIE — Order Domain Service (Part 6 + Phase 6 Stabilization)
// Customer master orders, vendor suborders, independent acceptance/rejection,
// policy-based cancellation eligibility, stock release/restock, and honest
// payment/refund tracking.
// =========================================================================

const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const {
  OrderRepository,
  InventoryRepository,
  PaymentRepository,
  LedgerRepository,
  CouponRepository,
} = require('../../repositories');
const { resolveListingThumbnail, resolveMediaAssetUrl } = require('../../shared/utils/mediaUrl');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_CANCELLATION_REASONS = [
  'Ordered by mistake',
  'Found a better option nearby',
  'Delivery estimate is too long',
  'Need to change delivery address or items',
  'Other',
];

const PRE_ACCEPTANCE_STATUSES = new Set(['PENDING_ACCEPTANCE']);
const ACCEPTED_OR_PACKING_STATUSES = new Set(['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP']);
const DISPATCHED_OR_FINAL_STATUSES = new Set(['IN_TRANSIT', 'DELIVERED']);
const TERMINAL_ORDER_STATUSES = new Set(['CANCELLED', 'REJECTED', 'DELIVERED', 'COMPLETED']);

function formatOrderStatusLabel(status) {
  switch (String(status || '').toUpperCase()) {
    case 'PLACED':
      return 'Order Placed';
    case 'CONFIRMED':
      return 'Payment Confirmed';
    case 'CONFIRMED_PENDING_POD_PAYMENT':
      return 'Confirmed (Pay on Delivery UPI)';
    case 'PROCESSING':
      return 'Preparing Order';
    case 'PENDING_ACCEPTANCE':
      return 'Awaiting Store Acceptance';
    case 'ACCEPTED':
      return 'Store Accepted';
    case 'PREPARING':
      return 'Packing / Preparing';
    case 'READY_FOR_PICKUP':
      return 'Ready for Pickup';
    case 'IN_TRANSIT':
      return 'Out for Delivery';
    case 'DELIVERED':
      return 'Delivered';
    case 'COMPLETED':
      return 'Completed';
    case 'CANCELLED':
      return 'Cancelled';
    case 'REJECTED':
      return 'Declined by Store';
    case 'EXPIRED_RESERVATION_REFUND_PENDING':
      return 'Reservation Expired — Refund Queued';
    default:
      return String(status || 'Pending').replace(/_/g, ' ');
  }
}

function derivePaymentMethodDisplay(order, paymentIntents = []) {
  const latestIntent = Array.isArray(paymentIntents) && paymentIntents.length > 0 ? paymentIntents[0] : null;
  const rawMethod = latestIntent?.paymentMethodType || null;
  const gateway = latestIntent?.gatewayProvider || null;

  if (rawMethod === 'DIGITAL_POD' || gateway === 'INTERNAL_DIGITAL_POD' || order?.orderStatus === 'CONFIRMED_PENDING_POD_PAYMENT') {
    return {
      code: 'DIGITAL_POD',
      label: 'Pay on Delivery — Dynamic UPI QR',
      gatewayProvider: gateway || 'INTERNAL_DIGITAL_POD',
    };
  }

  if (gateway === 'CASHFREE') {
    const subLabel =
      rawMethod && rawMethod !== 'ONLINE'
        ? `Cashfree Online (${String(rawMethod).replace(/_/g, ' ')})`
        : 'Cashfree Online Payment';
    return {
      code: rawMethod || 'CASHFREE',
      label: subLabel,
      gatewayProvider: 'CASHFREE',
    };
  }

  if (rawMethod) {
    return {
      code: rawMethod,
      label: String(rawMethod).replace(/_/g, ' '),
      gatewayProvider: gateway,
    };
  }

  return {
    code: 'PREPAID_PENDING',
    label: order?.paymentStatus === 'COLLECTION_DUE' ? 'Pay on Delivery — Dynamic UPI QR' : 'Online Payment',
    gatewayProvider: gateway,
  };
}

function attachOrderItemThumbnails(order) {
  if (!order || !Array.isArray(order.vendorOrders)) return order;
  order.vendorOrders = order.vendorOrders.map((vo) => {
    const items = Array.isArray(vo.items)
      ? vo.items.map((item) => {
        const listing = item.listingVariant?.listing || null;
        const variantImg = resolveMediaAssetUrl(item.listingVariant?.imageMedia, { preferThumbnail: true });
        const thumbnailUrl = variantImg || resolveListingThumbnail(listing);
        return {
          ...item,
          listingId: listing?.id || null,
          listingSlug: listing?.slug || null,
          listingType: listing?.listingType || listing?.catalogProduct?.verticalType || null,
          variantTitle: item.listingVariant?.variantTitle || null,
          thumbnailUrl,
        };
      })
      : [];
    return {
      ...vo,
      vendor: vo.vendor
        ? {
          ...vo.vendor,
          logoUrl: resolveMediaAssetUrl(vo.vendor.logoMedia, { preferThumbnail: true }),
        }
        : vo.vendor,
      items,
    };
  });
  return order;
}

class OrderService {
  /**
   * @param {Object} [deps]
   * @param {OrderRepository} [deps.orderRepo]
   * @param {InventoryRepository} [deps.inventoryRepo]
   * @param {PaymentRepository} [deps.paymentRepo]
   * @param {LedgerRepository} [deps.ledgerRepo]
   * @param {Object} [deps.cashfreeAdapter]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor(deps = {}) {
    const prisma = deps.prisma || getPrismaClient();
    this.prisma = prisma;
    this.orderRepo = deps.orderRepo || new OrderRepository(prisma);
    this.inventoryRepo = deps.inventoryRepo || new InventoryRepository(prisma);
    this.paymentRepo = deps.paymentRepo || new PaymentRepository(prisma);
    this.ledgerRepo = deps.ledgerRepo || new LedgerRepository(prisma);
    this.couponRepo = deps.couponRepo || new CouponRepository(prisma);
    this.cashfreeAdapter = deps.cashfreeAdapter || null;
  }

  /**
   * Authoritative server-side cancellation eligibility calculator.
   * Preserves WYNKIE policy:
   * - Direct customer cancellation is allowed ONLY before any suborder has been
   *   accepted/packed by the store AND within the snapshotted cancellation window.
   * - Once vendor acceptance/packing (ACCEPTED / PREPARING / READY_FOR_PICKUP) or
   *   dispatch (IN_TRANSIT / DELIVERED) occurs, direct cancellation is disallowed.
   *
   * @param {Object} order
   * @returns {Object}
   */
  computeCancellationEligibility(order) {
    if (!order) {
      return {
        eligible: false,
        policyStage: 'NOT_FOUND',
        reasonRequired: false,
        cutoffReason: 'ORDER_NOT_FOUND',
        message: 'Order details unavailable.',
        allowedReasons: [],
      };
    }

    const orderStatus = String(order.orderStatus || '').toUpperCase();
    const vendorOrders = Array.isArray(order.vendorOrders) ? order.vendorOrders : [];

    if (TERMINAL_ORDER_STATUSES.has(orderStatus)) {
      return {
        eligible: false,
        policyStage: 'TERMINAL',
        reasonRequired: false,
        cutoffReason: `ORDER_${orderStatus}`,
        message:
          orderStatus === 'CANCELLED'
            ? 'This order has already been cancelled.'
            : 'This order has already been delivered or completed and cannot be cancelled.',
        allowedReasons: [],
      };
    }

    const activeSuborders = vendorOrders.filter(
      (vo) => !['CANCELLED', 'REJECTED'].includes(String(vo.fulfillmentStatus || '').toUpperCase())
    );

    if (vendorOrders.length > 0 && activeSuborders.length === 0) {
      return {
        eligible: false,
        policyStage: 'TERMINAL',
        reasonRequired: false,
        cutoffReason: 'ALL_SUBORDERS_TERMINATED',
        message: 'All store suborders for this order are already cancelled or declined.',
        allowedReasons: [],
      };
    }

    const dispatchedSuborder = activeSuborders.find((vo) =>
      DISPATCHED_OR_FINAL_STATUSES.has(String(vo.fulfillmentStatus || '').toUpperCase())
    );
    if (dispatchedSuborder) {
      return {
        eligible: false,
        policyStage: 'DISPATCHED',
        reasonRequired: false,
        cutoffReason: 'ALREADY_DISPATCHED',
        message:
          'Your order is already out for delivery or delivered. Once delivered, eligible items may be returned within the return window.',
        allowedReasons: [],
      };
    }

    const acceptedSuborder = activeSuborders.find((vo) =>
      ACCEPTED_OR_PACKING_STATUSES.has(String(vo.fulfillmentStatus || '').toUpperCase())
    );
    if (acceptedSuborder) {
      return {
        eligible: false,
        policyStage: 'ACCEPTED_OR_PACKING',
        reasonRequired: false,
        cutoffReason: 'VENDOR_ALREADY_ACCEPTED',
        message:
          'The store has already accepted or begun preparing your order, so direct cancellation is disabled under WYNKIE policy. Message the store or contact support if you need help.',
        allowedReasons: [],
      };
    }

    // Check cancellation window minutes from frozen order policy snapshot
    const snapshotMinutes = activeSuborders
      .map((vo) => vo.policySnapshot?.cancellationWindowMinutes)
      .filter((val) => val !== undefined && val !== null && !Number.isNaN(Number(val)))
      .map((val) => Number(val));

    const cancellationWindowMinutes =
      snapshotMinutes.length > 0 ? Math.min(...snapshotMinutes) : 15;

    if (cancellationWindowMinutes <= 0) {
      return {
        eligible: false,
        policyStage: 'NON_CANCELLABLE_POLICY',
        reasonRequired: false,
        cutoffReason: 'POLICY_NON_CANCELLABLE',
        cancellationWindowMinutes: 0,
        message: 'Direct cancellation is not permitted for this order policy.',
        allowedReasons: [],
      };
    }

    const placedTime = new Date(order.placedAt || order.createdAt || Date.now()).getTime();
    const deadlineMs = placedTime + cancellationWindowMinutes * 60 * 1000;

    if (Number.isFinite(deadlineMs) && Date.now() > deadlineMs) {
      return {
        eligible: false,
        policyStage: 'WINDOW_EXPIRED',
        reasonRequired: false,
        cutoffReason: 'CANCELLATION_WINDOW_EXPIRED',
        cancellationWindowMinutes,
        cancellationDeadlineAt: new Date(deadlineMs).toISOString(),
        message: `The ${cancellationWindowMinutes}-minute direct cancellation window has expired.`,
        allowedReasons: [],
      };
    }

    const nonPendingSuborder = activeSuborders.find(
      (vo) => !PRE_ACCEPTANCE_STATUSES.has(String(vo.fulfillmentStatus || '').toUpperCase())
    );
    if (nonPendingSuborder) {
      return {
        eligible: false,
        policyStage: 'LOCKED',
        reasonRequired: false,
        cutoffReason: 'SUBORDER_STATE_LOCKED',
        message: 'Order can no longer be cancelled directly in its current state.',
        allowedReasons: [],
      };
    }

    return {
      eligible: true,
      policyStage: 'BEFORE_ACCEPTANCE',
      reasonRequired: true,
      cutoffReason: null,
      cancellationWindowMinutes,
      cancellationDeadlineAt: Number.isFinite(deadlineMs) ? new Date(deadlineMs).toISOString() : null,
      message: `Eligible for direct cancellation before store acceptance (within ${cancellationWindowMinutes} minutes of placing).`,
      allowedReasons: DEFAULT_CANCELLATION_REASONS,
    };
  }

  // ==========================================
  // 1. CUSTOMER ORDER OPERATIONS
  // ==========================================

  /**
   * Retrieves paginated customer orders for authenticated user.
   *
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} [params.status]
   * @param {number} [params.limit=20]
   * @param {number} [params.offset=0]
   */
  async getCustomerOrders({ userId, status = null, limit = 20, offset = 0 }) {
    const where = { userId };
    const normalizedStatus = status ? String(status).trim().toUpperCase() : null;

    if (normalizedStatus && normalizedStatus !== 'ALL') {
      if (normalizedStatus === 'ACTIVE') {
        where.orderStatus = { in: ['PLACED', 'CONFIRMED', 'CONFIRMED_PENDING_POD_PAYMENT', 'PROCESSING'] };
      } else if (normalizedStatus === 'DELIVERED') {
        where.orderStatus = { in: ['DELIVERED', 'COMPLETED'] };
      } else if (normalizedStatus.includes(',')) {
        where.orderStatus = {
          in: normalizedStatus
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        };
      } else {
        where.orderStatus = normalizedStatus;
      }
    }

    const [orders, total] = await Promise.all([
      this.prisma.customerOrder.findMany({
        where,
        include: {
          vendorOrders: {
            include: {
              items: {
                include: {
                  listingVariant: {
                    select: {
                      id: true,
                      variantTitle: true,
                      vendorSku: true,
                      listing: {
                        select: {
                          id: true,
                          title: true,
                          slug: true,
                          catalogProduct: {
                            select: { verticalType: true },
                          },
                          media: {
                            take: 1,
                            orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }],
                            include: { mediaAsset: true },
                          },
                        },
                      },
                    },
                  },
                },
              },
              policySnapshot: true,
              branch: { select: { id: true, name: true, city: true, isPickupEnabled: true, isDeliveryEnabled: true } },
              vendor: { select: { id: true, tradeName: true, slug: true, logoMedia: true } },
            },
          },
          paymentIntents: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              gatewayProvider: true,
              paymentMethodType: true,
              status: true,
              amount: true,
              currency: true,
              authorizedAt: true,
              capturedAt: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(Number(limit) || 20, 100),
        skip: Math.max(Number(offset) || 0, 0),
      }),
      this.prisma.customerOrder.count({ where }),
    ]);

    const enriched = orders.map((order) => {
      const hydrated = attachOrderItemThumbnails(order);
      const paymentSummary = derivePaymentMethodDisplay(hydrated, hydrated.paymentIntents || []);
      return {
        ...hydrated,
        fulfilmentMode: hydrated.shippingAddressSnapshot?.addressLine1 ? 'DELIVERY' : 'PICKUP_OR_DELIVERY',
        paymentMethodSummary: paymentSummary.label,
        paymentMethodCode: paymentSummary.code,
        cancellationEligibility: this.computeCancellationEligibility(hydrated),
      };
    });

    return { orders: enriched, total, limit: Number(limit) || 20, offset: Number(offset) || 0 };
  }

  /**
   * Retrieves single customer order with full hierarchy, timeline, tracking,
   * refunds, invoices, pricing breakdown, and server cancellation eligibility.
   *
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.orderId
   */
  async getCustomerOrderById({ userId, orderId }) {
    const order = await this.prisma.customerOrder.findUnique({
      where: { id: orderId },
      include: {
        vendorOrders: {
          include: {
            items: {
              include: {
                listingVariant: {
                  select: {
                    id: true,
                    variantTitle: true,
                    vendorSku: true,
                    listing: {
                      select: {
                        id: true,
                        title: true,
                        slug: true,
                        catalogProduct: {
                          select: { verticalType: true },
                        },
                        media: {
                          take: 1,
                          orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }],
                          include: { mediaAsset: true },
                        },
                      },
                    },
                  },
                },
                grocerySubstitutions: {
                  include: { proposedVariant: true },
                },
              },
            },
            statusHistory: { orderBy: { createdAt: 'asc' } },
            policySnapshot: true,
            branch: {
              select: {
                id: true,
                name: true,
                phoneNumber: true,
                addressLine1: true,
                addressLine2: true,
                city: true,
                state: true,
                postalCode: true,
                isPickupEnabled: true,
                isDeliveryEnabled: true,
              },
            },
            vendor: {
              select: {
                id: true,
                tradeName: true,
                legalName: true,
                slug: true,
                primaryContactPhone: true,
                logoMedia: true,
              },
            },
          },
        },
        paymentIntents: { orderBy: { createdAt: 'desc' } },
        shippingAddress: true,
      },
    });

    if (!order) {
      throw new AppError('Order not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (order.userId !== userId) {
      throw new AppError('Access denied to order', 403, ErrorCodes.FORBIDDEN);
    }

    const hydrated = attachOrderItemThumbnails(order);
    const voIds = (hydrated.vendorOrders || []).map((vo) => vo.id).filter(Boolean);

    // Fetch auxiliary shipments, refunds, invoices, and credit notes safely
    // (guarded so mock unit test harnesses without these models continue cleanly)
    let shipmentsByVo = new Map();
    let refundsByVo = new Map();
    let invoicesByVo = new Map();
    let creditNotesByVo = new Map();

    if (voIds.length > 0) {
      const loadShipments = async () => {
        if (typeof this.prisma.shipment?.findMany !== 'function') return;
        try {
          const shipments = await this.prisma.shipment.findMany({
            where: { vendorOrderId: { in: voIds } },
            include: {
              deliveryTasks: {
                include: {
                  trackingEvents: { orderBy: { eventTimestamp: 'asc' } },
                },
              },
            },
            orderBy: { createdAt: 'asc' },
          });
          for (const shp of shipments) {
            const safeTasks = (shp.deliveryTasks || []).map((dt) => {
              const isTerminal = ['DELIVERED', 'CANCELLED'].includes(dt.taskStatus);
              const cleanedPhone = dt.driverPhone ? String(dt.driverPhone).replace(/\s+/g, '') : '';
              const maskedDriverPhone = isTerminal
                ? null
                : cleanedPhone
                  ? cleanedPhone.length <= 4
                    ? '****'
                    : `${'*'.repeat(Math.max(4, cleanedPhone.length - 4))}${cleanedPhone.slice(-4)}`
                  : null;
              let handoverOtp = null;
              if (
                !isTerminal &&
                !dt.isOtpVerified &&
                (!dt.otpExpiresAt || new Date(dt.otpExpiresAt) > new Date())
              ) {
                const { resolveConfiguredOtpSecret, deriveHandoverOtp, hashHandoverOtp } = require('../delivery/deliveryOtp');
                const otpSecret = resolveConfiguredOtpSecret();
                if (otpSecret && dt.taskNumber) {
                  const candidate = deriveHandoverOtp(otpSecret, dt.taskNumber);
                  if (dt.otpHash && hashHandoverOtp(otpSecret, candidate) === dt.otpHash) {
                    handoverOtp = candidate;
                  }
                }
              }
              return {
                id: dt.id,
                taskNumber: dt.taskNumber,
                providerName: dt.providerName,
                taskStatus: dt.taskStatus,
                deliveryType: dt.deliveryType,
                driverName: isTerminal ? null : dt.driverName,
                driverPhone: maskedDriverPhone,
                trackingUrl: dt.trackingUrl,
                estimatedDeliveryAt: dt.estimatedDeliveryAt,
                pickedUpAt: dt.pickedUpAt,
                deliveredAt: dt.deliveredAt,
                isOtpVerified: Boolean(dt.isOtpVerified),
                handoverOtp,
                trackingEvents: dt.trackingEvents || [],
              };
            });
            const list = shipmentsByVo.get(shp.vendorOrderId) || [];
            list.push({
              id: shp.id,
              shipmentNumber: shp.shipmentNumber,
              carrierCode: shp.carrierCode,
              trackingNumber: shp.trackingNumber,
              status: shp.status,
              dispatchedAt: shp.dispatchedAt,
              pickedUpAt: shp.pickedUpAt,
              deliveredAt: shp.deliveredAt,
              deliveryTasks: safeTasks,
            });
            shipmentsByVo.set(shp.vendorOrderId, list);
          }
        } catch (_) { }
      };

      const loadRefunds = async () => {
        if (typeof this.prisma.refund?.findMany !== 'function') return;
        try {
          const refunds = await this.prisma.refund.findMany({
            where: { vendorOrderId: { in: voIds } },
            orderBy: { createdAt: 'desc' },
          });
          for (const ref of refunds) {
            const list = refundsByVo.get(ref.vendorOrderId) || [];
            list.push({
              id: ref.id,
              refundNumber: ref.refundNumber,
              amount: Number(ref.amount ?? 0),
              currency: ref.currency,
              reason: ref.reason,
              status: ref.status,
              cashfreeRefundId: ref.cashfreeRefundId || null,
              createdAt: ref.createdAt,
              updatedAt: ref.updatedAt,
            });
            refundsByVo.set(ref.vendorOrderId, list);
          }
        } catch (_) { }
      };

      const loadInvoices = async () => {
        if (typeof this.prisma.invoice?.findMany !== 'function') return;
        try {
          const invoices = await this.prisma.invoice.findMany({
            where: { vendorOrderId: { in: voIds } },
            include: { lines: true },
            orderBy: { createdAt: 'desc' },
          });
          for (const inv of invoices) {
            const list = invoicesByVo.get(inv.vendorOrderId) || [];
            list.push(inv);
            invoicesByVo.set(inv.vendorOrderId, list);
          }
        } catch (_) { }
      };

      const loadCreditNotes = async () => {
        if (typeof this.prisma.creditNote?.findMany !== 'function') return;
        try {
          const creditNotes = await this.prisma.creditNote.findMany({
            where: { vendorOrderId: { in: voIds } },
            include: { lines: true },
            orderBy: { createdAt: 'desc' },
          });
          for (const cn of creditNotes) {
            const list = creditNotesByVo.get(cn.vendorOrderId) || [];
            list.push(cn);
            creditNotesByVo.set(cn.vendorOrderId, list);
          }
        } catch (_) { }
      };

      await Promise.all([loadShipments(), loadRefunds(), loadInvoices(), loadCreditNotes()]);
    }

    const allRefunds = [];
    const timeline = [
      {
        id: `placed-${hydrated.id}`,
        timestamp: hydrated.placedAt || hydrated.createdAt,
        status: hydrated.orderStatus || 'PLACED',
        label: 'Order Placed',
        description: `Order #${hydrated.orderNumber} submitted`,
        scope: 'ORDER',
      },
    ];

    const sanitizedIntents = (hydrated.paymentIntents || []).map((pi) => ({
      id: pi.id,
      gatewayProvider: pi.gatewayProvider,
      paymentMethodType: pi.paymentMethodType,
      status: pi.status,
      amount: Number(pi.amount ?? 0),
      currency: pi.currency,
      authorizedAt: pi.authorizedAt,
      capturedAt: pi.capturedAt,
      createdAt: pi.createdAt,
    }));

    const latestCaptured = sanitizedIntents.find((pi) => pi.status === 'SUCCEEDED');
    if (latestCaptured?.capturedAt) {
      timeline.push({
        id: `paid-${latestCaptured.id}`,
        timestamp: latestCaptured.capturedAt,
        status: 'PAID',
        label: 'Payment Captured',
        description: `${latestCaptured.gatewayProvider} verified payment of ₹${Number(latestCaptured.amount).toFixed(2)}`,
        scope: 'PAYMENT',
      });
    }

    const enrichedVendorOrders = (hydrated.vendorOrders || []).map((vo) => {
      const shipments = shipmentsByVo.get(vo.id) || [];
      const refunds = refundsByVo.get(vo.id) || [];
      const invoices = invoicesByVo.get(vo.id) || [];
      const creditNotes = creditNotesByVo.get(vo.id) || [];

      for (const r of refunds) allRefunds.push({ ...r, vendorOrderId: vo.id, vendorOrderNumber: vo.vendorOrderNumber });

      for (const h of vo.statusHistory || []) {
        timeline.push({
          id: `sh-${h.id || `${vo.id}-${h.newStatus}`}`,
          timestamp: h.createdAt,
          status: h.newStatus,
          label: `${vo.vendor?.tradeName || 'Store'}: ${formatOrderStatusLabel(h.newStatus)}`,
          description: h.reason || null,
          vendorOrderId: vo.id,
          vendorOrderNumber: vo.vendorOrderNumber,
          scope: 'SUBORDER',
        });
      }

      for (const shp of shipments) {
        for (const task of shp.deliveryTasks || []) {
          for (const ev of task.trackingEvents || []) {
            timeline.push({
              id: `trk-${ev.id}`,
              timestamp: ev.eventTimestamp || ev.createdAt,
              status: ev.status,
              label: `Delivery Update: ${formatOrderStatusLabel(ev.status)}`,
              description: ev.description || null,
              vendorOrderId: vo.id,
              vendorOrderNumber: vo.vendorOrderNumber,
              scope: 'DELIVERY',
            });
          }
        }
      }

      return {
        ...vo,
        shipments,
        refunds,
        invoices,
        creditNotes,
      };
    });

    for (const r of allRefunds) {
      timeline.push({
        id: `ref-${r.id}`,
        timestamp: r.createdAt,
        status: r.status,
        label:
          r.status === 'SUCCEEDED'
            ? `Refund Completed (${r.refundNumber})`
            : `Refund ${formatOrderStatusLabel(r.status)} (${r.refundNumber})`,
        description: r.reason || null,
        scope: 'REFUND',
      });
    }

    timeline.sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());

    const methodDisplay = derivePaymentMethodDisplay(hydrated, sanitizedIntents);
    const cancellationEligibility = this.computeCancellationEligibility(hydrated);

    const pricingBreakdown = {
      subtotalAmount: Number(hydrated.subtotalAmount ?? 0),
      vendorDiscountAmount: Number(hydrated.vendorDiscountAmount ?? 0),
      platformCouponDiscount: Number(hydrated.platformCouponDiscount ?? 0),
      discountAmount: Number(hydrated.discountAmount ?? 0),
      couponCodeSnapshot: hydrated.couponCodeSnapshot || null,
      deliveryFeeAmount: Number(hydrated.deliveryFeeAmount ?? 0),
      packagingFeeAmount: Number(hydrated.packagingFeeAmount ?? 0),
      platformFeeAmount: Number(hydrated.platformFeeAmount ?? 0),
      taxAmount: Number(hydrated.taxAmount ?? 0),
      totalAmount: Number(hydrated.totalAmount ?? 0),
      currency: hydrated.currency || 'INR',
    };

    const paymentSummary = {
      methodCode: methodDisplay.code,
      methodLabel: methodDisplay.label,
      gatewayProvider: methodDisplay.gatewayProvider,
      paymentStatus: hydrated.paymentStatus,
      paidAt: latestCaptured?.capturedAt || null,
      authorizedAt: sanitizedIntents[0]?.authorizedAt || null,
      refunds: allRefunds,
      refundNotice:
        hydrated.paymentStatus === 'REFUND_PENDING'
          ? 'Your refund has been initiated. Final confirmation depends on the payment provider (typically 3–5 business days).'
          : null,
    };

    return {
      ...hydrated,
      vendorOrders: enrichedVendorOrders,
      paymentIntents: sanitizedIntents,
      paymentSummary,
      pricingBreakdown,
      timeline,
      cancellationEligibility,
      fulfilmentMode: hydrated.shippingAddressSnapshot?.addressLine1 ? 'DELIVERY' : 'PICKUP_OR_DELIVERY',
    };
  }

  /**
   * Generate or refresh the customer's 6-digit delivery handover OTP for an active task.
   * Strictly scoped to the authenticated customer who owns the order.
   */
  async regenerateDeliveryHandoverOtp({ userId, orderId, taskId }) {
    const order = await this.prisma.customerOrder.findUnique({
      where: { id: orderId },
      select: { id: true, userId: true },
    });
    if (!order) {
      throw new AppError('Order not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (order.userId !== userId) {
      throw new AppError('Access denied to order', 403, ErrorCodes.FORBIDDEN);
    }

    const task = await this.prisma.deliveryTask.findUnique({
      where: { id: taskId },
      include: {
        vendorOrder: { select: { customerOrderId: true } },
        shipment: {
          include: {
            vendorOrder: { select: { customerOrderId: true } },
          },
        },
      },
    });
    const resolvedCustomerOrderId =
      task?.shipment?.vendorOrder?.customerOrderId || task?.vendorOrder?.customerOrderId;
    if (!task || resolvedCustomerOrderId !== orderId) {
      throw new AppError('Delivery task not found for this order', 404, ErrorCodes.NOT_FOUND);
    }

    if (task.isOtpVerified || ['DELIVERED', 'CANCELLED', 'FAILED', 'RETURNED_TO_BRANCH'].includes(task.taskStatus)) {
      throw new AppError('Delivery handover OTP is no longer active for this task', 409, ErrorCodes.CONFLICT);
    }

    const { resolveConfiguredOtpSecret, deriveHandoverOtp, hashHandoverOtp } = require('../delivery/deliveryOtp');
    const otpSecret = resolveConfiguredOtpSecret();
    if (!otpSecret) {
      throw new AppError('DELIVERY_OTP_SECRET is not configured on the server', 500, ErrorCodes.INTERNAL_ERROR);
    }

    const rawOtp = deriveHandoverOtp(otpSecret, task.taskNumber);
    const otpHash = hashHandoverOtp(otpSecret, rawOtp);
    const otpExpiresAt = new Date(Date.now() + 24 * 3600 * 1000);

    await this.prisma.deliveryTask.update({
      where: { id: taskId },
      data: {
        otpHash,
        otpExpiresAt,
        otpAttempts: 0,
      },
    });

    return {
      taskId,
      handoverOtp: rawOtp,
      otpExpiresAt,
    };
  }

  /**
   * Generates a complete authoritative itemized receipt view for an authenticated customer order.
   *
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.orderId
   */
  async getCustomerOrderReceipt({ userId, orderId }) {
    const order = await this.getCustomerOrderById({ userId, orderId });

    return {
      receiptNumber: `RCPT-${order.orderNumber}`,
      customerOrderId: order.id,
      orderNumber: order.orderNumber,
      placedAt: order.placedAt || order.createdAt,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      paymentSummary: order.paymentSummary,
      shippingAddressSnapshot: order.shippingAddressSnapshot,
      pricingBreakdown: order.pricingBreakdown,
      vendorSections: (order.vendorOrders || []).map((vo) => ({
        vendorOrderId: vo.id,
        vendorOrderNumber: vo.vendorOrderNumber,
        vendorId: vo.vendorId,
        vendorName: vo.vendor?.tradeName || vo.vendorName || 'Store',
        vendorLegalName: vo.vendor?.legalName || null,
        branchName: vo.branch?.name || null,
        fulfillmentStatus: vo.fulfillmentStatus,
        subtotalAmount: Number(vo.subtotalAmount ?? 0),
        deliveryFeeAmount: Number(vo.deliveryFeeAmount ?? 0),
        packagingFeeAmount: Number(vo.packagingFeeAmount ?? 0),
        discountAmount: Number(vo.discountAmount ?? 0),
        taxAmount: Number(vo.taxAmount ?? 0),
        totalAmount: Number(vo.totalAmount ?? 0),
        statutoryInvoices: (vo.invoices || []).map((inv) => ({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          documentType: inv.documentType,
          vendorGstinSnapshot: inv.vendorGstinSnapshot,
          invoiceDate: inv.invoiceDate,
          totalAmount: Number(inv.totalAmount ?? 0),
        })),
        creditNotes: (vo.creditNotes || []).map((cn) => ({
          id: cn.id,
          creditNoteNumber: cn.creditNoteNumber,
          documentType: cn.documentType,
          totalAmount: Number(cn.totalAmount ?? 0),
          reason: cn.reason,
        })),
        items: (vo.items || []).map((item) => ({
          id: item.id,
          title: item.itemTitleSnapshot,
          sku: item.vendorSkuSnapshot,
          quantity: Number(item.quantity ?? 1),
          unitPrice: Number(item.unitPrice ?? 0),
          taxAmount: Number(item.taxAmount ?? 0),
          totalAmount: Number(item.totalAmount ?? 0),
        })),
      })),
    };
  }

  /**
   * Cancels customer order strictly following server-side policy:
   * - Ownership enforced (403 on mismatch).
   * - Disallowed once vendor accepts/prepares/dispatches OR cancellation window expires.
   * - Atomically releases PENDING/ORDER_COMMITTED reservations and restocks CONSUMED ones.
   * - Invalidates active POD QRs, cancels open payment intents, creates idempotent INITIATED
   *   refund records for paid orders without falsely claiming instant refund completion.
   *
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.orderId
   * @param {string} params.reason
   */
  async cancelCustomerOrder({ userId, orderId, reason }) {
    const trimmedReason = String(reason || '').trim();
    if (trimmedReason.length < 3) {
      throw new AppError('Cancellation reason must be at least 3 characters', 422, ErrorCodes.VALIDATION_ERROR);
    }

    const order = await this.prisma.customerOrder.findUnique({
      where: { id: orderId },
      include: {
        vendorOrders: {
          include: { policySnapshot: true, items: true },
        },
        paymentIntents: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!order) {
      throw new AppError('Order not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (order.userId !== userId) {
      throw new AppError('Access denied to order', 403, ErrorCodes.FORBIDDEN);
    }

    const eligibility = this.computeCancellationEligibility(order);
    if (!eligibility.eligible) {
      throw new AppError(eligibility.message, 400, ErrorCodes.BAD_REQUEST, {
        cutoffReason: eligibility.cutoffReason,
        policyStage: eligibility.policyStage,
      });
    }

    const succeededIntent = (order.paymentIntents || []).find((pi) => pi.status === 'SUCCEEDED') || null;
    const hasPaid = Boolean(
      succeededIntent || ['PAID', 'PARTIALLY_PAID'].includes(String(order.paymentStatus || '').toUpperCase())
    );

    const txResult = await this.prisma.$transaction(async (tx) => {
      // 1. Release any held OR restock consumed stock reservations for this checkout session
      if (order.checkoutSessionId && typeof tx.stockReservation?.findMany === 'function') {
        const reservations = await tx.stockReservation.findMany({
          where: {
            checkoutSessionId: order.checkoutSessionId,
            reservationStatus: { in: ['PENDING', 'ACTIVE', 'ORDER_COMMITTED', 'CONSUMED'] },
          },
        });

        for (const res of reservations) {
          if (res.reservationStatus === 'CONSUMED') {
            if (typeof this.inventoryRepo?.restockConsumedReservation === 'function') {
              await this.inventoryRepo.restockConsumedReservation({
                reservationId: res.id,
                userId,
                reason: `Customer cancelled order: ${trimmedReason}`,
                tx,
              });
            }
          } else {
            try {
              await this.inventoryRepo.cancelReservation({
                reservationId: res.id,
                userId,
                reason: `Customer cancelled order: ${trimmedReason}`,
                tx,
              });
            } catch (_) {
              // Ignore if already released/cancelled
            }
          }
        }
      }

      // 2. Invalidate any active Digital POD QR codes
      if (typeof tx.doorstepPodQr?.updateMany === 'function') {
        try {
          await tx.doorstepPodQr.updateMany({
            where: { customerOrderId: order.id, status: 'ACTIVE' },
            data: {
              status: 'INVALIDATED',
              invalidationReason: 'CUSTOMER_CANCELLED_ORDER',
              invalidatedAt: new Date(),
            },
          });
        } catch (_) { }
      }

      // 3. Transition active child vendor orders to CANCELLED & mark items CANCELLED
      const createdRefunds = [];
      for (const vo of order.vendorOrders || []) {
        if (!['CANCELLED', 'REJECTED'].includes(vo.fulfillmentStatus)) {
          await this.orderRepo.transitionVendorOrderStatus({
            vendorOrderId: vo.id,
            newStatus: 'CANCELLED',
            changedByUserId: userId,
            reason: `Customer cancelled order: ${trimmedReason}`,
            tx,
          });

          if (typeof tx.orderItem?.updateMany === 'function') {
            try {
              await tx.orderItem.updateMany({
                where: { vendorOrderId: vo.id, itemStatus: { in: ['PENDING', 'ACCEPTED'] } },
                data: { itemStatus: 'CANCELLED', updatedAt: new Date() },
              });
            } catch (_) { }
          }

          const voPaidOrOrderPaid =
            succeededIntent && (vo.paymentStatus === 'PAID' || ['PAID', 'PARTIALLY_PAID'].includes(order.paymentStatus));

          if (hasPaid && (voPaidOrOrderPaid || succeededIntent)) {
            await tx.vendorOrder.update({
              where: { id: vo.id },
              data: { paymentStatus: 'REFUND_PENDING', updatedAt: new Date() },
            });

            if (succeededIntent && typeof tx.refund?.create === 'function' && Number(vo.totalAmount || 0) > 0) {
              const idempotencyKey = `cancel_refund_${vo.id}`;
              let existingRefund = null;
              if (typeof tx.refund?.findUnique === 'function') {
                try {
                  existingRefund = await tx.refund.findUnique({ where: { idempotencyKey } });
                } catch (_) { }
              }
              if (existingRefund) {
                createdRefunds.push(existingRefund);
              } else {
                const refundNumber = `REF-${Date.now()}-${String(vo.id).slice(0, 6).toUpperCase()}`;
                const refund = await tx.refund.create({
                  data: {
                    refundNumber,
                    vendorOrderId: vo.id,
                    paymentIntentId: succeededIntent.id,
                    amount: vo.totalAmount,
                    currency: vo.currency || order.currency || 'INR',
                    reason: `Customer cancelled order: ${trimmedReason}`.slice(0, 255),
                    status: 'INITIATED',
                    idempotencyKey,
                    initiatedByUserId: userId,
                  },
                });
                createdRefunds.push(refund);
              }
            }
          } else {
            await tx.vendorOrder.update({
              where: { id: vo.id },
              data: { paymentStatus: 'CANCELLED', updatedAt: new Date() },
            });
          }
        }
      }

      // 4. Void unpaid open payment intents cleanly
      if (typeof tx.paymentIntent?.updateMany === 'function') {
        try {
          await tx.paymentIntent.updateMany({
            where: {
              customerOrderId: order.id,
              status: {
                in: [
                  'CREATED',
                  'REQUIRES_PAYMENT_METHOD',
                  'AUTHORIZED_PENDING_POD',
                  'AUTHORIZED_PENDING_POD_DELIVERY',
                  'AWAITING_DOORSTEP_QR_PAYMENT',
                  'PROCESSING',
                ],
              },
            },
            data: { status: 'CANCELLED', updatedAt: new Date() },
          });
        } catch (_) { }
      }

      // 5. Update customer order status (separate payment status vs order status)
      const nextPaymentStatus = hasPaid ? 'REFUND_PENDING' : 'CANCELLED';
      const updatedOrder = await tx.customerOrder.update({
        where: { id: order.id },
        data: {
          orderStatus: 'CANCELLED',
          paymentStatus: nextPaymentStatus,
        },
      });

      // Appendix D §7.1: Customer-initiated cancellation after paid capture does NOT restore redeemed coupon;
      // only release uncommitted budget reservations if the order was cancelled prior to payment capture.
      if (
        !hasPaid &&
        order.appliedCouponGrantId &&
        order.appliedCouponCampaignId &&
        this.couponRepo &&
        typeof tx.couponGrant?.findUnique === 'function'
      ) {
        try {
          await this.couponRepo.releaseGrantReservation({
            grantId: order.appliedCouponGrantId,
            campaignId: order.appliedCouponCampaignId,
            customerOrderId: order.id,
            reason: `Unpaid order #${order.orderNumber} cancelled by customer prior to payment capture`,
            tx,
          });
        } catch (_) { }
      }

      // 6. Persist customer notification & outbox event atomically when tables exist
      let createdNotification = null;
      const safeRefId = UUID_REGEX.test(String(order.id)) ? order.id : null;
      const notifBody = hasPaid
        ? `Order #${order.orderNumber} was cancelled. Refund initiation has been queued with the payment provider.`
        : `Order #${order.orderNumber} has been cancelled and reserved stock released.`;

      if (typeof tx.userNotification?.create === 'function') {
        try {
          createdNotification = await tx.userNotification.create({
            data: {
              recipientUserId: userId,
              notificationType: 'ORDER_CANCELLED',
              title: `Order Cancelled #${order.orderNumber}`,
              body: notifBody,
              referenceType: 'CUSTOMER_ORDER',
              referenceId: safeRefId,
              actionUrl: `/orders/${order.id}`,
            },
          });
        } catch (_) { }
      }

      if (typeof tx.transactionalOutboxEvent?.create === 'function') {
        try {
          await tx.transactionalOutboxEvent.create({
            data: {
              aggregateType: 'ORDER',
              aggregateId: order.id,
              eventType: 'ORDER_CANCELLED',
              idempotencyKey: `ORDER_CANCELLED:${order.id}`,
              payload: {
                orderId: order.id,
                orderNumber: order.orderNumber,
                recipientUserId: userId,
                reason: trimmedReason,
                refundQueued: hasPaid,
                title: `Order Cancelled #${order.orderNumber}`,
                body: notifBody,
                actionUrl: `/orders/${order.id}`,
              },
              status: 'PENDING',
              attemptCount: 0,
              maxAttempts: 5,
              nextRetryAt: new Date(),
            },
          });
        } catch (_) { }
      }

      return {
        updatedOrder,
        createdRefunds,
        createdNotification,
      };
    });

    // Best-effort non-blocking realtime SSE notification delivery
    if (txResult.createdNotification) {
      try {
        const { sseManager } = require('../../infrastructure/realtime/sseManager');
        sseManager.broadcastToUser(userId, 'notification.received', txResult.createdNotification);
      } catch (_) { }
    }

    // Best-effort live Cashfree gateway refund submission (never fakes instant completion)
    const finalizedRefunds = [...txResult.createdRefunds];
    if (
      hasPaid &&
      succeededIntent?.gatewayProvider === 'CASHFREE' &&
      this.cashfreeAdapter &&
      this.cashfreeAdapter.simulationMode === false &&
      finalizedRefunds.length > 0 &&
      typeof this.prisma.refund?.update === 'function'
    ) {
      for (let i = 0; i < finalizedRefunds.length; i += 1) {
        const refRecord = finalizedRefunds[i];
        try {
          const amountPaise = Math.round(Number(refRecord.amount) * 100);
          if (amountPaise > 0) {
            const cfRes = await this.cashfreeAdapter.createRefund({
              refundId: refRecord.refundNumber,
              orderId: succeededIntent.id,
              amountPaise,
              reason: trimmedReason,
            });
            const cfStatus = String(cfRes?.refundStatus || '').toUpperCase();
            const mappedStatus = cfStatus === 'SUCCESS' ? 'SUCCEEDED' : 'PROCESSING';
            const updatedRef = await this.prisma.refund.update({
              where: { id: refRecord.id },
              data: {
                cashfreeRefundId: cfRes?.cfRefundId ? String(cfRes.cfRefundId) : null,
                gatewayRefundId: cfRes?.cfRefundId ? String(cfRes.cfRefundId) : null,
                status: mappedStatus,
              },
            });
            finalizedRefunds[i] = updatedRef;
          }
        } catch (_) {
          // Leave in INITIATED for async refund reconciliation worker; never falsely mark SUCCEEDED
        }
      }
    }

    const allRefundsSucceeded =
      finalizedRefunds.length > 0 && finalizedRefunds.every((r) => r.status === 'SUCCEEDED');

    if (allRefundsSucceeded && typeof this.prisma.customerOrder?.update === 'function') {
      try {
        await this.prisma.customerOrder.update({
          where: { id: order.id },
          data: { paymentStatus: 'REFUNDED' },
        });
        txResult.updatedOrder.paymentStatus = 'REFUNDED';
      } catch (_) { }
    }

    return {
      success: true,
      customerOrderId: txResult.updatedOrder.id,
      orderNumber: order.orderNumber,
      orderStatus: txResult.updatedOrder.orderStatus,
      paymentStatus: txResult.updatedOrder.paymentStatus,
      refundQueued: hasPaid,
      refundState: {
        initiated: hasPaid,
        status: hasPaid ? txResult.updatedOrder.paymentStatus : 'NOT_APPLICABLE',
        refunds: finalizedRefunds.map((r) => ({
          id: r.id,
          refundNumber: r.refundNumber,
          amount: Number(r.amount ?? 0),
          currency: r.currency,
          status: r.status,
        })),
        message: hasPaid
          ? allRefundsSucceeded
            ? 'Payment refund has been confirmed by the gateway.'
            : 'Refund request has been submitted to the payment provider. Completion typically takes 3–5 business days.'
          : 'Order cancelled prior to payment capture. No payment was collected.',
      },
    };
  }

  // ==========================================
  // 2. VENDOR SUBORDER OPERATIONS
  // ==========================================

  /**
   * Lists vendor suborders filtered by branch, status, etc.
   *
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} [params.branchId]
   * @param {string} [params.status]
   * @param {number} [params.limit=20]
   * @param {number} [params.offset=0]
   */
  async listVendorOrders({
    vendorId,
    branchId = null,
    allowedBranchIds = null,
    status = null,
    limit = 20,
    offset = 0,
  }) {
    const where = { vendorId };
    if (Array.isArray(allowedBranchIds)) {
      if (branchId && !allowedBranchIds.includes(branchId)) {
        throw new AppError('Unauthorized: branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN);
      }
      where.branchId = branchId || { in: allowedBranchIds };
    } else if (branchId) {
      where.branchId = branchId;
    }
    if (status) {
      const normalizedStatus = String(status).trim().toUpperCase();
      where.fulfillmentStatus =
        normalizedStatus === 'INCOMING'
          ? { in: ['PENDING_ACCEPTANCE', 'PLACED', 'CONFIRMED'] }
          : normalizedStatus;
    }

    const [suborders, total] = await Promise.all([
      this.prisma.vendorOrder.findMany({
        where,
        include: {
          items: true,
          statusHistory: { orderBy: { createdAt: 'desc' }, take: 1 },
          branch: { select: { id: true, name: true } },
          deliveryTasks: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              taskNumber: true,
              taskStatus: true,
              assignedRiderId: true,
              estimatedDeliveryAt: true,
              assignedRider: { select: { id: true, displayName: true } },
            },
          },
          shipments: {
            orderBy: { createdAt: 'desc' },
            select: { id: true, trackingNumber: true, status: true },
          },
          customerOrder: {
            select: {
              id: true,
              orderNumber: true,
              placedAt: true,
              shippingAddressSnapshot: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(Number(limit) || 20, 100),
        skip: Math.max(Number(offset) || 0, 0),
      }),
      this.prisma.vendorOrder.count({ where }),
    ]);

    const projected = suborders.map((so) =>
      OrderRepository.toVendorOrderDto(so, so.customerOrder)
    );

    return { suborders: projected, total, limit, offset };
  }

  /**
   * Retrieves single vendor suborder with privacy minimization.
   *
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   */
  async getVendorOrder({ vendorId, vendorOrderId, allowedBranchIds = null }) {
    const suborder = await this.orderRepo.getVendorOrderForFulfillment(vendorOrderId, vendorId);
    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (Array.isArray(allowedBranchIds) && !allowedBranchIds.includes(suborder.branchId)) {
      throw new AppError('Unauthorized: suborder branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN);
    }
    return suborder;
  }

  /**
   * Vendor accepts an incoming suborder.
   *
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   * @param {string} params.changedByUserId
   */
  async acceptVendorOrder({ vendorId, vendorOrderId, changedByUserId, allowedBranchIds = null }) {
    const where = vendorId ? { id: vendorOrderId, vendorId } : { id: vendorOrderId };
    const suborder = await this.prisma.vendorOrder.findFirst({ where });
    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (Array.isArray(allowedBranchIds) && !allowedBranchIds.includes(suborder.branchId)) {
      throw new AppError('Unauthorized: suborder branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN);
    }

    return this.orderRepo.transitionVendorOrderStatus({
      vendorOrderId,
      newStatus: 'ACCEPTED',
      changedByUserId,
      reason: 'Merchant accepted order for fulfillment',
    });
  }

  /**
   * Vendor rejects an incoming suborder.
   * Triggers automatic partial refund for this vendor's portion and releases held inventory.
   *
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   * @param {string} params.reason
   * @param {string} params.changedByUserId
   */
  async rejectVendorOrder({ vendorId, vendorOrderId, reason, changedByUserId, allowedBranchIds = null }) {
    const where = vendorId ? { id: vendorOrderId, vendorId } : { id: vendorOrderId };
    const suborder = await this.prisma.vendorOrder.findFirst({
      where,
      include: {
        customerOrder: {
          include: {
            paymentIntents: { where: { status: 'SUCCEEDED' }, orderBy: { createdAt: 'desc' } },
            vendorOrders: true,
          },
        },
        items: true,
      },
    });

    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (Array.isArray(allowedBranchIds) && !allowedBranchIds.includes(suborder.branchId)) {
      throw new AppError('Unauthorized: suborder branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN);
    }

    if (suborder.fulfillmentStatus !== 'PENDING_ACCEPTANCE') {
      throw new AppError(
        `Cannot reject order in status ${suborder.fulfillmentStatus}`,
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Transition vendor order to REJECTED
      await this.orderRepo.transitionVendorOrderStatus({
        vendorOrderId,
        newStatus: 'REJECTED',
        changedByUserId,
        reason: `Merchant rejected order: ${reason}`,
        tx,
      });

      // 2. Release held stock reservations for this vendor's items if any
      const customerOrder = suborder.customerOrder;
      if (customerOrder && customerOrder.checkoutSessionId) {
        const reservations = await tx.stockReservation.findMany({
          where: {
            checkoutSessionId: customerOrder.checkoutSessionId,
            branchId: suborder.branchId,
            reservationStatus: { in: ['PENDING', 'ACTIVE', 'ORDER_COMMITTED', 'CONSUMED'] },
          },
        });

        for (const res of reservations) {
          if (res.reservationStatus === 'CONSUMED') {
            if (typeof this.inventoryRepo?.restockConsumedReservation === 'function') {
              await this.inventoryRepo.restockConsumedReservation({
                reservationId: res.id,
                userId: changedByUserId,
                reason: `Vendor rejected suborder: ${reason}`,
                tx,
              });
            }
          } else {
            try {
              await this.inventoryRepo.cancelReservation({
                reservationId: res.id,
                userId: changedByUserId,
                reason: `Vendor rejected suborder: ${reason}`,
                tx,
              });
            } catch (_) { }
          }
        }
      }

      // 3. Initiate partial refund record if master order was already paid
      let refund = null;
      const successfulPayment = customerOrder?.paymentIntents && customerOrder.paymentIntents[0];
      if (successfulPayment) {
        const refundNumber = `REF-${Date.now()}-${suborder.id.slice(0, 6).toUpperCase()}`;
        refund = await tx.refund.create({
          data: {
            refundNumber,
            vendorOrderId: suborder.id,
            paymentIntentId: successfulPayment.id,
            amount: suborder.totalAmount,
            currency: suborder.currency,
            reason: `Vendor rejection: ${reason}`,
            status: 'INITIATED',
            idempotencyKey: `ref_rej_${suborder.id}`,
            initiatedByUserId: changedByUserId,
          },
        });
      }

      // 4. If all sibling suborders under customerOrder are terminated, update master order status
      const siblingOrders = customerOrder?.vendorOrders || [];
      const allTerminated = siblingOrders.every(
        (vo) => vo.id === suborder.id || ['REJECTED', 'CANCELLED'].includes(vo.fulfillmentStatus)
      );

      if (allTerminated && customerOrder) {
        await tx.customerOrder.update({
          where: { id: customerOrder.id },
          data: {
            orderStatus: 'CANCELLED',
            paymentStatus: successfulPayment ? 'REFUND_PENDING' : 'CANCELLED',
          },
        });
      }

      return {
        success: true,
        vendorOrderId: suborder.id,
        fulfillmentStatus: 'REJECTED',
        refundInitiated: Boolean(refund),
        refundId: refund?.id || null,
        refundAmount: refund?.amount || null,
      };
    });
  }

  /**
   * Updates fulfillment status through valid state machine transitions:
   * ACCEPTED -> PREPARING -> READY_FOR_PICKUP -> IN_TRANSIT -> DELIVERED
   *
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   * @param {string} params.newStatus
   * @param {string} [params.reason]
   * @param {string} params.changedByUserId
   * @param {Object} [params.metadata]
   */
  async updateFulfillmentStatus({
    vendorId,
    vendorOrderId,
    newStatus,
    reason = null,
    changedByUserId,
    metadata = null,
    allowedBranchIds = null,
    isCoreAdminOverride = false,
  }) {
    const where = vendorId ? { id: vendorOrderId, vendorId } : { id: vendorOrderId };
    const suborder = await this.prisma.vendorOrder.findFirst({
      where,
      include: {
        deliveryTasks: { select: { id: true, assignedRiderId: true } },
      },
    });
    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (Array.isArray(allowedBranchIds) && !allowedBranchIds.includes(suborder.branchId)) {
      throw new AppError('Unauthorized: suborder branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN);
    }

    if (
      newStatus === 'DELIVERED' &&
      !isCoreAdminOverride &&
      Array.isArray(suborder.deliveryTasks) &&
      suborder.deliveryTasks.length > 0
    ) {
      throw new AppError(
        '3PL Delivery Boundary: Vendors cannot mark rider-dispatched orders as DELIVERED.',
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    const result = await this.orderRepo.transitionVendorOrderStatus({
      vendorOrderId,
      newStatus,
      changedByUserId,
      reason,
      metadata,
    });

    // If delivered, check if all vendor suborders under parent order are delivered
    if (newStatus === 'DELIVERED') {
      const parent = await this.prisma.customerOrder.findUnique({
        where: { id: suborder.customerOrderId },
        include: { vendorOrders: true },
      });
      if (parent) {
        const allDelivered = parent.vendorOrders.every(
          (vo) => vo.id === suborder.id || vo.fulfillmentStatus === 'DELIVERED'
        );
        if (allDelivered) {
          await this.prisma.customerOrder.update({
            where: { id: parent.id },
            data: { orderStatus: 'DELIVERED' },
          });
        }
      }
    }

    return result;
  }

  /**
   * Proposes a grocery / variable-weight item substitution.
   * Calculates price difference and creates GrocerySubstitution entry.
   *
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   * @param {string} params.orderItemId
   * @param {string} params.proposedVariantId
   * @param {string} [params.reason]
   * @param {string} params.changedByUserId
   */
  async proposeGrocerySubstitution({
    vendorId,
    vendorOrderId,
    orderItemId,
    proposedVariantId,
    reason = null,
    changedByUserId,
    allowedBranchIds = null,
  }) {
    const where = vendorId ? { id: vendorOrderId, vendorId } : { id: vendorOrderId };
    const suborder = await this.prisma.vendorOrder.findFirst({
      where,
      include: {
        items: { where: { id: orderItemId } },
      },
    });
    if (suborder && Array.isArray(allowedBranchIds) && !allowedBranchIds.includes(suborder.branchId)) {
      throw new AppError('Unauthorized: suborder branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN);
    }

    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }

    const orderItem = suborder.items && suborder.items[0];
    if (!orderItem) {
      throw new AppError('Order item not found in this vendor order', 404, ErrorCodes.NOT_FOUND);
    }

    const proposedVariant = await this.prisma.listingVariant.findUnique({
      where: { id: proposedVariantId },
      include: { listing: true },
    });

    if (!proposedVariant || !proposedVariant.isActive) {
      throw new AppError('Proposed substitution variant is invalid or inactive', 400, ErrorCodes.BAD_REQUEST);
    }

    if (proposedVariant.listing.vendorId !== vendorId) {
      throw new AppError('Cannot substitute with variant from another vendor', 403, ErrorCodes.FORBIDDEN);
    }

    const originalVariant = orderItem.listingVariantId
      ? await this.prisma.listingVariant
          .findUnique({
            where: { id: orderItem.listingVariantId },
            include: { listing: true },
          })
          .catch(() => null)
      : null;

    // Enforce strict canonical product & category equivalence:
    // Category equality alone NEVER establishes equivalence, and non-canonical items cannot auto-approve.
    const origCatProd = originalVariant?.listing?.catalogProductId || null;
    const propCatProd = proposedVariant?.listing?.catalogProductId || null;
    if (origCatProd && propCatProd && origCatProd !== propCatProd) {
      throw new AppError(
        'Substitution rejected: proposed item does not match the original canonical product.',
        422,
        ErrorCodes.VALIDATION_ERROR
      );
    }
    const origCategory = originalVariant?.listing?.categoryId || null;
    const propCategory = proposedVariant?.listing?.categoryId || null;
    if (origCategory && propCategory && origCategory !== propCategory) {
      throw new AppError(
        'Substitution rejected: proposed item must belong to the same product category.',
        422,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const hasExactCanonicalMatch = Boolean(
      origCatProd &&
      propCatProd &&
      origCatProd === propCatProd &&
      (!originalVariant?.catalogVariantId ||
        !proposedVariant?.catalogVariantId ||
        originalVariant.catalogVariantId === proposedVariant.catalogVariantId)
    );

    // Verify unit, weight, quantity, and pack-size attributes match when present on both variants
    let hasMatchingAttributes = true;
    if (
      originalVariant?.quantityUnit &&
      proposedVariant?.quantityUnit &&
      originalVariant.quantityUnit !== proposedVariant.quantityUnit
    ) {
      hasMatchingAttributes = false;
    }
    const origAttrs = originalVariant?.attributesJson && typeof originalVariant.attributesJson === 'object' ? originalVariant.attributesJson : {};
    const propAttrs = proposedVariant?.attributesJson && typeof proposedVariant.attributesJson === 'object' ? proposedVariant.attributesJson : {};
    for (const attrKey of ['weight', 'netWeight', 'packSize', 'size', 'unit', 'quantity']) {
      if (origAttrs[attrKey] != null && propAttrs[attrKey] != null) {
        if (String(origAttrs[attrKey]).trim().toLowerCase() !== String(propAttrs[attrKey]).trim().toLowerCase()) {
          hasMatchingAttributes = false;
          break;
        }
      }
    }

    const originalUnitPrice = new Prisma.Decimal(orderItem.unitPrice);
    const proposedUnitPrice = new Prisma.Decimal(proposedVariant.sellingPrice);
    const priceDifference = proposedUnitPrice.sub(originalUnitPrice);

    // Auto-approve ONLY when canonical product + unit/pack attributes match AND priceDifference is strictly 0.
    const isExactSamePrice = priceDifference.eq(0);
    const isAutoApproved = hasExactCanonicalMatch && hasMatchingAttributes && isExactSamePrice;
    const status = isAutoApproved ? 'AUTO_APPROVED' : 'PENDING_APPROVAL';

    const requiredQty = new Prisma.Decimal(orderItem.quantity ?? 1);

    const executeSubstitution = async (tx) => {
      // Verify branch sellable stock and atomically reserve with optimistic concurrency guard when tracked
      if (typeof tx.inventoryBalance?.findUnique === 'function' && suborder.branchId) {
        const bal = await tx.inventoryBalance
          .findUnique({
            where: {
              branchId_listingVariantId: {
                branchId: suborder.branchId,
                listingVariantId: proposedVariant.id,
              },
            },
          })
          .catch(() => null);
        if (bal) {
          const available =
            Number(bal.onHandQty ?? 0) -
            Number(bal.reservedQty ?? 0) -
            Number(bal.transferReservedQty ?? 0) -
            Number(bal.damagedQty ?? 0);
          if (available < Number(requiredQty)) {
            throw new AppError(
              'Substitution rejected: proposed variant has insufficient sellable stock at this branch.',
              422,
              ErrorCodes.VALIDATION_ERROR
            );
          }

          if (typeof tx.stockReservation?.create === 'function') {
            const newReservedQty = new Prisma.Decimal(bal.reservedQty ?? 0).add(requiredQty);
            if (typeof tx.inventoryBalance?.updateMany === 'function') {
              const updated = await tx.inventoryBalance.updateMany({
                where: {
                  branchId: suborder.branchId,
                  listingVariantId: proposedVariant.id,
                  reservedQty: bal.reservedQty ?? 0,
                },
                data: { reservedQty: newReservedQty },
              });
              if (updated && updated.count === 0) {
                throw new AppError(
                  'Concurrent stock modification detected; please retry substitution.',
                  409,
                  ErrorCodes.CONFLICT
                );
              }
            } else if (typeof tx.inventoryBalance?.update === 'function') {
              await tx.inventoryBalance.update({
                where: {
                  branchId_listingVariantId: {
                    branchId: suborder.branchId,
                    listingVariantId: proposedVariant.id,
                  },
                },
                data: { reservedQty: newReservedQty },
              });
            }
            await tx.stockReservation.create({
              data: {
                branchId: suborder.branchId,
                listingVariantId: proposedVariant.id,
                quantity: requiredQty,
                reservationStatus: 'PENDING',
                checkoutSessionId: `sub_${suborder.id}_${orderItem.id}`.slice(0, 100),
                userId: changedByUserId || null,
                expiresAt: new Date(Date.now() + 5 * 60 * 1000),
              },
            });
          }
        }
      }

      return tx.grocerySubstitution.create({
        data: {
          orderItemId: orderItem.id,
          originalVariantId: orderItem.listingVariantId,
          proposedVariantId: proposedVariant.id,
          originalUnitPrice,
          proposedUnitPrice,
          priceDifference,
          status,
          autoApprovedReason: isAutoApproved
            ? 'Exact canonical product match at identical unit price'
            : null,
        },
        include: {
          proposedVariant: { select: { id: true, variantTitle: true, sellingPrice: true } },
        },
      });
    };

    const substitution =
      typeof this.prisma.$transaction === 'function'
        ? await this.prisma.$transaction(executeSubstitution)
        : await executeSubstitution(this.prisma);

    return {
      success: true,
      substitution,
      status,
      priceDifference: priceDifference.toFixed(2),
    };
  }
}

module.exports = OrderService;

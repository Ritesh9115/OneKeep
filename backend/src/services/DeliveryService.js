// =========================================================================
// WYNKIE — Delivery & Logistics Application Service (MOD-08)
// Orchestrates shipments, carrier adapters, rider assignments,
// cryptographic delivery OTP, public tracking, and PostGIS fee quotes
// =========================================================================

const crypto = require('crypto');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const { getLogisticsAdapter } = require('../infrastructure/logistics');
const ShipmentRepository = require('../repositories/ShipmentRepository');
const DeliveryTaskRepository = require('../repositories/DeliveryTaskRepository');
const DeliveryBatchRepository = require('../repositories/DeliveryBatchRepository');
const PartnerEarningsRepository = require('../repositories/PartnerEarningsRepository');
const DeliveryFeeRuleRepository = require('../repositories/DeliveryFeeRuleRepository');
const SpatialRepository = require('../repositories/SpatialRepository');
const OrderRepository = require('../repositories/OrderRepository');
const { redisManager } = require('../infrastructure/cache/redis.client');
const { emailService } = require('../infrastructure/email/email.service');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const {
  ELIGIBLE_DELIVERY_ROLES,
  assertStrictPartnerKycEligibility,
} = require('../modules/delivery/partnerEligibility');
const { getSmartDispatchConfig } = require('../modules/delivery/smartDispatchConfig');
const { createRoutingProvider } = require('../infrastructure/routing');
const { isValidLatLng, haversineDistanceKm } = require('../infrastructure/routing/routing-provider.interface');
const {
  INSECURE_FALLBACK_OTP_SECRET,
  deriveHandoverOtp,
  hashHandoverOtp,
} = require('../modules/delivery/deliveryOtp');

class DeliveryService {
  /**
   * @param {Object} [params]
   * @param {import('@prisma/client').PrismaClient} [params.prisma]
   * @param {ShipmentRepository} [params.shipmentRepo]
   * @param {DeliveryTaskRepository} [params.deliveryTaskRepo]
   * @param {DeliveryFeeRuleRepository} [params.deliveryFeeRuleRepo]
   * @param {SpatialRepository} [params.spatialRepo]
   * @param {OrderRepository} [params.orderRepo]
   * @param {Object} [params.redis]
   * @param {Object} [params.emailService]
   */
  constructor(params = {}) {
    this.prisma = params.prisma || getPrismaClient();
    this.shipmentRepo = params.shipmentRepo || new ShipmentRepository(this.prisma);
    this.deliveryTaskRepo = params.deliveryTaskRepo || new DeliveryTaskRepository(this.prisma);
    this.deliveryBatchRepo = params.deliveryBatchRepo || new DeliveryBatchRepository(this.prisma);
    this.partnerEarningsRepo = params.partnerEarningsRepo || new PartnerEarningsRepository(this.prisma);
    this.deliveryFeeRuleRepo = params.deliveryFeeRuleRepo || new DeliveryFeeRuleRepository(this.prisma);
    this.spatialRepo = params.spatialRepo || new SpatialRepository(this.prisma);
    this.orderRepo = params.orderRepo || new OrderRepository(this.prisma);
    this.redis = params.redis || redisManager;
    this.emailService = params.emailService || emailService;
    this.routingProvider = params.routingProvider || null;
    this.otpSecret = typeof params.otpSecret === 'string'
      ? params.otpSecret.trim()
      : String(process.env.DELIVERY_OTP_SECRET || '').trim();
    this._otpVerificationLocks = new Set();

    if (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging') {
      this._requireOtpSecret();
    }
  }

  _requireOtpSecret() {
    const secret = String(this.otpSecret || process.env.DELIVERY_OTP_SECRET || '').trim();
    if (!secret || secret.length < 32 || secret === INSECURE_FALLBACK_OTP_SECRET) {
      throw new AppError(
        'DELIVERY_OTP_SECRET must be explicitly configured with at least 32 characters and cannot use the legacy default secret',
        500,
        ErrorCodes.INTERNAL_ERROR
      );
    }
    this.otpSecret = secret;
    return secret;
  }

  _maskPhone(phone) {
    if (!phone) return null;
    const cleaned = String(phone).replace(/\s+/g, '');
    if (cleaned.length <= 4) return '****';
    return `${'*'.repeat(Math.max(4, cleaned.length - 4))}${cleaned.slice(-4)}`;
  }

  _sanitizeTaskForActor(task, { user = null, isRider = false } = {}) {
    if (!task) return task;
    const { otpHash: _omittedOtpHash, ...safeTask } = task;
    const roleIsRider = isRider || ELIGIBLE_DELIVERY_ROLES.includes(user?.role);
    const isTerminal = ['DELIVERED', 'CANCELLED'].includes(safeTask.taskStatus);

    if (safeTask.driverPhone && (roleIsRider || isTerminal)) {
      safeTask.driverPhone = this._maskPhone(safeTask.driverPhone);
    }

    if (safeTask.assignedRider && safeTask.assignedRider.phoneNumber && (roleIsRider || isTerminal)) {
      safeTask.assignedRider = {
        ...safeTask.assignedRider,
        phoneNumber: this._maskPhone(safeTask.assignedRider.phoneNumber),
      };
    }

    if (safeTask.dropAddressSnapshot && typeof safeTask.dropAddressSnapshot === 'object') {
      const drop = { ...safeTask.dropAddressSnapshot };
      const rawPhone = drop.phone || drop.phoneNumber || drop.recipientPhone || drop.contactPhone || null;
      const maskedPhone = isTerminal ? null : this._maskPhone(rawPhone);
      if (roleIsRider || isTerminal) {
        if ('phone' in drop) drop.phone = maskedPhone;
        if ('phoneNumber' in drop) drop.phoneNumber = maskedPhone;
        if ('recipientPhone' in drop) drop.recipientPhone = maskedPhone;
        if ('contactPhone' in drop) drop.contactPhone = maskedPhone;
      }
      if (roleIsRider && isTerminal) {
        delete drop.addressLine1;
        delete drop.addressLine2;
        delete drop.landmark;
        delete drop.street;
      }
      drop.maskedCustomerPhone = maskedPhone;
      drop.supportContactEnabled = !isTerminal;
      safeTask.dropAddressSnapshot = drop;
    }

    if (safeTask.shipment?.vendorOrder?.customerOrder?.shippingAddressSnapshot && (roleIsRider || isTerminal)) {
      const snap = { ...safeTask.shipment.vendorOrder.customerOrder.shippingAddressSnapshot };
      const masked = isTerminal ? null : this._maskPhone(snap.phone || snap.phoneNumber || snap.recipientPhone);
      if ('phone' in snap) snap.phone = masked;
      if ('phoneNumber' in snap) snap.phoneNumber = masked;
      if ('recipientPhone' in snap) snap.recipientPhone = masked;
      if (roleIsRider && isTerminal) {
        delete snap.addressLine1;
        delete snap.addressLine2;
        delete snap.landmark;
      }
      safeTask.shipment = {
        ...safeTask.shipment,
        vendorOrder: {
          ...safeTask.shipment.vendorOrder,
          customerOrder: {
            ...safeTask.shipment.vendorOrder.customerOrder,
            shippingAddressSnapshot: snap,
          },
        },
      };
    }

    if (!safeTask.vendorOrderNumber) {
      safeTask.vendorOrderNumber = safeTask.shipment?.vendorOrder?.vendorOrderNumber || null;
    }

    return safeTask;
  }

  /**
   * What a rider needs at the shop and at the door: who to call, what to carry, and whether money is still due.
   * Shop commission and payout figures are removed from the nested order.
   */
  _riderOrderDetails(task) {
    const order = task.shipment?.vendorOrder;
    if (!order) return {};
    const { commissionRate, commissionAmount, vendorPayoutAmount, vendor, branch, items, ...riderOrder } = order;
    const isFinished = ['DELIVERED', 'CANCELLED'].includes(task.taskStatus);
    return {
      orderTotal: order.totalAmount != null ? Number(order.totalAmount) : null,
      paymentStatus: order.paymentStatus || null,
      paymentMethod: order.paymentStatus === 'PAID' ? 'PREPAID' : 'DIGITAL_POD',
      vendor: {
        name: vendor?.tradeName || branch?.name || null,
        branch: [branch?.addressLine1, branch?.addressLine2, branch?.city].filter(Boolean).join(', ') || null,
        phone: isFinished ? null : branch?.phoneNumber || null,
        latitude: branch?.latitude != null ? Number(branch.latitude) : null,
        longitude: branch?.longitude != null ? Number(branch.longitude) : null,
      },
      items: (items || []).map((item) => ({ name: item.itemTitleSnapshot, quantity: Number(item.quantity) })),
      shipment: { ...task.shipment, vendorOrder: riderOrder },
    };
  }

  async _runInTransaction(callback) {
    if (this.prisma && typeof this.prisma.$transaction === 'function') {
      return this.prisma.$transaction((tx) => callback(tx));
    }
    return callback(null);
  }

  async _assertPartnerEligible({ riderId, user = null } = {}) {
    return assertStrictPartnerKycEligibility({
      prisma: this.prisma,
      riderId,
      user,
    });
  }

  async _assertAssignedEligiblePartnerActor({ task, user = null, vendorId = null, riderId = null } = {}) {
    if (vendorId && !riderId) {
      throw new AppError(
        'Forbidden: Vendors cannot verify delivery OTP, verify delivery POD, or complete delivery tasks',
        403,
        ErrorCodes.FORBIDDEN
      );
    }
    const callerRoles = [user?.role, ...(Array.isArray(user?.roles) ? user.roles : [])].filter(Boolean);
    const hasPartnerRole = callerRoles.some((r) => ELIGIBLE_DELIVERY_ROLES.includes(r));
    if (user && !hasPartnerRole) {
      throw new AppError(
        'Forbidden: only the assigned delivery partner can verify OTP, POD, or complete delivery',
        403,
        ErrorCodes.FORBIDDEN
      );
    }
    const effectiveRiderId = riderId || (hasPartnerRole ? user?.id : null);
    if (!effectiveRiderId) {
      throw new AppError(
        'Forbidden: assigned delivery partner identity is required',
        403,
        ErrorCodes.FORBIDDEN
      );
    }
    if (!task.assignedRiderId || task.assignedRiderId !== effectiveRiderId) {
      throw new AppError(
        'Forbidden: Delivery task is not assigned to this delivery partner',
        403,
        ErrorCodes.FORBIDDEN
      );
    }
    await this._assertPartnerEligible({ riderId: effectiveRiderId, user });
    return effectiveRiderId;
  }

  async _finalizeVerifiedDelivery({ task, changedByUserId = null, reason = null }) {
    return this._runInTransaction(async (tx) => {
      await this.deliveryTaskRepo.updateDeliveryTaskStatus({
        taskId: task.id,
        newStatus: 'DELIVERED',
        description: reason || 'Delivery handover verified and completed',
        changedByUserId,
        allowVerifiedDelivered: true,
        tx,
      });

      if (task.shipmentId) {
        await this.shipmentRepo.updateShipmentStatus(task.shipmentId, 'DELIVERED', { tx });
      }

      if (task.vendorOrderId) {
        try {
          await this.orderRepo.transitionVendorOrderStatus({
            vendorOrderId: task.vendorOrderId,
            newStatus: 'DELIVERED',
            reason: reason || `Delivery verified (${task.taskNumber})`,
            changedByUserId,
            tx,
          });
        } catch (_) {
          // Order may already be DELIVERED idempotently
        }
      }

      if (this.deliveryBatchRepo) {
        await this.deliveryBatchRepo.syncBatchCompletionForTask({ taskId: task.id, tx });
      }
      if (this.partnerEarningsRepo) {
        await this.partnerEarningsRepo.recordTaskEarning({
          deliveryTaskId: task.id,
          createdByUserId: changedByUserId,
          tx,
        });
      }
    });
  }

  /**
   * 1. Create a shipment for a vendor order.
   * Scoped to vendor tenant isolation.
   */
  async createShipment({
    vendorOrderId,
    carrierCode = 'WYNKIE_FLEET',
    dimensionsLengthCm = null,
    dimensionsWidthCm = null,
    dimensionsHeightCm = null,
    packageWeightKg = null,
    parcelMetadata = null,
    user = null,
    vendorId = null,
  }) {
    const vendorOrder = await this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      include: {
        vendor: true,
        branch: true,
        customerOrder: true,
      },
    });

    if (!vendorOrder) {
      throw new AppError(`Vendor order ${vendorOrderId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    // Tenant authorization check
    if (vendorId && vendorOrder.vendorId !== vendorId) {
      throw new AppError('Forbidden: Vendor order does not belong to authorized vendor', 403, ErrorCodes.FORBIDDEN);
    }

    // Validate readiness
    const validStatuses = ['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP'];
    if (!validStatuses.includes(vendorOrder.fulfillmentStatus)) {
      throw new Error(
        `Cannot create shipment for vendor order in status ${vendorOrder.fulfillmentStatus}. Must be ACCEPTED, PREPARING, or READY_FOR_PICKUP`
      );
    }

    const adapter = getLogisticsAdapter(carrierCode);
    const shipmentNumber = `SHP-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    // Create external shipment via adapter if carrier is 3PL
    let externalShipmentId = null;
    let trackingNumber = `TRK-${carrierCode.substring(0, 4)}-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    let labelUrl = null;

    try {
      const externalResult = await adapter.createShipment({
        shipmentNumber,
        vendorOrderId,
        pickupAddress: vendorOrder.branch ? {
          addressLine1: vendorOrder.branch.addressLine1,
          city: vendorOrder.branch.city,
          postalCode: vendorOrder.branch.postalCode,
          latitude: vendorOrder.branch.latitude,
          longitude: vendorOrder.branch.longitude,
        } : null,
        dropAddress: vendorOrder.customerOrder?.shippingAddressSnapshot || null,
        packageWeightKg,
        dimensions: {
          length: dimensionsLengthCm,
          width: dimensionsWidthCm,
          height: dimensionsHeightCm,
        },
        metadata: parcelMetadata,
      });

      if (externalResult) {
        if (externalResult.externalShipmentId) externalShipmentId = externalResult.externalShipmentId;
        if (externalResult.trackingNumber) trackingNumber = externalResult.trackingNumber;
        if (externalResult.labelUrl) labelUrl = externalResult.labelUrl;
      }
    } catch (err) {
      // In sandbox/offline, fallback to high-entropy internal numbering
      trackingNumber = `TRK-${carrierCode.substring(0, 4)}-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    }

    const shipment = await this.shipmentRepo.createShipment({
      shipmentNumber,
      vendorOrderId,
      carrierCode,
      trackingNumber,
      labelUrl,
      externalShipmentId,
      status: 'PREPARED',
      packageWeightKg,
      dimensionsLengthCm,
      dimensionsWidthCm,
      dimensionsHeightCm,
      parcelMetadata,
    });

    return shipment;
  }

  /**
   * 2. Get shipment details by ID with tenant isolation.
   */
  async getShipmentById({ shipmentId, user = null, vendorId = null }) {
    const shipment = await this.shipmentRepo.getShipmentById(shipmentId);
    if (!shipment) {
      throw new AppError(`Shipment ${shipmentId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    // Tenant check
    if (vendorId && shipment.vendorOrder?.vendorId !== vendorId) {
      throw new AppError('Forbidden: Access to shipment is denied', 403, ErrorCodes.FORBIDDEN);
    }

    return shipment;
  }

  /**
   * 3. Generate or retrieve carrier shipping label URL.
   */
  async generateShipmentLabel({ shipmentId, user = null, vendorId = null }) {
    const shipment = await this.getShipmentById({ shipmentId, user, vendorId });

    if (shipment.labelUrl) {
      return {
        shipmentId: shipment.id,
        shipmentNumber: shipment.shipmentNumber,
        trackingNumber: shipment.trackingNumber,
        labelUrl: shipment.labelUrl,
        labelFormat: 'PDF',
      };
    }

    const adapter = getLogisticsAdapter(shipment.carrierCode || 'WYNKIE_FLEET');
    const labelResult = await adapter.generateLabel({
      shipmentNumber: shipment.shipmentNumber,
      externalShipmentId: shipment.externalShipmentId,
      trackingNumber: shipment.trackingNumber,
    });

    const updated = await this.shipmentRepo.setLabelUrl(shipment.id, labelResult.labelUrl);

    return {
      shipmentId: updated.id,
      shipmentNumber: updated.shipmentNumber,
      trackingNumber: updated.trackingNumber,
      labelUrl: labelResult.labelUrl,
      labelFormat: labelResult.labelFormat || 'PDF',
    };
  }

  /**
   * 4. Dispatch a delivery task for a prepared vendor order.
   * Generates secure cryptographic Delivery OTP, hashes with HMAC-SHA256,
   * assigns carrier/fleet and optional rider.
   */
  async dispatchDeliveryTask({
    vendorOrderId,
    shipmentId = null,
    deliveryType = 'STANDARD',
    providerName = 'WYNKIE_FLEET',
    assignedRiderId = null,
    user = null,
    vendorId = null,
  }) {
    const vendorOrder = await this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      include: {
        vendor: true,
        branch: true,
        customerOrder: true,
      },
    });

    if (!vendorOrder) {
      throw new AppError(`Vendor order ${vendorOrderId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (vendorId && vendorOrder.vendorId !== vendorId) {
      throw new AppError('Forbidden: Vendor order does not belong to authorized vendor', 403, ErrorCodes.FORBIDDEN);
    }

    // Require vendor order to be ready for pickup or accepted
    if (!['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP'].includes(vendorOrder.fulfillmentStatus)) {
      throw new Error(
        `Cannot dispatch delivery task for vendor order in status ${vendorOrder.fulfillmentStatus}. Must be ACCEPTED, PREPARING, or READY_FOR_PICKUP.`
      );
    }

    // Retrieve or create shipment
    let shipment;
    if (shipmentId) {
      shipment = await this.shipmentRepo.getShipmentById(shipmentId);
      if (!shipment) throw new Error(`Shipment ${shipmentId} not found`);
    } else {
      const existing = await this.shipmentRepo.getShipmentsByVendorOrderId(vendorOrderId);
      if (existing && existing.length > 0) {
        shipment = existing[0];
      } else {
        shipment = await this.createShipment({
          vendorOrderId,
          carrierCode: providerName,
          vendorId: vendorOrder.vendorId,
        });
      }
    }

    // Check if an active non-terminal task already exists for this vendor order
    const existingTasks = await this.deliveryTaskRepo.getDeliveryTasksByVendorOrderId(vendorOrderId);
    const activeTask = existingTasks.find(
      (t) => !['DELIVERED', 'CANCELLED', 'FAILED'].includes(t.taskStatus)
    );
    if (activeTask) {
      throw new AppError(
        `An active delivery task (${activeTask.taskNumber}) is already in progress for this order`,
        409,
        ErrorCodes.CONFLICT
      );
    }

    // Generate 6-digit cryptographic delivery OTP (derivable only by server holding DELIVERY_OTP_SECRET)
    const otpSecret = this._requireOtpSecret();
    const taskNumber = `TSK-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const rawOtp = deriveHandoverOtp(otpSecret, taskNumber);
    const otpHash = hashHandoverOtp(otpSecret, rawOtp);
    const otpExpiresAt = new Date(Date.now() + 24 * 3600 * 1000); // 24-hour validity
    const pickupAddressSnapshot = vendorOrder.branch
      ? {
          name: vendorOrder.branch.name,
          addressLine1: vendorOrder.branch.addressLine1,
          city: vendorOrder.branch.city,
          postalCode: vendorOrder.branch.postalCode,
          latitude: vendorOrder.branch.latitude ? Number(vendorOrder.branch.latitude) : null,
          longitude: vendorOrder.branch.longitude ? Number(vendorOrder.branch.longitude) : null,
        }
      : {};

    const dropAddressSnapshot = vendorOrder.customerOrder?.shippingAddressSnapshot || {};

    let effectiveAssignedRiderId = assignedRiderId;
    if (!effectiveAssignedRiderId && typeof this.deliveryTaskRepo?.assignRider === 'function') {
      effectiveAssignedRiderId = await this._selectEligibleOnlinePartner({
        branch: vendorOrder.branch || null,
      });
    }

    // Fail-closed strict KYC/activation precheck BEFORE task creation when rider is assigned at dispatch
    if (effectiveAssignedRiderId) {
      await this._assertPartnerEligible({ riderId: effectiveAssignedRiderId });
    }

    const task = await this.deliveryTaskRepo.createDeliveryTask({
      taskNumber,
      shipmentId: shipment.id,
      branchId: vendorOrder.branchId,
      vendorOrderId,
      providerName,
      deliveryType,
      assignedRiderId: null,
      pickupAddressSnapshot,
      dropAddressSnapshot,
      deliveryFeeCharged: vendorOrder.deliveryFeeAmount || 0,
      estimatedDeliveryAt: new Date(Date.now() + (deliveryType === 'EXPRESS' ? 45 : 90) * 60 * 1000),
      otpHash,
      otpExpiresAt,
      pickupLatitude: vendorOrder.branch?.latitude,
      pickupLongitude: vendorOrder.branch?.longitude,
      deliveryLatitude: dropAddressSnapshot.latitude || null,
      deliveryLongitude: dropAddressSnapshot.longitude || null,
    });

    const finalTask = effectiveAssignedRiderId
      ? await this.deliveryTaskRepo.assignRider({
          taskId: task.id,
          riderId: effectiveAssignedRiderId,
          assignedByUserId: user?.id,
        })
      : task;

    if (finalTask?.assignedRiderId) {
      await this._notifyAssignedPartner({
        task: finalTask,
        vendorOrder,
        actorUserId: user?.id || null,
      });
    }

    // Wire customer Delivery OTP notification via Resend EmailService if customer email is available
    const customerEmail =
      vendorOrder.customerOrder?.user?.email ||
      vendorOrder.customerOrder?.shippingAddressSnapshot?.email ||
      null;

    if (customerEmail && this.emailService && typeof this.emailService.sendDeliveryOtpEmail === 'function') {
      try {
        await this.emailService.sendDeliveryOtpEmail({
          to: customerEmail,
          orderNumber: vendorOrder.customerOrder?.orderNumber || vendorOrder.vendorOrderNumber,
          otp: rawOtp,
          taskNumber,
          branchName: vendorOrder.branch?.name,
        });
      } catch (_) {
        // Non-blocking in sandbox / offline
      }
    }

    return {
      deliveryTask: this._sanitizeTaskForActor(finalTask, { user }),
      shipment,
      // The plain OTP is returned strictly to the caller for sending to the customer (SMS/email)
      customerDeliveryOtp: rawOtp,
      otpExpiresAt,
    };
  }

  /**
   * 4b. List delivery tasks for assigned rider or platform managers.
   */
  async listDeliveryTasks({ riderId = null, vendorId = null, status = null, user = null, limit = 50, offset = 0 } = {}) {
    const isRider = ELIGIBLE_DELIVERY_ROLES.includes(user?.role);
    // Riders can ONLY view their own assigned tasks
    const effectiveRiderId = isRider ? user.id : riderId;
    const tasks = await this.deliveryTaskRepo.listDeliveryTasks({
      riderId: effectiveRiderId,
      status,
      limit,
      offset,
    });

    const scopedTasks = vendorId
      ? tasks.filter((t) => (t.shipment?.vendorOrder?.vendorId || t.branch?.vendorId) === vendorId)
      : tasks;

    return scopedTasks.map((task) => {
      const isVendorReady =
        task.shipment?.vendorOrder?.fulfillmentStatus === 'READY_FOR_PICKUP' ||
        ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(task.taskStatus);

      const safeTask = this._sanitizeTaskForActor(task, { user, isRider });
      return {
        ...safeTask,
        ...(isRider ? this._riderOrderDetails(safeTask) : {}),
        isReadyForPickup: isVendorReady,
        pickupInstructions: isVendorReady
          ? safeTask.pickupAddressSnapshot?.instructions || 'Proceed to designated vendor pickup counter'
          : 'Awaiting vendor packaging completion. Package is not ready for pickup.',
      };
    });
  }

  /**
   * 4c. Generate Dynamic POD QR code for cash-free doorstep payment.
   */
  async generateTaskPodQr({ taskId, user = null, vendorId = null, riderId = null, forceRefresh = false } = {}) {
    const task = await this.deliveryTaskRepo.getDeliveryTaskById(taskId);
    if (!task) {
      throw new AppError(`Delivery task ${taskId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const effectiveRiderId = await this._assertAssignedEligiblePartnerActor({
      task,
      user,
      vendorId,
      riderId,
    });

    if (!task.vendorOrderId) {
      throw new Error('Task has no associated vendor order for payment');
    }

    const PaymentService = require('../modules/payments/payment.service');
    const paymentService = new PaymentService();

    return paymentService.generatePodQrForSuborder({
      suborderId: task.vendorOrderId,
      userId: effectiveRiderId,
      forceRefresh,
    });
  }

  /**
   * 4c-ii. Verify dynamic POD QR payment status from server/gateway before completing handover.
   */
  async verifyTaskPodPayment({
    taskId,
    qrCodeId = null,
    user = null,
    vendorId = null,
    riderId = null,
    mockProviderConfirmation = null,
  } = {}) {
    const task = await this.deliveryTaskRepo.getDeliveryTaskById(taskId);
    if (!task) {
      throw new AppError(`Delivery task ${taskId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const effectiveRiderId = await this._assertAssignedEligiblePartnerActor({
      task,
      user,
      vendorId,
      riderId,
    });

    if (['CANCELLED', 'FAILED'].includes(task.taskStatus)) {
      throw new AppError(`Cannot verify Digital POD for task in terminal state ${task.taskStatus}`, 409, ErrorCodes.CONFLICT);
    }

    if (!task.isOtpVerified) {
      throw new AppError('Delivery OTP must be verified before Digital POD completion', 409, ErrorCodes.CONFLICT);
    }

    if (!task.vendorOrderId) {
      throw new AppError('Task has no associated vendor order for payment verification', 400, ErrorCodes.BAD_REQUEST);
    }

    const PaymentService = require('../modules/payments/payment.service');
    const paymentService = new PaymentService();
    const podResult = await paymentService.verifyPodPayment({
      suborderId: task.vendorOrderId,
      qrCodeId,
      mockProviderConfirmation: process.env.NODE_ENV === 'test' ? mockProviderConfirmation : null,
    });

    if (!podResult.isPaid) {
      return {
        ...podResult,
        isDelivered: false,
        pendingPayment: true,
        taskStatus: task.taskStatus,
      };
    }

    if (task.taskStatus !== 'DELIVERED') {
      await this._finalizeVerifiedDelivery({
        task,
        changedByUserId: effectiveRiderId,
        reason: `Digital POD payment verified & handover complete (${task.taskNumber})`,
      });
    }

    return {
      ...podResult,
      success: true,
      isDelivered: true,
      pendingPayment: false,
      taskStatus: 'DELIVERED',
    };
  }

  /**
   * 4c-iii. Explicit verified completion endpoint for delivery handover (assigned partner only).
   */
  async completeTaskDelivery({ taskId, user = null, vendorId = null, riderId = null } = {}) {
    const task = await this.deliveryTaskRepo.getDeliveryTaskById(taskId);
    if (!task) {
      throw new AppError(`Delivery task ${taskId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const effectiveRiderId = await this._assertAssignedEligiblePartnerActor({
      task,
      user,
      vendorId,
      riderId,
    });

    if (['CANCELLED', 'FAILED'].includes(task.taskStatus)) {
      throw new AppError(`Cannot complete delivery task in state ${task.taskStatus}`, 409, ErrorCodes.CONFLICT);
    }

    if (!task.isOtpVerified) {
      throw new AppError(
        'Cannot complete delivery: Customer OTP verification is required first',
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    const vendorOrder = task.vendorOrderId
      ? await this.prisma.vendorOrder.findUnique({
          where: { id: task.vendorOrderId },
          include: {
            customerOrder: {
              include: { checkoutSession: true },
            },
          },
        })
      : null;

    const paymentMethod = vendorOrder?.customerOrder?.checkoutSession?.paymentMethod;
    const isPodUnpaid =
      Boolean(vendorOrder) &&
      (paymentMethod === 'DIGITAL_POD' || paymentMethod === 'POD' || vendorOrder.paymentStatus !== 'PAID') &&
      vendorOrder.paymentStatus !== 'PAID';

    if (isPodUnpaid) {
      throw new AppError(
        'Cannot complete delivery: Digital POD payment has not yet been confirmed by gateway',
        409,
        ErrorCodes.CONFLICT
      );
    }

    if (task.taskStatus !== 'DELIVERED') {
      await this._finalizeVerifiedDelivery({
        task,
        changedByUserId: user?.id || riderId || null,
        reason: `Delivery verified and completed (${task.taskNumber})`,
      });
    }

    return {
      success: true,
      taskId: task.id,
      taskStatus: 'DELIVERED',
      isDelivered: true,
      pendingPayment: false,
      message: 'Delivery completed successfully.',
    };
  }

  /**
   * 4d. Update rider online/offline availability, short-lived presence heartbeat (180s),
   * and ephemeral GPS location (120s). Clears presence/location when offline.
   */
  async updateRiderAvailability({ riderId, isOnline, latitude = null, longitude = null, user = null }) {
    await this._assertPartnerEligible({ riderId, user });
    const cfg = getSmartDispatchConfig();
    const nowIso = new Date().toISOString();
    const online = Boolean(isOnline);
    const hasCoords = latitude !== null && latitude !== undefined && longitude !== null && longitude !== undefined;
    const key = `rider:availability:${riderId}`;
    const presenceKey = `rider:presence:${riderId}`;
    const locationKey = `rider:location:${riderId}`;

    const payload = {
      riderId,
      isOnline: online,
      latitude: online && hasCoords ? Number(latitude) : null,
      longitude: online && hasCoords ? Number(longitude) : null,
      presenceTtlSeconds: cfg.presenceTtlSeconds,
      gpsFreshnessSeconds: cfg.gpsFreshnessSeconds,
      updatedAt: nowIso,
    };

    if (this.prisma?.deliveryPartnerProfile?.updateMany) {
      try {
        await this.prisma.deliveryPartnerProfile.updateMany({
          where: { userId: riderId },
          data: { isAvailable: online },
        });
      } catch (_) {}
    }

    if (online) {
      if (!this.redis?.isAvailable?.()) {
        throw new AppError(
          'Live dispatch presence store (Redis) is currently unavailable. Cannot mark partner ONLINE.',
          503,
          ErrorCodes.SERVICE_UNAVAILABLE
        );
      }
      try {
        await this.redis.set(key, JSON.stringify(payload), cfg.presenceTtlSeconds);
        await this.redis.set(
          presenceKey,
          JSON.stringify({ riderId, isOnline: true, heartbeatAt: nowIso }),
          cfg.presenceTtlSeconds
        );
        if (hasCoords) {
          await this.redis.set(
            locationKey,
            JSON.stringify({ riderId, latitude: Number(latitude), longitude: Number(longitude), capturedAt: nowIso }),
            cfg.gpsFreshnessSeconds
          );
        }
      } catch (err) {
        throw new AppError(
          `Failed to persist partner ONLINE presence in Redis: ${err.message}`,
          503,
          ErrorCodes.SERVICE_UNAVAILABLE
        );
      }
      return payload;
    }

    if (this.redis?.isAvailable?.()) {
      try {
        await this.redis.del(key, presenceKey, locationKey, `rider:location:throttle:${riderId}`);
      } catch (_) {}
    }
    return payload;
  }

  /**
   * 4d-ii. Record authenticated partner foreground GPS ping with accuracy,
   * freshness, and throttling checks.
   */
  async updateRiderLocation({
    riderId,
    latitude,
    longitude,
    accuracyMeters = null,
    heading = null,
    speedKmh = null,
    capturedAt = null,
    user = null,
    bypassThrottle = false,
  }) {
    await this._assertPartnerEligible({ riderId, user });
    if (!isValidLatLng(latitude, longitude)) {
      throw new AppError('Valid latitude and longitude are required', 422, ErrorCodes.VALIDATION_ERROR);
    }
    if (accuracyMeters !== null && accuracyMeters !== undefined && Number(accuracyMeters) > 500) {
      throw new AppError('GPS accuracy is too coarse (> 500m) for live dispatch telemetry', 422, ErrorCodes.VALIDATION_ERROR);
    }

    const cfg = getSmartDispatchConfig();
    const nowMs = Date.now();
    const capturedMs = capturedAt ? new Date(capturedAt).getTime() : nowMs;
    if (!Number.isFinite(capturedMs)) {
      throw new AppError('Invalid capturedAt timestamp', 422, ErrorCodes.VALIDATION_ERROR);
    }
    if (capturedMs > nowMs + 30000) {
      throw new AppError('Location timestamp cannot be in the future', 422, ErrorCodes.VALIDATION_ERROR);
    }
    const ageSeconds = Math.max(0, Math.round((nowMs - capturedMs) / 1000));
    if (ageSeconds > cfg.gpsFreshnessSeconds) {
      throw new AppError(
        `Stale GPS location rejected (age ${ageSeconds}s exceeds ${cfg.gpsFreshnessSeconds}s limit)`,
        422,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const throttleKey = `rider:location:throttle:${riderId}`;
    const locationKey = `rider:location:${riderId}`;
    const presenceKey = `rider:presence:${riderId}`;
    const nowIso = new Date(nowMs).toISOString();
    const capturedIso = new Date(capturedMs).toISOString();

    if (!this.redis?.isAvailable?.()) {
      throw new AppError(
        'Live GPS telemetry store (Redis) is currently unavailable. Location was not persisted.',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    if (!bypassThrottle) {
      const throttled = await this.redis.get(throttleKey).catch(() => null);
      if (throttled) {
        const prevRaw = await this.redis.get(locationKey).catch(() => null);
        let prev = null;
        try { prev = prevRaw ? JSON.parse(prevRaw) : null; } catch (_) {}
        const movedKm = prev && isValidLatLng(prev.latitude, prev.longitude)
          ? haversineDistanceKm(prev.latitude, prev.longitude, Number(latitude), Number(longitude))
          : 1;
        if (movedKm < 0.1) {
          return {
            riderId,
            accepted: true,
            throttled: true,
            capturedAt: capturedIso,
            gpsFreshnessSeconds: cfg.gpsFreshnessSeconds,
          };
        }
      }
    }

    const locationPayload = {
      riderId,
      latitude: Number(latitude),
      longitude: Number(longitude),
      accuracyMeters: accuracyMeters != null ? Number(accuracyMeters) : null,
      heading: heading != null ? Number(heading) : null,
      speedKmh: speedKmh != null ? Number(speedKmh) : null,
      capturedAt: capturedIso,
      source: 'BROWSER_FOREGROUND',
      updatedAt: nowIso,
    };
    try {
      await this.redis.set(locationKey, JSON.stringify(locationPayload), cfg.gpsFreshnessSeconds);
      await this.redis.set(
        presenceKey,
        JSON.stringify({ riderId, isOnline: true, heartbeatAt: nowIso }),
        cfg.presenceTtlSeconds
      );
      await this.redis.set(throttleKey, '1', 8);
    } catch (err) {
      throw new AppError(
        `Failed to persist GPS telemetry in Redis: ${err.message}`,
        503,
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    return {
      ...locationPayload,
      accepted: true,
      throttled: false,
      presenceTtlSeconds: cfg.presenceTtlSeconds,
      gpsFreshnessSeconds: cfg.gpsFreshnessSeconds,
    };
  }

  /**
   * 4d-iii. Compute operational OSRM road route & ETA for an authorized task actor.
   */
  async getTaskRoute({ taskId, user = null, vendorId = null, riderId = null } = {}) {
    const task = await this.deliveryTaskRepo.getDeliveryTaskById(taskId);
    if (!task) {
      throw new AppError(`Delivery task ${taskId} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    if (vendorId && task.shipment?.vendorOrder?.vendorId !== vendorId) {
      throw new AppError('Forbidden: Delivery task does not belong to authorized vendor', 403, ErrorCodes.FORBIDDEN);
    }
    if (riderId && task.assignedRiderId !== riderId) {
      throw new AppError('Forbidden: Delivery task is not assigned to this partner', 403, ErrorCodes.FORBIDDEN);
    }

    const pickup = {
      latitude: Number(task.pickupLatitude ?? task.branch?.latitude),
      longitude: Number(task.pickupLongitude ?? task.branch?.longitude),
    };
    const drop = {
      latitude: Number(task.deliveryLatitude),
      longitude: Number(task.deliveryLongitude),
    };
    if (!isValidLatLng(pickup.latitude, pickup.longitude) || !isValidLatLng(drop.latitude, drop.longitude)) {
      throw new AppError('Task is missing valid pickup or drop-off coordinates', 422, ErrorCodes.VALIDATION_ERROR);
    }

    let origin = pickup;
    let originSource = 'PICKUP_BRANCH';
    if (task.assignedRiderId && this.redis?.isAvailable?.()) {
      const rawLoc = await this.redis.get(`rider:location:${task.assignedRiderId}`).catch(() => null);
      if (rawLoc) {
        try {
          const loc = JSON.parse(rawLoc);
          const ageSec = loc?.capturedAt ? (Date.now() - new Date(loc.capturedAt).getTime()) / 1000 : Infinity;
          if (isValidLatLng(loc?.latitude, loc?.longitude) && ageSec <= getSmartDispatchConfig().gpsFreshnessSeconds) {
            origin = { latitude: Number(loc.latitude), longitude: Number(loc.longitude) };
            originSource = 'LIVE_PARTNER_GPS';
          }
        } catch (_) {}
      }
    }

    const waypoints =
      originSource === 'LIVE_PARTNER_GPS' && ['ASSIGNED', 'ACCEPTED', 'AT_PICKUP'].includes(task.taskStatus)
        ? [origin, pickup, drop]
        : [origin, drop];

    const provider = this.routingProvider || createRoutingProvider();
    const route = await provider.getRoute(waypoints);
    return {
      taskId: task.id,
      taskNumber: task.taskNumber,
      originSource,
      routingProvider: route.provider,
      routingProfile: route.profile,
      isRoadEstimate: true,
      distanceMeters: route.distanceMeters,
      durationSeconds: route.durationSeconds,
      etaMinutes: Math.max(1, Math.round(route.durationSeconds / 60)),
      estimatedArrivalAt: new Date(Date.now() + route.durationSeconds * 1000).toISOString(),
      legs: route.legs,
      geometry: route.geometry,
      waypoints,
    };
  }

  /**
   * 4e. Query rider online/offline availability status.
   */
  async getRiderAvailability({ riderId, user = null }) {
    await this._assertPartnerEligible({ riderId, user });
    const key = `rider:availability:${riderId}`;
    try {
      if (this.redis?.isAvailable?.()) {
        const raw = await this.redis.get(key);
        if (raw) return JSON.parse(raw);
      }
    } catch (_) {}
    return {
      riderId,
      isOnline: false,
      redisUnavailable: !this.redis?.isAvailable?.(),
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * 5. Get delivery task details by ID with role-based scoping and vendor readiness gating.
   */
  async getDeliveryTaskById({ taskId, user = null, vendorId = null, riderId = null }) {
    const task = await this.deliveryTaskRepo.getDeliveryTaskById(taskId);
    if (!task) {
      throw new AppError(`Delivery task ${taskId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    // Role-based visibility check
    if (vendorId && task.shipment?.vendorOrder?.vendorId !== vendorId) {
      throw new AppError('Forbidden: Delivery task does not belong to authorized vendor', 403, ErrorCodes.FORBIDDEN);
    }
    if (riderId && task.assignedRiderId !== riderId) {
      throw new AppError('Forbidden: Delivery task is not assigned to this rider', 403, ErrorCodes.FORBIDDEN);
    }

    // Vendor readiness check: If vendor order is not READY_FOR_PICKUP, pickup instructions remain locked
    const isVendorReady =
      task.shipment?.vendorOrder?.fulfillmentStatus === 'READY_FOR_PICKUP' ||
      ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(task.taskStatus);

    const safeTask = this._sanitizeTaskForActor(task, {
      user,
      isRider: Boolean(riderId || ELIGIBLE_DELIVERY_ROLES.includes(user?.role)),
    });

    return {
      ...safeTask,
      ...(riderId || ELIGIBLE_DELIVERY_ROLES.includes(user?.role) ? this._riderOrderDetails(safeTask) : {}),
      isReadyForPickup: isVendorReady,
      pickupInstructions: isVendorReady
        ? safeTask.pickupAddressSnapshot?.instructions || 'Proceed to designated vendor pickup counter'
        : 'Awaiting vendor packaging completion. Package is not ready for pickup.',
    };
  }

  /**
   * 6. Assign or reassign rider to a delivery task.
   */
  async _selectEligibleOnlinePartner({ branch = null } = {}) {
    if (!this.prisma?.deliveryPartnerProfile?.findMany) return null;
    try {
      const profiles = await this.prisma.deliveryPartnerProfile.findMany({
        where: {
          activationStatus: 'ACTIVE',
          isAvailable: true,
          identityKycVerified: true,
          vehicleKycVerified: true,
          bankKycVerified: true,
          documentsVerified: true,
          backgroundVerified: true,
          trainingCompleted: true,
          agreementSigned: true,
        },
        include: {
          primaryDistrict: { select: { id: true, districtCode: true } },
          user: { select: { id: true, isActive: true, isSuspended: true } },
        },
        take: 25,
      });

      const activeCandidates = profiles.filter(
        (p) => p.user && p.user.isActive !== false && p.user.isSuspended !== true
      );
      if (activeCandidates.length === 0) return null;

      const branchDistrictCode = branch?.districtJurisdictionCode || null;
      const ordered = [
        ...activeCandidates.filter(
          (p) => branchDistrictCode && p.primaryDistrict?.districtCode === branchDistrictCode
        ),
        ...activeCandidates.filter(
          (p) => !branchDistrictCode || p.primaryDistrict?.districtCode !== branchDistrictCode
        ),
      ];

      for (const candidate of ordered) {
        if (this.prisma?.deliveryTask?.count) {
          const activeCount = await this.prisma.deliveryTask.count({
            where: {
              assignedRiderId: candidate.userId,
              taskStatus: { notIn: ['DELIVERED', 'CANCELLED', 'FAILED', 'RETURNED_TO_BRANCH'] },
            },
          });
          if (activeCount >= 5) continue;
        }
        return candidate.userId;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  async _notifyAssignedPartner({ task, vendorOrder = null, actorUserId = null } = {}) {
    if (!task?.assignedRiderId || !this.prisma?.userNotification?.create) return;
    try {
      const storeName =
        vendorOrder?.vendor?.tradeName ||
        vendorOrder?.branch?.name ||
        task.pickupAddressSnapshot?.name ||
        'WYNKIE Store';
      await this.prisma.userNotification.create({
        data: {
          recipientUserId: task.assignedRiderId,
          actorUserId,
          vendorId: vendorOrder?.vendorId || null,
          notificationType: 'DELIVERY_ASSIGNMENT',
          title: `New Delivery Task: ${task.taskNumber}`,
          body: `Pickup from ${storeName}${vendorOrder?.vendorOrderNumber ? ` (Order #${vendorOrder.vendorOrderNumber})` : ''}.`,
          referenceType: 'DELIVERY_TASK',
          referenceId: task.id,
          actionUrl: 'https://partner.wynkie.in',
          isRead: false,
        },
      });
    } catch (_) {}
  }

  async assignRiderToTask({ taskId, riderId, assignedByUserId = null, vendorId = null }) {
    if (vendorId) {
      const task = await this.deliveryTaskRepo.getDeliveryTaskById(taskId);
      if (!task) {
        throw new AppError(`Delivery task ${taskId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      const taskVendorId = task.shipment?.vendorOrder?.vendorId || task.branch?.vendorId || null;
      if (taskVendorId !== vendorId) {
        throw new AppError('Unauthorized: Delivery task belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
      }
    }
    const updated = await this.deliveryTaskRepo.assignRider({
      taskId,
      riderId,
      assignedByUserId,
    });
    await this._notifyAssignedPartner({
      task: updated,
      actorUserId: assignedByUserId,
    });
    return updated;
  }

  /**
   * 7. Update delivery task status with state machine checks.
   * Requires vendor readiness before rider pickup can proceed.
   */
  async updateDeliveryTaskStatus({
    taskId,
    newStatus,
    latitude = null,
    longitude = null,
    accuracyMeters = null,
    description = null,
    failureReason = null,
    exceptionDetails = null,
    changedByUserId = null,
    vendorId = null,
    riderId = null,
    _internalVerifiedTransition = false,
  }) {
    if (['DELIVERED', 'HANDOVER_VERIFIED_PAYMENT_PENDING'].includes(newStatus) && !_internalVerifiedTransition) {
      throw new AppError(
        `Direct transition to ${newStatus} is forbidden. Complete delivery via OTP verification and POD settlement.`,
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    if (vendorId || riderId || newStatus === 'PICKED_UP') {
      const currentTask = await this.deliveryTaskRepo.getDeliveryTaskById(taskId);
      if (!currentTask) {
        throw new AppError(`Delivery task ${taskId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      const taskVendorId = currentTask.shipment?.vendorOrder?.vendorId || currentTask.branch?.vendorId || null;
      if (vendorId && taskVendorId !== vendorId) {
        throw new AppError('Forbidden: Delivery task does not belong to authorized vendor', 403, ErrorCodes.FORBIDDEN);
      }
      if (riderId && currentTask.assignedRiderId !== riderId) {
        throw new AppError('Forbidden: Delivery task is not assigned to this rider', 403, ErrorCodes.FORBIDDEN);
      }
      // Vendor readiness invariant: rider cannot mark PICKED_UP until vendor marks READY_FOR_PICKUP
      if (newStatus === 'PICKED_UP' && currentTask?.vendorOrderId) {
        const vo = await this.prisma.vendorOrder.findUnique({
          where: { id: currentTask.vendorOrderId },
        });
        if (vo && vo.fulfillmentStatus !== 'READY_FOR_PICKUP') {
          throw new Error(
            `Cannot pick up package: Vendor has not marked the order as READY_FOR_PICKUP (current status: ${vo.fulfillmentStatus})`
          );
        }
      }
    }

    const result = await this.deliveryTaskRepo.updateDeliveryTaskStatus({
      taskId,
      newStatus,
      latitude,
      longitude,
      accuracyMeters,
      description,
      failureReason,
      exceptionDetails,
      changedByUserId,
      allowVerifiedDelivered: Boolean(_internalVerifiedTransition),
    });

    const task = result.task;

    // Coordinate with vendor order and shipment
    if (task.vendorOrderId) {
      if (newStatus === 'PICKED_UP' || newStatus === 'IN_TRANSIT' || newStatus === 'OUT_FOR_DELIVERY') {
        try {
          await this.orderRepo.transitionVendorOrderStatus({
            vendorOrderId: task.vendorOrderId,
            newStatus: 'IN_TRANSIT',
            reason: `Delivery task in progress (${newStatus})`,
            changedByUserId,
          });
        } catch (_) {
          // Status might already be IN_TRANSIT
        }
      }
    }

    if (task.shipmentId) {
      if (['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(newStatus)) {
        await this.shipmentRepo.updateShipmentStatus(task.shipmentId, 'IN_TRANSIT');
      }
    }

    return result;
  }

  /**
   * 8. Verify delivery OTP at doorstep handover.
   * Enforces that package must be OUT_FOR_DELIVERY (or IN_TRANSIT) at customer location.
   * Enforces Redis rate limiting (max 5 attempts, fail-closed in production).
   * Checks Digital POD independence: If order is Digital POD, requires BOTH OTP
   * verification AND dynamic UPI QR payment before moving to DELIVERED.
   * If prepaid, transitions to DELIVERED and stamps UTC returnDeadlineAt.
   */
  async verifyDeliveryOtp({ taskId, otp, verifiedByUserId = null, user = null, vendorId = null, riderId = null }) {
    if (!otp || typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim())) {
      throw new AppError('Delivery OTP must be a 6-digit numeric string', 400, ErrorCodes.BAD_REQUEST);
    }

    const otpSecret = this._requireOtpSecret();

    if (this._otpVerificationLocks.has(taskId)) {
      throw new AppError('Delivery OTP verification already in progress for this task', 409, ErrorCodes.CONFLICT);
    }
    this._otpVerificationLocks.add(taskId);

    const lockKey = `delivery:otp:lock:${taskId}`;
    let redisLockAcquired = false;
    let redisClient = null;

    try {
      try {
        if (this.redis && typeof this.redis.isAvailable === 'function' && this.redis.isAvailable()) {
          redisClient = this.redis.getClient();
          if (redisClient && typeof redisClient.set === 'function') {
            const acquired = await redisClient.set(lockKey, 'locked', 'PX', 5000, 'NX');
            if (!acquired) {
              throw new AppError('Delivery OTP verification already in progress', 409, ErrorCodes.CONFLICT);
            }
            redisLockAcquired = true;
          }
        }
      } catch (lockErr) {
        if (lockErr instanceof AppError) throw lockErr;
      }

      const task = await this.deliveryTaskRepo.getDeliveryTaskById(taskId);
      if (!task) {
        throw new AppError(`Delivery task ${taskId} not found`, 404, ErrorCodes.NOT_FOUND);
      }

      const effectiveRiderId = await this._assertAssignedEligiblePartnerActor({
        task,
        user,
        vendorId,
        riderId,
      });
      verifiedByUserId = verifiedByUserId || effectiveRiderId;

      // Direct status skipping protection: Handover OTP verification requires package to be in delivery transit
      const validOtpStates = ['OUT_FOR_DELIVERY', 'IN_TRANSIT'];
      if (!validOtpStates.includes(task.taskStatus)) {
        throw new Error(
          `Cannot verify delivery OTP: Package must be OUT_FOR_DELIVERY before completing doorstep handover (current status: ${task.taskStatus})`
        );
      }

      if (task.isOtpVerified) {
        throw new AppError('Delivery OTP has already been verified for this task', 409, ErrorCodes.CONFLICT);
      }

      // Rate limiting via Redis
      const redisKey = `delivery:otp:attempts:${taskId}`;
      const maxAttempts = 5;

      let attemptsCount = task.otpAttempts;

      try {
        if (this.redis && typeof this.redis.isAvailable === 'function' && this.redis.isAvailable()) {
          const client = this.redis.getClient();
          if (client) {
            attemptsCount = await client.incr(redisKey);
            if (attemptsCount === 1) {
              await client.expire(redisKey, 3600); // 1 hour TTL
            }
          }
        } else if (process.env.NODE_ENV === 'production') {
          throw new Error('Security protection unavailable: rate limiting service offline');
        }
      } catch (redisErr) {
        if (process.env.NODE_ENV === 'production') {
          throw new Error('Security protection unavailable: rate limiting service offline');
        }
      }

      if (attemptsCount > maxAttempts) {
        throw new Error(`Max OTP verification attempts (${maxAttempts}) exceeded for task ${taskId}. OTP locked.`);
      }

      // Verify hash constant-time
      const verifyResult = await this.deliveryTaskRepo.verifyOtp({
        taskId,
        enteredOtp: otp,
        secretKey: otpSecret,
        maxAttempts,
      });

      if (!verifyResult.success) {
        return verifyResult;
      }

      // OTP verified successfully!
      // Check if parent order is Digital POD or prepaid
      const vendorOrder = task.vendorOrderId
        ? await this.prisma.vendorOrder.findUnique({
            where: { id: task.vendorOrderId },
            include: {
              customerOrder: {
                include: { checkoutSession: true },
              },
            },
          })
        : null;

      const isPod =
        vendorOrder?.customerOrder?.checkoutSession?.paymentMethod === 'DIGITAL_POD' ||
        vendorOrder?.customerOrder?.checkoutSession?.paymentMethod === 'POD' ||
        (vendorOrder && vendorOrder.paymentStatus !== 'PAID');

      // If it is Digital POD and payment is NOT yet paid
      if (isPod && vendorOrder && vendorOrder.paymentStatus !== 'PAID') {
        await this._runInTransaction(async (tx) => {
          await this.deliveryTaskRepo.updateDeliveryTaskStatus({
            taskId,
            newStatus: 'HANDOVER_VERIFIED_PAYMENT_PENDING',
            description: 'Physical handover OTP verified; awaiting dynamic UPI QR payment capture',
            changedByUserId: verifiedByUserId,
            allowVerifiedDelivered: true,
            tx,
          });
        });

        return {
          success: true,
          isDelivered: false,
          pendingPayment: true,
          message: 'Delivery OTP verified successfully. Awaiting Digital POD payment confirmation to complete delivery.',
        };
      }

      // If Prepaid or already Paid, atomically transition DeliveryTask + Shipment + VendorOrder to DELIVERED
      await this._finalizeVerifiedDelivery({
        task,
        changedByUserId: verifiedByUserId,
        reason: `Delivery verified via customer OTP (${task.taskNumber})`,
      });

      return {
        success: true,
        isDelivered: true,
        pendingPayment: false,
        message: 'Delivery OTP verified successfully and order marked DELIVERED.',
      };
    } finally {
      this._otpVerificationLocks.delete(taskId);
      if (redisLockAcquired && redisClient && typeof redisClient.del === 'function') {
        try {
          await redisClient.del(lockKey);
        } catch (_) {}
      }
    }
  }

  /**
   * 9. Public tracking inquiry omitting private customer address and rider phone.
   */
  async getPublicTracking({ trackingNumber }) {
    if (!trackingNumber) {
      throw new Error('Tracking number is required');
    }

    const shipment = await this.shipmentRepo.getShipmentByTrackingNumber(trackingNumber);
    if (!shipment) {
      throw new Error(`Shipment with tracking number ${trackingNumber} not found`);
    }

    const task = shipment.deliveryTasks?.[0];
    const dropSnapshot = task?.dropAddressSnapshot || {};
    const pickupSnapshot = task?.pickupAddressSnapshot || {};
    const cfg = getSmartDispatchConfig();
    const taskStatus = task?.taskStatus || shipment.status;
    const isActiveTransit = ['ACCEPTED', 'AT_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(taskStatus);

    const progressByStatus = {
      PENDING: 10,
      ASSIGNED: 25,
      ACCEPTED: 35,
      AT_PICKUP: 45,
      PICKED_UP: 60,
      IN_TRANSIT: 75,
      OUT_FOR_DELIVERY: 88,
      HANDOVER_VERIFIED_PAYMENT_PENDING: 95,
      DELIVERED: 100,
    };

    let gpsStatus = 'UNAVAILABLE';
    let lastUpdatedAt = null;
    let coarsePartnerArea = null;
    let etaMinutes = null;
    let etaSource = 'SCHEDULED_FALLBACK';
    let etaComputedAt = null;
    let estimatedDeliveryAt = task?.estimatedDeliveryAt || null;

    if (task?.assignedRiderId && isActiveTransit && this.redis?.isAvailable?.()) {
      const etaCacheKey = `delivery:task:eta:${task.id}`;
      const [rawPresence, rawLocation, rawEtaCache] = await Promise.all([
        this.redis.get(`rider:presence:${task.assignedRiderId}`).catch(() => null),
        this.redis.get(`rider:location:${task.assignedRiderId}`).catch(() => null),
        this.redis.get(etaCacheKey).catch(() => null),
      ]);
      let presence = null;
      let loc = null;
      let cachedEta = null;
      try { if (rawPresence) presence = JSON.parse(rawPresence); } catch (_) {}
      try { if (rawLocation) loc = JSON.parse(rawLocation); } catch (_) {}
      try { if (rawEtaCache) cachedEta = JSON.parse(rawEtaCache); } catch (_) {}
      if (!presence?.isOnline) {
        gpsStatus = 'OFFLINE';
      } else if (loc && isValidLatLng(loc.latitude, loc.longitude) && loc.capturedAt) {
        const ageSec = Math.max(0, Math.round((Date.now() - new Date(loc.capturedAt).getTime()) / 1000));
        lastUpdatedAt = loc.capturedAt;
        if (ageSec <= cfg.gpsFreshnessSeconds) {
          gpsStatus = 'LIVE';
          // Privacy-safe coarse neighborhood projection (~1.1 km) — never expose exact partner GPS publicly
          coarsePartnerArea = {
            approximateLatitude: Math.round(Number(loc.latitude) * 100) / 100,
            approximateLongitude: Math.round(Number(loc.longitude) * 100) / 100,
            precisionMeters: 1100,
          };

          // Reuse cached per-task OSRM ETA (30s debounce) so repeated customer polls don't spam OSRM
          if (cachedEta && Number.isFinite(cachedEta.etaMinutes) && cachedEta.etaComputedAt) {
            etaMinutes = cachedEta.etaMinutes;
            estimatedDeliveryAt = cachedEta.estimatedDeliveryAt;
            etaSource = cachedEta.etaSource;
            etaComputedAt = cachedEta.etaComputedAt;
          } else {
            // Compute OSRM ETA only if a routing provider is configured (never substitute straight-line as road ETA)
            const dropLat = Number(task.deliveryLatitude);
            const dropLng = Number(task.deliveryLongitude);
            if ((this.routingProvider || cfg.osrmBaseUrl) && isValidLatLng(dropLat, dropLng)) {
              try {
                const provider = this.routingProvider || createRoutingProvider();
                const route = await provider.getRoute([
                  { latitude: Number(loc.latitude), longitude: Number(loc.longitude) },
                  { latitude: dropLat, longitude: dropLng },
                ]);
                etaMinutes = Math.max(1, Math.round(route.durationSeconds / 60));
                estimatedDeliveryAt = new Date(Date.now() + route.durationSeconds * 1000).toISOString();
                etaSource = provider.name.toUpperCase();
                etaComputedAt = new Date().toISOString();
                await this.redis.set(
                  etaCacheKey,
                  JSON.stringify({ etaMinutes, estimatedDeliveryAt, etaSource, etaComputedAt }),
                  30
                ).catch(() => {});
              } catch (_) {
                etaSource = 'ROUTING_UNAVAILABLE';
              }
            }
          }
        } else {
          gpsStatus = 'STALE';
        }
      }
    } else if (!isActiveTransit && taskStatus === 'DELIVERED') {
      gpsStatus = 'COMPLETED';
    }

    const rawRiderName = task?.driverName || task?.assignedRider?.displayName || null;
    const partnerFirstName = rawRiderName ? String(rawRiderName).trim().split(/\s+/)[0] : null;

    return {
      trackingNumber: shipment.trackingNumber,
      carrierCode: shipment.carrierCode,
      status: shipment.status,
      taskStatus,
      deliveryType: task?.deliveryType || 'STANDARD',
      routeProgressPercent: progressByStatus[taskStatus] ?? 20,
      estimatedDeliveryAt,
      etaMinutes,
      etaSource,
      etaComputedAt,
      dispatchedAt: shipment.dispatchedAt || shipment.createdAt,
      deliveredAt: shipment.deliveredAt || null,
      liveTelemetry: {
        gpsStatus,
        lastUpdatedAt,
        coarsePartnerArea,
        partnerFirstName,
      },
      pickupArea: {
        city: pickupSnapshot.city || null,
      },
      destination: {
        city: dropSnapshot.city || 'Dest City',
        postalCode: dropSnapshot.postalCode || 'XXXXXX',
      },
      events: (task?.trackingEvents || []).map((e) => ({
        status: e.status,
        eventType: e.eventType,
        description: e.description,
        timestamp: e.eventTimestamp,
      })),
    };
  }

  /**
   * 10. Handle 3PL carrier webhook with signature verification and deduplication.
   */
  async handleCarrierWebhook({ carrier, headers = {}, rawBody = '', payload = {} }) {
    const adapter = getLogisticsAdapter(carrier);

    // Verify webhook signature
    const isValid = await adapter.verifyWebhookSignature({ headers, rawBody, payload });
    if (!isValid) {
      const error = new Error('Invalid carrier webhook signature');
      error.statusCode = 401;
      throw error;
    }

    // Normalize carrier milestone
    const normalized = adapter.normalizeWebhookPayload(payload);

    // Find matching shipment or delivery task
    const trackingRef = payload.tracking_number || payload.awb || payload.order_id || payload.task_id;
    let task = null;

    if (trackingRef) {
      const shipment = await this.shipmentRepo.getShipmentByTrackingNumber(trackingRef);
      if (shipment && shipment.deliveryTasks?.length > 0) {
        task = shipment.deliveryTasks[0];
      }
    }

    if (!task && payload.delivery_task_id) {
      task = await this.deliveryTaskRepo.getDeliveryTaskById(payload.delivery_task_id);
    }

    if (!task) {
      return {
        success: true,
        acknowledged: true,
        warning: 'No matching shipment or delivery task found for carrier tracking event',
      };
    }

    // Ingest milestone event
    const eventResult = await this.deliveryTaskRepo.recordTrackingEvent({
      deliveryTaskId: task.id,
      providerEventId: normalized.providerEventId,
      eventType: normalized.eventType,
      status: normalized.status,
      latitude: normalized.latitude,
      longitude: normalized.longitude,
      accuracyMeters: normalized.accuracyMeters,
      description: normalized.description,
      metadata: normalized.metadata,
    });

    if (eventResult.isDuplicate) {
      return {
        success: true,
        isDuplicate: true,
        message: 'Duplicate webhook event ignored',
      };
    }

    // Status transition if not terminal
    if (!['DELIVERED', 'CANCELLED'].includes(task.taskStatus)) {
      try {
        await this.updateDeliveryTaskStatus({
          taskId: task.id,
          newStatus: normalized.status,
          latitude: normalized.latitude,
          longitude: normalized.longitude,
          accuracyMeters: normalized.accuracyMeters,
          description: normalized.description,
        });
      } catch (_) {
        // Status regression protection
      }
    }

    return {
      success: true,
      eventId: normalized.providerEventId,
      status: normalized.status,
    };
  }

  /**
   * 11. List delivery fee rules.
   */
  async listDeliveryFeeRules({ vendorId = null, branchId = null, deliveryType = null, activeOnly = true } = {}) {
    return this.deliveryFeeRuleRepo.listRules({
      vendorId,
      branchId,
      deliveryType,
      activeOnly,
    });
  }

  /**
   * 12. Create a delivery fee rule.
   */
  async createDeliveryFeeRule(data, { createdByUserId = null } = {}) {
    return this.deliveryFeeRuleRepo.createRule({
      ...data,
      createdByUserId,
    });
  }

  /**
   * 13. Calculate delivery fee quote.
   */
  async calculateDeliveryQuote({ branchId, dropLatitude, dropLongitude, deliveryType = 'STANDARD', orderAmount = 0 }) {
    return this.spatialRepo.calculateDeliveryQuote({
      branchId,
      dropLatitude,
      dropLongitude,
      deliveryType,
      orderAmount,
      feeRuleRepo: this.deliveryFeeRuleRepo,
    });
  }
}

module.exports = DeliveryService;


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
const DeliveryFeeRuleRepository = require('../repositories/DeliveryFeeRuleRepository');
const SpatialRepository = require('../repositories/SpatialRepository');
const OrderRepository = require('../repositories/OrderRepository');
const { redisManager } = require('../infrastructure/cache/redis.client');
const { emailService } = require('../infrastructure/email/email.service');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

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
    this.deliveryFeeRuleRepo = params.deliveryFeeRuleRepo || new DeliveryFeeRuleRepository(this.prisma);
    this.spatialRepo = params.spatialRepo || new SpatialRepository(this.prisma);
    this.orderRepo = params.orderRepo || new OrderRepository(this.prisma);
    this.redis = params.redis || redisManager;
    this.emailService = params.emailService || emailService;
    this.otpSecret = process.env.DELIVERY_OTP_SECRET || 'wynkie_delivery_otp_handover_secret_key';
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
      throw new Error(`An active delivery task (${activeTask.taskNumber}) is already in progress for this order`);
    }

    // Generate 6-digit cryptographic delivery OTP
    const rawOtp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = crypto.createHmac('sha256', this.otpSecret).update(rawOtp).digest('hex');
    const otpExpiresAt = new Date(Date.now() + 24 * 3600 * 1000); // 24-hour validity

    const taskNumber = `TSK-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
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

    const task = await this.deliveryTaskRepo.createDeliveryTask({
      taskNumber,
      shipmentId: shipment.id,
      branchId: vendorOrder.branchId,
      vendorOrderId,
      providerName,
      deliveryType,
      assignedRiderId,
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

    if (assignedRiderId) {
      await this.deliveryTaskRepo.assignRider({
        taskId: task.id,
        riderId: assignedRiderId,
        assignedByUserId: user?.id,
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
      deliveryTask: task,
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
    const isRider = ['DELIVERY_AGENT', 'RIDER'].includes(user?.role);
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

      return {
        ...task,
        isReadyForPickup: isVendorReady,
        pickupInstructions: isVendorReady
          ? task.pickupAddressSnapshot?.instructions || 'Proceed to designated vendor pickup counter'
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

    if ((riderId || ['DELIVERY_AGENT', 'RIDER'].includes(user?.role)) && task.assignedRiderId !== (riderId || user?.id)) {
      throw new AppError('Forbidden: Delivery task is not assigned to this rider', 403, ErrorCodes.FORBIDDEN);
    }

    const taskVendorId = task.shipment?.vendorOrder?.vendorId || task.branch?.vendorId || null;
    if (vendorId && taskVendorId !== vendorId) {
      throw new AppError('Forbidden: Delivery task does not belong to authorized vendor', 403, ErrorCodes.FORBIDDEN);
    }

    if (!task.vendorOrderId) {
      throw new Error('Task has no associated vendor order for payment');
    }

    const PaymentService = require('../modules/payments/payment.service');
    const paymentService = new PaymentService();

    return paymentService.generatePodQrForSuborder({
      suborderId: task.vendorOrderId,
      userId: user?.id,
      forceRefresh,
    });
  }

  /**
   * 4d. Update rider online/offline availability and location.
   */
  async updateRiderAvailability({ riderId, isOnline, latitude = null, longitude = null }) {
    const key = `rider:availability:${riderId}`;
    const payload = {
      riderId,
      isOnline: Boolean(isOnline),
      latitude,
      longitude,
      updatedAt: new Date().toISOString(),
    };
    try {
      if (this.redis?.isReady()) {
        await this.redis.set(key, JSON.stringify(payload), 86400);
      }
    } catch (_) {}
    return payload;
  }

  /**
   * 4e. Query rider online/offline availability status.
   */
  async getRiderAvailability({ riderId }) {
    const key = `rider:availability:${riderId}`;
    try {
      if (this.redis?.isReady()) {
        const raw = await this.redis.get(key);
        if (raw) return JSON.parse(raw);
      }
    } catch (_) {}
    return {
      riderId,
      isOnline: true,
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

    return {
      ...task,
      isReadyForPickup: isVendorReady,
      pickupInstructions: isVendorReady
        ? task.pickupAddressSnapshot?.instructions || 'Proceed to designated vendor pickup counter'
        : 'Awaiting vendor packaging completion. Package is not ready for pickup.',
    };
  }

  /**
   * 6. Assign or reassign rider to a delivery task.
   */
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
    return this.deliveryTaskRepo.assignRider({
      taskId,
      riderId,
      assignedByUserId,
    });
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
  }) {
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
  async verifyDeliveryOtp({ taskId, otp, verifiedByUserId = null, vendorId = null, riderId = null }) {
    if (!otp || typeof otp !== 'string' || otp.trim().length !== 6) {
      throw new Error('Delivery OTP must be a 6-digit numeric string');
    }

    const task = await this.deliveryTaskRepo.getDeliveryTaskById(taskId);
    if (!task) {
      throw new AppError(`Delivery task ${taskId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const taskVendorId = task.shipment?.vendorOrder?.vendorId || task.branch?.vendorId || null;
    if (vendorId && taskVendorId !== vendorId) {
      throw new AppError('Forbidden: Delivery task does not belong to authorized vendor', 403, ErrorCodes.FORBIDDEN);
    }
    if (riderId && task.assignedRiderId !== riderId) {
      throw new AppError('Forbidden: Delivery task is not assigned to this rider', 403, ErrorCodes.FORBIDDEN);
    }

    // Direct status skipping protection: Handover OTP verification requires package to be in delivery transit
    const validOtpStates = ['OUT_FOR_DELIVERY', 'IN_TRANSIT'];
    if (!validOtpStates.includes(task.taskStatus)) {
      throw new Error(
        `Cannot verify delivery OTP: Package must be OUT_FOR_DELIVERY before completing doorstep handover (current status: ${task.taskStatus})`
      );
    }

    if (task.isOtpVerified) {
      return {
        success: true,
        alreadyVerified: true,
        message: 'Delivery OTP has already been verified for this task',
      };
    }

    // Rate limiting via Redis
    const redisKey = `delivery:otp:attempts:${taskId}`;
    const maxAttempts = 5;

    let attemptsCount = task.otpAttempts;
    let redisAvailable = false;

    try {
      if (this.redis && typeof this.redis.isAvailable === 'function' && this.redis.isAvailable()) {
        const client = this.redis.getClient();
        if (client) {
          attemptsCount = await client.incr(redisKey);
          if (attemptsCount === 1) {
            await client.expire(redisKey, 3600); // 1 hour TTL
          }
          redisAvailable = true;
        }
      }
    } catch (redisErr) {
      // In production, fail-closed if Redis fails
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
      secretKey: this.otpSecret,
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
      // Mark task as HANDOVER_VERIFIED_PAYMENT_PENDING
      await this.deliveryTaskRepo.updateDeliveryTaskStatus({
        taskId,
        newStatus: 'HANDOVER_VERIFIED_PAYMENT_PENDING',
        description: 'Physical handover OTP verified; awaiting dynamic UPI QR payment capture',
        changedByUserId: verifiedByUserId,
      });

      return {
        success: true,
        isDelivered: false,
        pendingPayment: true,
        message: 'Delivery OTP verified successfully. Awaiting Digital POD payment confirmation to complete delivery.',
      };
    }

    // If Prepaid or already Paid, transition to DELIVERED
    await this.deliveryTaskRepo.updateDeliveryTaskStatus({
      taskId,
      newStatus: 'DELIVERED',
      description: 'Customer delivery OTP verified. Handover complete.',
      changedByUserId: verifiedByUserId,
    });

    if (task.shipmentId) {
      await this.shipmentRepo.updateShipmentStatus(task.shipmentId, 'DELIVERED');
    }

    // Transition Vendor Order to DELIVERED -> stamps returnDeadlineAt in UTC via OrderRepository
    if (task.vendorOrderId) {
      try {
        await this.orderRepo.transitionVendorOrderStatus({
          vendorOrderId: task.vendorOrderId,
          newStatus: 'DELIVERED',
          reason: `Delivery verified via customer OTP (${task.taskNumber})`,
          changedByUserId: verifiedByUserId,
        });
      } catch (_) {
        // May already be DELIVERED
      }
    }

    return {
      success: true,
      isDelivered: true,
      pendingPayment: false,
      message: 'Delivery OTP verified successfully and order marked DELIVERED.',
    };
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

    return {
      trackingNumber: shipment.trackingNumber,
      carrierCode: shipment.carrierCode,
      status: shipment.status,
      taskStatus: task?.taskStatus || shipment.status,
      deliveryType: task?.deliveryType || 'STANDARD',
      estimatedDeliveryAt: task?.estimatedDeliveryAt || null,
      dispatchedAt: shipment.dispatchedAt || shipment.createdAt,
      deliveredAt: shipment.deliveredAt || null,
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


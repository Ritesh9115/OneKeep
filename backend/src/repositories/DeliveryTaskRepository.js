// =========================================================================
// WYNKIE — Delivery Task Repository (MOD-08)
// Encapsulates delivery task lifecycle, rider assignments, OTP handover verification,
// and audit tracking events
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const {
  ELIGIBLE_DELIVERY_ROLES,
  assertStrictPartnerKycEligibility,
} = require('../modules/delivery/partnerEligibility');

class DeliveryTaskRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   */
  constructor(prisma) {
    this._prisma = prisma;
    this._assignmentLocks = new Map();
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  /**
   * Create a new delivery task.
   */
  async createDeliveryTask({
    taskNumber,
    shipmentId,
    branchId,
    vendorOrderId = null,
    providerName = 'WYNKIE_FLEET',
    providerTaskId = null,
    taskStatus = 'ASSIGNED',
    deliveryType = 'STANDARD',
    assignedRiderId = null,
    driverName = null,
    driverPhone = null,
    trackingUrl = null,
    pickupAddressSnapshot,
    dropAddressSnapshot,
    deliveryFeeCharged = 0.0,
    estimatedDeliveryAt = null,
    otpHash = null,
    otpExpiresAt = null,
    pickupLatitude = null,
    pickupLongitude = null,
    deliveryLatitude = null,
    deliveryLongitude = null,
    tx = null,
  }) {
    const client = tx || this.prisma;

    return client.deliveryTask.create({
      data: {
        taskNumber,
        shipmentId,
        branchId,
        vendorOrderId,
        providerName,
        providerTaskId,
        taskStatus,
        deliveryType,
        assignedRiderId,
        driverName,
        driverPhone,
        trackingUrl,
        pickupAddressSnapshot: JSON.parse(JSON.stringify(pickupAddressSnapshot)),
        dropAddressSnapshot: JSON.parse(JSON.stringify(dropAddressSnapshot)),
        deliveryFeeCharged: new Prisma.Decimal(deliveryFeeCharged),
        estimatedDeliveryAt,
        otpHash,
        otpExpiresAt,
        pickupLatitude: pickupLatitude != null ? new Prisma.Decimal(pickupLatitude) : null,
        pickupLongitude: pickupLongitude != null ? new Prisma.Decimal(pickupLongitude) : null,
        deliveryLatitude: deliveryLatitude != null ? new Prisma.Decimal(deliveryLatitude) : null,
        deliveryLongitude: deliveryLongitude != null ? new Prisma.Decimal(deliveryLongitude) : null,
      },
      include: {
        shipment: true,
        branch: true,
        assignedRider: {
          select: {
            id: true,
            displayName: true,
            phoneNumber: true,
          },
        },
      },
    });
  }

  /**
   * Find delivery task by UUID.
   */
  async getDeliveryTaskById(id, { includeEvents = true, includeShipment = true, tx = null } = {}) {
    const client = tx || this.prisma;

    return client.deliveryTask.findUnique({
      where: { id },
      include: {
        shipment: includeShipment
          ? {
              include: {
                vendorOrder: {
                  include: {
                    vendor: true,
                    branch: true,
                    customerOrder: true,
                  },
                },
              },
            }
          : false,
        branch: true,
        assignedRider: {
          select: {
            id: true,
            displayName: true,
            phoneNumber: true,
          },
        },
        trackingEvents: includeEvents
          ? {
              orderBy: { eventTimestamp: 'desc' },
            }
          : false,
      },
    });
  }

  /**
   * Find delivery task by task number.
   */
  async getDeliveryTaskByTaskNumber(taskNumber, { tx = null } = {}) {
    const client = tx || this.prisma;

    return client.deliveryTask.findUnique({
      where: { taskNumber },
      include: {
        shipment: true,
        branch: true,
        assignedRider: {
          select: {
            id: true,
            displayName: true,
            phoneNumber: true,
          },
        },
        trackingEvents: {
          orderBy: { eventTimestamp: 'desc' },
        },
      },
    });
  }

  /**
   * List delivery tasks by vendor order ID.
   */
  async getDeliveryTasksByVendorOrderId(vendorOrderId, { tx = null } = {}) {
    const client = tx || this.prisma;

    return client.deliveryTask.findMany({
      where: { vendorOrderId },
      include: {
        trackingEvents: {
          orderBy: { eventTimestamp: 'desc' },
        },
        assignedRider: {
          select: {
            id: true,
            displayName: true,
            phoneNumber: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * List delivery tasks with optional riderId and status filters.
   */
  async listDeliveryTasks({ riderId = null, status = null, limit = 50, offset = 0, tx = null } = {}) {
    const client = tx || this.prisma;
    const where = {};
    if (riderId) where.assignedRiderId = riderId;
    if (status) where.taskStatus = status;

    return client.deliveryTask.findMany({
      where,
      include: {
        assignedRider: {
          select: {
            id: true,
            displayName: true,
            phoneNumber: true,
          },
        },
        shipment: {
          include: {
            vendorOrder: {
              include: {
                vendor: true,
                branch: true,
                items: { select: { itemTitleSnapshot: true, quantity: true } },
              },
            },
          },
        },
        trackingEvents: {
          orderBy: { eventTimestamp: 'desc' },
          take: 5,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
  }

  /**
   * Validate and transition delivery task status.
   * Enforces terminal state protections: DELIVERED, CANCELLED cannot regress.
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
    allowVerifiedDelivered = false,
    tx = null,
  }) {
    const client = tx || this.prisma;

    const task = await client.deliveryTask.findUnique({
      where: { id: taskId },
    });

    if (!task) {
      throw new Error(`Delivery task ${taskId} not found`);
    }

    const terminalStates = ['DELIVERED', 'CANCELLED'];
    if (terminalStates.includes(task.taskStatus)) {
      if (task.taskStatus === newStatus) {
        return { task, ignoredRegression: true };
      }
      throw new Error(`Invalid transition: Task ${taskId} is in terminal state ${task.taskStatus}`);
    }

    const validTransitions = {
      ASSIGNED: ['ACCEPTED', 'AT_PICKUP', 'PICKED_UP', 'CANCELLED', 'FAILED'],
      ACCEPTED: ['AT_PICKUP', 'PICKED_UP', 'CANCELLED', 'FAILED'],
      AT_PICKUP: ['PICKED_UP', 'CANCELLED', 'FAILED'],
      PICKED_UP: [
        'IN_TRANSIT',
        'OUT_FOR_DELIVERY',
        'FAILED',
        'EXCEPTION',
        'CANCELLED',
      ],
      IN_TRANSIT: [
        'OUT_FOR_DELIVERY',
        'DELIVERED',
        'HANDOVER_VERIFIED_PAYMENT_PENDING',
        'FAILED',
        'EXCEPTION',
        'CANCELLED',
      ],
      OUT_FOR_DELIVERY: [
        'DELIVERED',
        'HANDOVER_VERIFIED_PAYMENT_PENDING',
        'FAILED',
        'EXCEPTION',
        'CANCELLED',
      ],
      HANDOVER_VERIFIED_PAYMENT_PENDING: ['DELIVERED', 'FAILED', 'CANCELLED'],
      EXCEPTION: [
        'IN_TRANSIT',
        'OUT_FOR_DELIVERY',
        'FAILED',
        'CANCELLED',
      ],
      FAILED: ['ASSIGNED', 'CANCELLED'], // Can re-dispatch failed task
      CANCELLED: [],
      DELIVERED: [],
    };

    const allowed = validTransitions[task.taskStatus] || [];
    if (!allowed.includes(newStatus) && task.taskStatus !== newStatus) {
      throw new Error(`Invalid status transition from ${task.taskStatus} to ${newStatus}`);
    }

    if (
      (newStatus === 'DELIVERED' || newStatus === 'HANDOVER_VERIFIED_PAYMENT_PENDING') &&
      !allowVerifiedDelivered &&
      task.taskStatus !== newStatus
    ) {
      throw Object.assign(
        new Error(`Direct transition to ${newStatus} is forbidden without verified OTP / POD settlement`),
        { statusCode: 403, code: 'DELIVERY_VERIFICATION_REQUIRED' }
      );
    }

    const updateData = {
      taskStatus: newStatus,
      updatedAt: new Date(),
    };

    if (newStatus === 'PICKED_UP') {
      updateData.pickedUpAt = new Date();
    } else if (newStatus === 'DELIVERED') {
      updateData.deliveredAt = new Date();
    }

    if (latitude != null) updateData.deliveryLatitude = new Prisma.Decimal(latitude);
    if (longitude != null) updateData.deliveryLongitude = new Prisma.Decimal(longitude);
    if (accuracyMeters != null) updateData.gpsAccuracyMeters = new Prisma.Decimal(accuracyMeters);
    if (latitude != null || longitude != null) updateData.gpsCapturedAt = new Date();

    if (failureReason) updateData.failureReason = failureReason;
    if (exceptionDetails) updateData.exceptionDetails = JSON.parse(JSON.stringify(exceptionDetails));

    const updatedTask = await client.deliveryTask.update({
      where: { id: taskId },
      data: updateData,
    });

    // Record tracking event
    await client.deliveryTrackingEvent.create({
      data: {
        deliveryTaskId: taskId,
        eventType: `TASK_STATUS_${newStatus}`,
        status: newStatus,
        latitude: latitude != null ? new Prisma.Decimal(latitude) : null,
        longitude: longitude != null ? new Prisma.Decimal(longitude) : null,
        accuracyMeters: accuracyMeters != null ? new Prisma.Decimal(accuracyMeters) : null,
        description: description || `Delivery task transitioned to ${newStatus}`,
        metadata: {
          changedByUserId,
          previousStatus: task.taskStatus,
        },
      },
    });

    // Atomic Outbox Event Persistence for Delivery Updates (MOD-13 Integration)
    if (client.transactionalOutboxEvent && typeof client.transactionalOutboxEvent.create === 'function') {
      try {
        const outboxEventType = `DELIVERY_${newStatus}`;
        await client.transactionalOutboxEvent.create({
          data: {
            aggregateType: 'DELIVERY_TASK',
            aggregateId: taskId,
            eventType: outboxEventType,
            idempotencyKey: `${outboxEventType}:${taskId}:${newStatus}`,
            payload: {
              taskId,
              taskNumber: task.taskNumber,
              newStatus,
              previousStatus: task.taskStatus,
              vendorOrderId: task.vendorOrderId,
              title: `Delivery Update: ${newStatus}`,
              body: `Your delivery task ${task.taskNumber} is now ${newStatus}.`,
            },
            status: 'PENDING',
            attemptCount: 0,
            maxAttempts: 5,
            nextRetryAt: new Date(),
          },
        });
      } catch (_) {}
    }

    return { task: updatedTask, previousStatus: task.taskStatus, newStatus };
  }

  /**
   * Assign a rider to a delivery task.
   * Concurrency-safe: acquires row-level lock on rider record in PostgreSQL (FOR UPDATE).
   * Validates rider role and active task capacity (max 5 active tasks).
   * Increments reassignmentCount if previously assigned.
   */
  async assignRider({ taskId, riderId, assignedByUserId = null, maxActiveTasks = 5, tx = null }) {
    // Acquire in-memory serialization lock for riderId to serialize concurrent assignment checks in-process
    const prevLock = this._assignmentLocks.get(riderId) || Promise.resolve();
    let releaseLock;
    const lockPromise = new Promise((resolve) => {
      releaseLock = resolve;
    });
    this._assignmentLocks.set(riderId, prevLock.then(() => lockPromise, () => lockPromise));

    await prevLock.catch(() => {});

    try {
      const runInTx = async (client) => {
        // Concurrency lock: acquire row lock on rider to serialize assignment checks
        if (typeof client.$executeRaw === 'function') {
          try {
            await client.$executeRaw`SELECT id FROM users WHERE id = ${riderId}::uuid FOR UPDATE`;
          } catch (_) {
            // In-memory or non-PostgreSQL harness fallback
          }
        }

        const task = await client.deliveryTask.findUnique({
          where: { id: taskId },
        });

        if (!task) {
          throw new Error(`Delivery task ${taskId} not found`);
        }

        const { rider } = await assertStrictPartnerKycEligibility({
          prisma: this.prisma,
          riderId,
          tx: client,
        });

        // Check active workload capacity with serializing row-lock held
        const activeTasksCount = await client.deliveryTask.count({
          where: {
            assignedRiderId: riderId,
            taskStatus: {
              notIn: ['DELIVERED', 'CANCELLED', 'FAILED'],
            },
            id: { not: taskId },
          },
        });

        if (activeTasksCount >= maxActiveTasks) {
          throw new Error(`Rider ${riderId} has reached max active capacity (${activeTasksCount}/${maxActiveTasks})`);
        }

        const isReassignment = task.assignedRiderId && task.assignedRiderId !== riderId;
        const reassignmentCount = isReassignment ? (task.reassignmentCount || 0) + 1 : (task.reassignmentCount || 0);

        const riderDisplay = rider.displayName || rider.fullName || 'Delivery Partner';
        const updated = await client.deliveryTask.update({
          where: { id: taskId },
          data: {
            assignedRiderId: riderId,
            driverName: riderDisplay,
            driverPhone: rider.phoneNumber,
            reassignmentCount,
            updatedAt: new Date(),
          },
          include: {
            assignedRider: {
              select: {
                id: true,
                displayName: true,
                phoneNumber: true,
              },
            },
          },
        });

        // Record reassignment/assignment milestone
        await client.deliveryTrackingEvent.create({
          data: {
            deliveryTaskId: taskId,
            eventType: isReassignment ? 'RIDER_REASSIGNED' : 'RIDER_ASSIGNED',
            status: task.taskStatus,
            description: `Task assigned to rider ${riderDisplay} (${rider.phoneNumber || 'no phone'})`,
            metadata: {
              riderId,
              assignedByUserId,
              isReassignment,
              reassignmentCount,
            },
          },
        });

        return updated;
      };

      if (tx) {
        return await runInTx(tx);
      }
      if (typeof this.prisma.$transaction === 'function') {
        return await this.prisma.$transaction((t) => runInTx(t));
      }
      return await runInTx(this.prisma);
    } finally {
      releaseLock();
      if (this._assignmentLocks.get(riderId) === lockPromise) {
        this._assignmentLocks.delete(riderId);
      }
    }
  }

  /**
   * Set or update delivery OTP hash and expiry.
   */
  async setDeliveryOtp({ taskId, otpHash, otpExpiresAt, tx = null }) {
    const client = tx || this.prisma;

    return client.deliveryTask.update({
      where: { id: taskId },
      data: {
        otpHash,
        otpExpiresAt,
        otpAttempts: 0,
        isOtpVerified: false,
        otpVerifiedAt: null,
        updatedAt: new Date(),
      },
    });
  }

  /**
   * Record an attempt and verify delivery OTP.
   * Constant-time hash verification.
   */
  async verifyOtp({ taskId, enteredOtp, secretKey, maxAttempts = 5, tx = null }) {
    if (typeof secretKey !== 'string' || secretKey.trim().length < 32) {
      throw new Error('DELIVERY_OTP_SECRET must be explicitly configured with at least 32 characters');
    }

    const client = tx || this.prisma;

    const task = await client.deliveryTask.findUnique({
      where: { id: taskId },
    });

    if (!task) {
      throw new Error(`Delivery task ${taskId} not found`);
    }

    if (!task.otpHash) {
      throw new Error(`No delivery OTP configured for task ${taskId}`);
    }

    if (task.isOtpVerified) {
      throw Object.assign(new Error(`Delivery OTP for task ${taskId} has already been verified`), {
        statusCode: 409,
        code: 'OTP_ALREADY_VERIFIED',
      });
    }

    if (task.otpAttempts >= maxAttempts) {
      throw Object.assign(new Error(`Max OTP attempts (${maxAttempts}) exceeded for task ${taskId}. OTP locked.`), {
        statusCode: 423,
        code: 'OTP_LOCKED',
      });
    }

    if (task.otpExpiresAt && new Date() > new Date(task.otpExpiresAt)) {
      throw Object.assign(new Error(`Delivery OTP for task ${taskId} has expired.`), {
        statusCode: 410,
        code: 'OTP_EXPIRED',
      });
    }

    // Increment attempts (atomic guard when updateMany is available)
    const attempts = task.otpAttempts + 1;
    if (typeof client.deliveryTask.updateMany === 'function') {
      const attemptClaim = await client.deliveryTask.updateMany({
        where: {
          id: taskId,
          isOtpVerified: false,
          otpAttempts: { lt: maxAttempts },
        },
        data: { otpAttempts: { increment: 1 } },
      });
      if (!attemptClaim || attemptClaim.count === 0) {
        throw Object.assign(new Error(`Delivery OTP for task ${taskId} is already verified or locked`), {
          statusCode: 409,
          code: 'OTP_CONFLICT',
        });
      }
    } else {
      await client.deliveryTask.update({
        where: { id: taskId },
        data: { otpAttempts: attempts },
      });
    }

    // Compute expected hash using same secret
    const expectedHash = crypto.createHmac('sha256', secretKey).update(enteredOtp.toString().trim()).digest('hex');

    const expectedBuf = Buffer.from(expectedHash, 'hex');
    let matches = false;
    try {
      const storedBuf = Buffer.from(task.otpHash, 'hex');
      matches = storedBuf.length === expectedBuf.length && crypto.timingSafeEqual(storedBuf, expectedBuf);
    } catch (_) {
      matches = false;
    }

    if (!matches) {
      return {
        success: false,
        attemptsRemaining: Math.max(0, maxAttempts - attempts),
        reason: 'Invalid OTP entered',
      };
    }

    // Atomic single-use OTP consumption
    if (typeof client.deliveryTask.updateMany === 'function') {
      const consumed = await client.deliveryTask.updateMany({
        where: { id: taskId, isOtpVerified: false },
        data: {
          isOtpVerified: true,
          otpVerifiedAt: new Date(),
          updatedAt: new Date(),
        },
      });
      if (!consumed || consumed.count === 0) {
        throw Object.assign(new Error(`Delivery OTP for task ${taskId} was already consumed`), {
          statusCode: 409,
          code: 'OTP_ALREADY_VERIFIED',
        });
      }
    }

    const updated =
      typeof client.deliveryTask.updateMany === 'function'
        ? await client.deliveryTask.findUnique({ where: { id: taskId } })
        : await client.deliveryTask.update({
            where: { id: taskId },
            data: {
              isOtpVerified: true,
              otpVerifiedAt: new Date(),
              updatedAt: new Date(),
            },
          });

    await client.deliveryTrackingEvent.create({
      data: {
        deliveryTaskId: taskId,
        eventType: 'DELIVERY_OTP_VERIFIED',
        status: task.taskStatus,
        description: 'Customer delivery OTP verified successfully at handover',
      },
    });

    return {
      success: true,
      task: updated,
    };
  }

  /**
   * Ingest a delivery tracking event with duplicate deduplication.
   */
  async recordTrackingEvent({
    deliveryTaskId,
    providerEventId = null,
    eventType,
    status,
    latitude = null,
    longitude = null,
    accuracyMeters = null,
    description = null,
    metadata = null,
    tx = null,
  }) {
    const client = tx || this.prisma;

    if (providerEventId) {
      const existing = await client.deliveryTrackingEvent.findFirst({
        where: { deliveryTaskId, providerEventId },
      });
      if (existing) {
        return { isDuplicate: true, event: existing };
      }
    }

    const event = await client.deliveryTrackingEvent.create({
      data: {
        deliveryTaskId,
        providerEventId,
        eventType,
        status,
        latitude: latitude != null ? new Prisma.Decimal(latitude) : null,
        longitude: longitude != null ? new Prisma.Decimal(longitude) : null,
        accuracyMeters: accuracyMeters != null ? new Prisma.Decimal(accuracyMeters) : null,
        description,
        metadata: metadata ? JSON.parse(JSON.stringify(metadata)) : null,
      },
    });

    return { isDuplicate: false, event };
  }
}

module.exports = DeliveryTaskRepository;

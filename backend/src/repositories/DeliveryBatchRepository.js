// =========================================================================
// WYNKIE Smart Delivery — Delivery Batch Repository (Phase 3)
// Encapsulates DeliveryBatch & DeliveryBatchTask persistence with strict
// PostgreSQL row-level locking, idempotency, and rollback atomicity.
// =========================================================================

const crypto = require('crypto');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { assertStrictPartnerKycEligibility } = require('../modules/delivery/partnerEligibility');
const {
  getSmartDispatchConfig,
  DISPATCHABLE_TASK_STATUSES,
  ACTIVE_BATCH_STATUSES,
  TERMINAL_TASK_STATUSES,
} = require('../modules/delivery/smartDispatchConfig');
const { computePlanHash } = require('../modules/delivery/batchingEngine');
const { isValidLatLng } = require('../infrastructure/routing/routing-provider.interface');

class DeliveryBatchRepository {
  constructor(prisma) {
    this._prisma = prisma;
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  _generateBatchNumber() {
    const stamp = Date.now().toString(36).toUpperCase();
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `BAT-${stamp}-${rand}`;
  }

  async _enqueueOutbox(tx, { aggregateType, aggregateId, eventType, idempotencyKey, payload }) {
    if (!tx?.transactionalOutboxEvent || typeof tx.transactionalOutboxEvent.create !== 'function') {
      return null;
    }
    try {
      return await tx.transactionalOutboxEvent.create({
        data: {
          aggregateType,
          aggregateId,
          eventType,
          idempotencyKey,
          payload,
          status: 'PENDING',
          attemptCount: 0,
          maxAttempts: 5,
          nextRetryAt: new Date(),
        },
      });
    } catch (err) {
      if (err?.code === 'P2002') return null;
      throw err;
    }
  }

  async listCandidateTasks({ branchId = null, districtId = null, regionId = null, vendorId = null, limit = 100 } = {}) {
    const where = {
      providerName: 'WYNKIE_FLEET',
      assignedRiderId: null,
      taskStatus: { in: [...DISPATCHABLE_TASK_STATUSES] },
    };
    if (branchId) {
      where.branchId = branchId;
    }
    const branchFilter = {};
    if (districtId) branchFilter.district = { id: districtId };
    if (regionId) branchFilter.district = { ...(branchFilter.district || {}), regionId };
    if (vendorId) branchFilter.vendorId = vendorId;
    if (Object.keys(branchFilter).length > 0) {
      where.branch = branchFilter;
    }

    const tasks = await this.prisma.deliveryTask.findMany({
      where,
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            vendorId: true,
            districtJurisdictionCode: true,
            isActive: true,
            latitude: true,
            longitude: true,
            city: true,
            district: { select: { id: true, name: true, districtCode: true, regionId: true } },
          },
        },
        vendorOrder: {
          select: {
            id: true,
            vendorOrderNumber: true,
            fulfillmentStatus: true,
            paymentStatus: true,
          },
        },
        shipment: {
          select: {
            id: true,
            trackingNumber: true,
            carrierCode: true,
            vendorOrder: {
              select: {
                id: true,
                fulfillmentStatus: true,
                paymentStatus: true,
              },
            },
          },
        },
        batchMemberships: {
          where: { isActive: true },
          select: { id: true, batchId: true },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: Math.min(200, Math.max(1, Number(limit) || 100)),
    });

    return tasks;
  }

  async findActiveBatchByIdempotencyKey(idempotencyKey) {
    if (!idempotencyKey) return null;
    return this.prisma.deliveryBatch.findUnique({
      where: { idempotencyKey },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            city: true,
            districtJurisdictionCode: true,
            vendorId: true,
            latitude: true,
            longitude: true,
            district: { select: { id: true, regionId: true } },
          },
        },
        batchTasks: {
          orderBy: { stopSequence: 'asc' },
          include: {
            deliveryTask: {
              select: {
                id: true,
                taskNumber: true,
                taskStatus: true,
                deliveryType: true,
                assignedRiderId: true,
                deliveryLatitude: true,
                deliveryLongitude: true,
                pickupLatitude: true,
                pickupLongitude: true,
                vendorOrderId: true,
                dropAddressSnapshot: true,
                estimatedDeliveryAt: true,
                isOtpVerified: true,
              },
            },
          },
        },
      },
    });
  }

  async getBatchById(batchId) {
    return this.prisma.deliveryBatch.findUnique({
      where: { id: batchId },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            city: true,
            districtJurisdictionCode: true,
            vendorId: true,
            latitude: true,
            longitude: true,
            district: { select: { id: true, name: true, districtCode: true, regionId: true } },
          },
        },
        assignedPartner: {
          select: { id: true, displayName: true },
        },
        batchTasks: {
          orderBy: { stopSequence: 'asc' },
          include: {
            deliveryTask: {
              select: {
                id: true,
                taskNumber: true,
                taskStatus: true,
                deliveryType: true,
                assignedRiderId: true,
                providerName: true,
                deliveryLatitude: true,
                deliveryLongitude: true,
                pickupLatitude: true,
                pickupLongitude: true,
                vendorOrderId: true,
                dropAddressSnapshot: true,
                estimatedDeliveryAt: true,
                isOtpVerified: true,
                vendorOrder: {
                  select: { id: true, vendorOrderNumber: true, fulfillmentStatus: true, paymentStatus: true },
                },
              },
            },
          },
        },
      },
    });
  }

  async getActiveBatchForPartner(partnerId) {
    if (!partnerId) return null;
    return this.prisma.deliveryBatch.findFirst({
      where: {
        assignedPartnerId: partnerId,
        status: { in: [...ACTIVE_BATCH_STATUSES] },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            addressLine1: true,
            city: true,
            postalCode: true,
            latitude: true,
            longitude: true,
          },
        },
        batchTasks: {
          where: { isActive: true },
          orderBy: { stopSequence: 'asc' },
          include: {
            deliveryTask: {
              select: {
                id: true,
                taskNumber: true,
                taskStatus: true,
                deliveryType: true,
                assignedRiderId: true,
                deliveryLatitude: true,
                deliveryLongitude: true,
                pickupLatitude: true,
                pickupLongitude: true,
                vendorOrderId: true,
                pickupAddressSnapshot: true,
                dropAddressSnapshot: true,
                estimatedDeliveryAt: true,
                isOtpVerified: true,
                vendorOrder: {
                  select: { id: true, vendorOrderNumber: true, fulfillmentStatus: true, paymentStatus: true },
                },
              },
            },
          },
        },
      },
    });
  }

  async listActivePartnersInDistrict({ districtId = null, regionId = null } = {}) {
    const where = {
      activationStatus: 'ACTIVE',
      identityKycVerified: true,
      vehicleKycVerified: true,
      bankKycVerified: true,
      documentsVerified: true,
      backgroundVerified: true,
      trainingCompleted: true,
      agreementSigned: true,
    };
    if (districtId) {
      where.primaryDistrictId = districtId;
    } else if (regionId) {
      where.primaryDistrict = { regionId };
    }
    return this.prisma.deliveryPartnerProfile.findMany({
      where,
      include: {
        user: { select: { id: true, displayName: true, isActive: true } },
        employee: { select: { id: true, employeeId: true, status: true } },
        primaryDistrict: { select: { id: true, name: true, regionId: true } },
      },
      take: 100,
    });
  }

  /**
   * Atomically confirm a pre-computed batch plan inside a single PostgreSQL transaction.
   * Routing HTTP calls MUST have completed before calling this method.
   */
  async confirmBatchAtomic({
    actorContext,
    idempotencyKey,
    partnerId,
    plan,
    verifyPartnerLiveState,
  }) {
    const cfg = getSmartDispatchConfig();
    if (!idempotencyKey || String(idempotencyKey).trim().length < 8) {
      throw new AppError('A valid idempotencyKey (min 8 chars) is required to confirm a batch', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const orderedStops = Array.isArray(plan?.stops) ? plan.stops : [];
    if (orderedStops.length < 1 || orderedStops.length > cfg.maxBatchSize) {
      throw new AppError(`Batch must contain between 1 and ${cfg.maxBatchSize} tasks`, 422, ErrorCodes.VALIDATION_ERROR);
    }

    // Check idempotency before entering lock scope
    const existingByKey = await this.findActiveBatchByIdempotencyKey(idempotencyKey);
    if (existingByKey) {
      return { batch: existingByKey, idempotentReplay: true };
    }

    const sortedTaskIds = orderedStops.map((s) => s.taskId).slice().sort();

    return this.prisma.$transaction(async (tx) => {
      // 0. Re-check idempotency inside transaction
      const replayInside = await tx.deliveryBatch.findUnique({ where: { idempotencyKey } });
      if (replayInside) {
        const full = await tx.deliveryBatch.findUnique({
          where: { id: replayInside.id },
          include: { batchTasks: { orderBy: { stopSequence: 'asc' } } },
        });
        return { batch: full, idempotentReplay: true };
      }

      // 1. Lock target partner row (users + delivery_partner_profiles)
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${partnerId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM delivery_partner_profiles WHERE user_id = ${partnerId}::uuid FOR UPDATE`;
        // 2. Lock selected delivery_tasks rows in stable sorted UUID order (deadlock-free)
        for (const taskId of sortedTaskIds) {
          await tx.$queryRaw`SELECT id FROM delivery_tasks WHERE id = ${taskId}::uuid FOR UPDATE`;
        }
      }

      // 3. Revalidate strict partner KYC & activation eligibility
      await assertStrictPartnerKycEligibility({ prisma: this.prisma, riderId: partnerId, tx });

      // 4. Revalidate partner online presence & fresh GPS
      if (typeof verifyPartnerLiveState === 'function') {
        await verifyPartnerLiveState(partnerId);
      }

      // 5. Revalidate partner active task count & active batch conflict (Phase 3 initial: 0 active tasks)
      const activeTaskCount = await tx.deliveryTask.count({
        where: {
          assignedRiderId: partnerId,
          taskStatus: { notIn: [...TERMINAL_TASK_STATUSES] },
        },
      });
      if (activeTaskCount + orderedStops.length > cfg.maxPartnerActiveTasks) {
        throw new AppError(
          `Partner exceeds maximum active task capacity (${activeTaskCount} active + ${orderedStops.length} proposed > ${cfg.maxPartnerActiveTasks})`,
          409,
          ErrorCodes.CONFLICT
        );
      }
      if (activeTaskCount > 0) {
        throw new AppError(
          'Partner already has active delivery tasks and cannot receive a second smart batch route',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const activePartnerBatch = await tx.deliveryBatch.findFirst({
        where: {
          assignedPartnerId: partnerId,
          status: { in: [...ACTIVE_BATCH_STATUSES] },
        },
        select: { id: true, batchNumber: true },
      });
      if (activePartnerBatch) {
        throw new AppError(
          `Partner already has an active batch (${activePartnerBatch.batchNumber})`,
          409,
          ErrorCodes.CONFLICT
        );
      }

      // 6 & 7 & 8. Revalidate every locked task's readiness, provider, branch, coords, and batch membership
      const lockedTasks = await tx.deliveryTask.findMany({
        where: { id: { in: sortedTaskIds } },
        include: {
          branch: {
            select: {
              id: true,
              districtJurisdictionCode: true,
              vendorId: true,
              isActive: true,
              latitude: true,
              longitude: true,
              district: { select: { id: true, regionId: true } },
            },
          },
          vendorOrder: { select: { id: true, fulfillmentStatus: true } },
          batchMemberships: { where: { isActive: true }, select: { id: true, batchId: true } },
        },
      });
      if (lockedTasks.length !== sortedTaskIds.length) {
        throw new AppError('One or more delivery tasks no longer exist', 404, ErrorCodes.NOT_FOUND);
      }
      const taskById = new Map(lockedTasks.map((t) => [t.id, t]));

      for (const stop of orderedStops) {
        const task = taskById.get(stop.taskId);
        if (!task) {
          throw new AppError(`Delivery task ${stop.taskId} missing`, 404, ErrorCodes.NOT_FOUND);
        }
        if (task.providerName !== 'WYNKIE_FLEET') {
          throw new AppError(`Task ${task.taskNumber} belongs to external 3PL provider ${task.providerName}`, 422, ErrorCodes.VALIDATION_ERROR);
        }
        if (task.assignedRiderId) {
          throw new AppError(`Task ${task.taskNumber} is already assigned to a partner`, 409, ErrorCodes.CONFLICT);
        }
        if (!DISPATCHABLE_TASK_STATUSES.includes(task.taskStatus)) {
          throw new AppError(`Task ${task.taskNumber} is not dispatchable (${task.taskStatus})`, 409, ErrorCodes.CONFLICT);
        }
        if (task.branchId !== plan.branchId) {
          throw new AppError(`Task ${task.taskNumber} does not belong to batch pickup branch`, 422, ErrorCodes.VALIDATION_ERROR);
        }
        if (task.branch?.isActive === false) {
          throw new AppError('Pickup branch is inactive', 422, ErrorCodes.VALIDATION_ERROR);
        }
        if (task.vendorOrder?.fulfillmentStatus !== 'READY_FOR_PICKUP') {
          throw new AppError(`Task ${task.taskNumber} vendor order is not READY_FOR_PICKUP`, 409, ErrorCodes.CONFLICT);
        }
        if (!isValidLatLng(task.deliveryLatitude, task.deliveryLongitude)) {
          throw new AppError(`Task ${task.taskNumber} is missing valid drop-off coordinates`, 422, ErrorCodes.VALIDATION_ERROR);
        }
        if (task.batchMemberships && task.batchMemberships.length > 0) {
          throw new AppError(`Task ${task.taskNumber} is already part of another active batch`, 409, ErrorCodes.CONFLICT);
        }
        // Verify coordinates still match preview snapshot
        const latDiff = Math.abs(Number(task.deliveryLatitude) - Number(stop.latitude));
        const lngDiff = Math.abs(Number(task.deliveryLongitude) - Number(stop.longitude));
        if (latDiff > 0.0005 || lngDiff > 0.0005) {
          throw new AppError(`Task ${task.taskNumber} coordinates changed since route preview`, 409, ErrorCodes.CONFLICT);
        }
      }

      // 9. Verify plan hash integrity
      const expectedHash = computePlanHash({
        branchId: plan.branchId,
        deliveryType: plan.deliveryType,
        orderedStops,
        routingProvider: plan.routingProvider,
        totalDistanceMeters: plan.totalDistanceMeters,
        totalDurationSeconds: plan.totalDurationSeconds,
      });
      if (plan.planHash && plan.planHash !== expectedHash) {
        throw new AppError('Batch route plan snapshot does not match computed hash; re-preview required', 409, ErrorCodes.CONFLICT);
      }

      // 10. Create DeliveryBatch
      const now = new Date();
      const firstBranch = taskById.get(orderedStops[0].taskId).branch;
      const batch = await tx.deliveryBatch.create({
        data: {
          batchNumber: this._generateBatchNumber(),
          branchId: plan.branchId,
          districtId: firstBranch?.district?.id || plan.districtId || null,
          assignedPartnerId: partnerId,
          createdByUserId: actorContext?.userId || null,
          status: 'ASSIGNED',
          deliveryType: plan.deliveryType || 'STANDARD',
          providerName: 'WYNKIE_FLEET',
          routingProvider: plan.routingProvider || cfg.routingProvider,
          routingProfile: plan.routingProfile || cfg.osrmProfile,
          routingVersion: plan.routingVersion || cfg.routingVersion,
          h3Resolution: plan.h3Resolution || cfg.h3Resolution,
          totalDistanceMeters: Math.round(Number(plan.totalDistanceMeters)),
          totalDurationSeconds: Math.round(Number(plan.totalDurationSeconds)),
          individualDistanceMeters: plan.individualDistanceMeters != null ? Math.round(Number(plan.individualDistanceMeters)) : null,
          individualDurationSeconds: plan.individualDurationSeconds != null ? Math.round(Number(plan.individualDurationSeconds)) : null,
          savingsDistanceMeters: plan.savingsDistanceMeters != null ? Math.round(Number(plan.savingsDistanceMeters)) : null,
          savingsDurationSeconds: plan.savingsDurationSeconds != null ? Math.round(Number(plan.savingsDurationSeconds)) : null,
          routeGeometry: plan.routeGeometry || null,
          planSnapshot: {
            planHash: expectedHash,
            solver: plan.solver || 'exact-bounded-js-v1',
            isRoadEstimate: true,
            stops: orderedStops,
          },
          idempotencyKey,
          assignedAt: now,
        },
      });

      // 11 & 12. Create DeliveryBatchTask memberships & assign all DeliveryTasks to same partner
      let cumulativeSeconds = 0;
      for (const stop of orderedStops) {
        cumulativeSeconds += Math.round(Number(stop.legDurationSeconds || 0));
        const eta = new Date(now.getTime() + cumulativeSeconds * 1000);

        await tx.deliveryBatchTask.create({
          data: {
            batchId: batch.id,
            deliveryTaskId: stop.taskId,
            stopSequence: stop.stopSequence,
            legDistanceMeters: Math.round(Number(stop.legDistanceMeters || 0)),
            legDurationSeconds: Math.round(Number(stop.legDurationSeconds || 0)),
            estimatedArrivalAt: eta,
            membershipStatus: 'ACTIVE',
            isActive: true,
            h3Cell: stop.h3Cell || null,
          },
        });

        await tx.deliveryTask.update({
          where: { id: stop.taskId },
          data: {
            assignedRiderId: partnerId,
            taskStatus: 'ASSIGNED',
            estimatedDeliveryAt: eta,
            updatedAt: now,
          },
        });

        await tx.deliveryTrackingEvent.create({
          data: {
            deliveryTaskId: stop.taskId,
            eventType: 'BATCH_ASSIGNED',
            status: 'ASSIGNED',
            description: `Assigned to smart delivery batch ${batch.batchNumber} (stop #${stop.stopSequence})`,
            metadata: { batchId: batch.id, stopSequence: stop.stopSequence },
          },
        });
      }

      // 13. SecurityAuditLog
      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext?.userId || null,
          actorRole: actorContext?.activeRole || 'DISPATCHER',
          action: 'DELIVERY_BATCH_CONFIRMED',
          targetEntityType: 'DELIVERY_BATCH',
          targetEntityId: batch.id,
          changes: {
            batchNumber: batch.batchNumber,
            branchId: batch.branchId,
            partnerId,
            taskIds: sortedTaskIds,
            routingProvider: batch.routingProvider,
            totalDistanceMeters: batch.totalDistanceMeters,
            totalDurationSeconds: batch.totalDurationSeconds,
          },
        },
      });

      // 14. TransactionalOutboxEvent
      await this._enqueueOutbox(tx, {
        aggregateType: 'DELIVERY_BATCH',
        aggregateId: batch.id,
        eventType: 'DELIVERY_BATCH_ASSIGNED',
        idempotencyKey: `DELIVERY_BATCH_ASSIGNED:${batch.id}`,
        payload: {
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          partnerId,
          branchId: batch.branchId,
          stopCount: orderedStops.length,
          totalDistanceMeters: batch.totalDistanceMeters,
          totalDurationSeconds: batch.totalDurationSeconds,
        },
      });

      const fullBatch = await tx.deliveryBatch.findUnique({
        where: { id: batch.id },
        include: {
          batchTasks: {
            orderBy: { stopSequence: 'asc' },
            include: { deliveryTask: { select: { id: true, taskNumber: true, taskStatus: true, assignedRiderId: true } } },
          },
        },
      });

      return { batch: fullBatch, idempotentReplay: false };
    });
  }

  async cancelBatchAtomic({ actorContext, batchId, reason }) {
    if (!reason || String(reason).trim().length < 3) {
      throw new AppError('Cancellation reason is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM delivery_batches WHERE id = ${batchId}::uuid FOR UPDATE`;
      }
      const batch = await tx.deliveryBatch.findUnique({
        where: { id: batchId },
        include: { batchTasks: { where: { isActive: true }, include: { deliveryTask: true } } },
      });
      if (!batch) {
        throw new AppError('Delivery batch not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (['COMPLETED', 'CANCELLED'].includes(batch.status)) {
        throw new AppError(`Cannot cancel batch in terminal status ${batch.status}`, 409, ErrorCodes.CONFLICT);
      }

      const now = new Date();
      for (const membership of batch.batchTasks) {
        if (['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'HANDOVER_VERIFIED_PAYMENT_PENDING', 'DELIVERED'].includes(membership.deliveryTask?.taskStatus)) {
          throw new AppError(
            `Cannot cancel batch while task ${membership.deliveryTask.taskNumber} is ${membership.deliveryTask.taskStatus}`,
            409,
            ErrorCodes.CONFLICT
          );
        }
      }

      const updatedBatch = await tx.deliveryBatch.update({
        where: { id: batchId },
        data: {
          status: 'CANCELLED',
          cancellationReason: String(reason).trim(),
          cancelledAt: now,
          updatedAt: now,
        },
      });

      await tx.deliveryBatchTask.updateMany({
        where: { batchId, isActive: true },
        data: {
          membershipStatus: 'CANCELLED',
          isActive: false,
          removedAt: now,
        },
      });

      const taskIds = batch.batchTasks.map((m) => m.deliveryTaskId);
      if (taskIds.length > 0) {
        await tx.deliveryTask.updateMany({
          where: { id: { in: taskIds }, taskStatus: { in: ['ASSIGNED', 'ACCEPTED', 'AT_PICKUP'] } },
          data: {
            assignedRiderId: null,
            taskStatus: 'ASSIGNED',
            updatedAt: now,
          },
        });
      }

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext?.userId || null,
          actorRole: actorContext?.activeRole || 'DISPATCHER',
          action: 'DELIVERY_BATCH_CANCELLED',
          targetEntityType: 'DELIVERY_BATCH',
          targetEntityId: batchId,
          changes: { fromStatus: batch.status, toStatus: 'CANCELLED', reason: String(reason).trim(), releasedTaskIds: taskIds },
        },
      });

      await this._enqueueOutbox(tx, {
        aggregateType: 'DELIVERY_BATCH',
        aggregateId: batchId,
        eventType: 'DELIVERY_BATCH_CANCELLED',
        idempotencyKey: `DELIVERY_BATCH_CANCELLED:${batchId}`,
        payload: {
          batchId,
          batchNumber: batch.batchNumber,
          partnerId: batch.assignedPartnerId,
          reason: String(reason).trim(),
        },
      });

      return updatedBatch;
    });
  }

  /**
   * Called after an individual DeliveryTask reaches DELIVERED.
   * Marks its batch membership COMPLETED and completes the batch ONLY when
   * every active task in the batch is in a terminal state.
   */
  async syncBatchCompletionForTask({ taskId, tx = null }) {
    const client = tx || this.prisma;
    if (!client?.deliveryBatchTask || typeof client.deliveryBatchTask.findFirst !== 'function') {
      return null;
    }
    const activeMembership = await client.deliveryBatchTask.findFirst({
      where: { deliveryTaskId: taskId, isActive: true },
    });
    if (!activeMembership) return null;

    const now = new Date();
    await client.deliveryBatchTask.update({
      where: { id: activeMembership.id },
      data: {
        membershipStatus: 'COMPLETED',
        isActive: false,
        completedAt: now,
      },
    });

    const remainingActive = await client.deliveryBatchTask.count({
      where: { batchId: activeMembership.batchId, isActive: true },
    });
    if (remainingActive === 0) {
      await client.deliveryBatch.update({
        where: { id: activeMembership.batchId },
        data: {
          status: 'COMPLETED',
          completedAt: now,
          updatedAt: now,
        },
      });
      return { batchId: activeMembership.batchId, batchCompleted: true };
    }

    return { batchId: activeMembership.batchId, batchCompleted: false };
  }
}

module.exports = DeliveryBatchRepository;

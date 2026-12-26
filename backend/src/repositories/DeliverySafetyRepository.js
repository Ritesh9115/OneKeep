// =========================================================================
// WYNKIE Smart Delivery — Phase 4C Ratings, Support Tickets & SOS Incidents
// =========================================================================

const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { isValidLatLng } = require('../infrastructure/routing/routing-provider.interface');

const STAFF_SUPPORT_ROLES = new Set([
  'CORE_ADMIN',
  'REGIONAL_ADMIN',
  'DISTRICT_ADMIN',
  'CUSTOMER_CARE_SUPERVISOR',
  'CUSTOMER_CARE_AGENT',
]);

class DeliverySafetyRepository {
  constructor(prisma = null) {
    this._prisma = prisma;
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  _genRef(prefix) {
    return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  }

  _isStaff(actorContext) {
    const roles = Array.isArray(actorContext?.roles) ? actorContext.roles : [];
    return STAFF_SUPPORT_ROLES.has(actorContext?.activeRole) || roles.some((r) => STAFF_SUPPORT_ROLES.has(r));
  }

  _buildStaffGeoWhere(actorContext) {
    const role = actorContext?.activeRole;
    if (role === 'CORE_ADMIN') return {};
    if (role === 'DISTRICT_ADMIN') {
      return { districtId: actorContext.districtId || '00000000-0000-0000-0000-000000000000' };
    }
    if (role === 'REGIONAL_ADMIN') {
      return { district: { regionId: actorContext.regionId || '00000000-0000-0000-0000-000000000000' } };
    }
    if (role === 'CUSTOMER_CARE_SUPERVISOR' || role === 'CUSTOMER_CARE_AGENT') {
      if (actorContext.districtId) return { districtId: actorContext.districtId };
      if (actorContext.regionId) return { district: { regionId: actorContext.regionId } };
      if (actorContext.scopeLevel === 'GLOBAL') return {};
      return { districtId: '00000000-0000-0000-0000-000000000000' };
    }
    return { districtId: '00000000-0000-0000-0000-000000000000' };
  }

  async _resolveAuthorizedResponders(tx, { districtId = null, regionId = null } = {}) {
    if (!tx?.employee?.findMany) return [];
    const assignmentFilters = [{ roleCode: 'CORE_ADMIN', isActive: true }];
    if (districtId) {
      assignmentFilters.push({ roleCode: 'DISTRICT_ADMIN', districtId, isActive: true });
      assignmentFilters.push({ roleCode: 'CUSTOMER_CARE_SUPERVISOR', districtId, isActive: true });
    }
    if (regionId) {
      assignmentFilters.push({ roleCode: 'REGIONAL_ADMIN', regionId, isActive: true });
      assignmentFilters.push({ roleCode: 'CUSTOMER_CARE_SUPERVISOR', regionId, isActive: true });
    }
    assignmentFilters.push({
      roleCode: 'CUSTOMER_CARE_SUPERVISOR',
      scopeLevel: 'GLOBAL',
      isActive: true,
    });

    const employees = await tx.employee.findMany({
      where: {
        status: 'ACTIVE',
        assignments: { some: { OR: assignmentFilters } },
      },
      select: { userId: true, primaryRole: true },
    });

    const seen = new Set();
    const responders = [];
    for (const emp of employees) {
      if (emp?.userId && !seen.has(emp.userId)) {
        seen.add(emp.userId);
        responders.push({ userId: emp.userId, roleCode: emp.primaryRole });
      }
    }
    return responders;
  }

  async _assertTaskAndBatchOwnership(tx, { reporterUserId, reporterRole, vendorId = null, deliveryTaskId = null, batchId = null }) {
    let districtId = null;
    let regionId = null;
    const cleanRole = String(reporterRole || '').toUpperCase();

    if (deliveryTaskId) {
      const task = await tx.deliveryTask.findUnique({
        where: { id: deliveryTaskId },
        include: {
          branch: { select: { district: { select: { id: true, regionId: true } } } },
          vendorOrder: {
            select: {
              vendorId: true,
              customerOrder: { select: { userId: true } },
            },
          },
        },
      });
      if (!task) {
        throw new AppError('Forbidden: delivery task reference is not authorized', 403, ErrorCodes.FORBIDDEN);
      }
      const customerUserId = task.vendorOrder?.customerOrder?.userId || null;
      const taskVendorId = task.vendorOrder?.vendorId || null;
      const isAuthorized =
        cleanRole === 'DELIVERY_PARTNER'
          ? task.assignedRiderId === reporterUserId
          : cleanRole.startsWith('VENDOR')
            ? Boolean(vendorId && taskVendorId === vendorId)
            : customerUserId === reporterUserId;
      if (!isAuthorized) {
        throw new AppError('Forbidden: delivery task reference is not authorized', 403, ErrorCodes.FORBIDDEN);
      }
      districtId = task.branch?.district?.id || null;
      regionId = task.branch?.district?.regionId || null;
    }

    if (batchId) {
      const batch = await tx.deliveryBatch.findUnique({
        where: { id: batchId },
        include: {
          district: { select: { id: true, regionId: true } },
          batchTasks: {
            select: {
              deliveryTaskId: true,
              deliveryTask: {
                select: {
                  assignedRiderId: true,
                  vendorOrder: { select: { vendorId: true, customerOrder: { select: { userId: true } } } },
                },
              },
            },
          },
        },
      });
      if (!batch) {
        throw new AppError('Forbidden: delivery batch reference is not authorized', 403, ErrorCodes.FORBIDDEN);
      }
      if (deliveryTaskId && !batch.batchTasks.some((bt) => bt.deliveryTaskId === deliveryTaskId)) {
        throw new AppError('Forbidden: delivery task does not belong to specified batch', 403, ErrorCodes.FORBIDDEN);
      }
      const isBatchAuthorized =
        cleanRole === 'DELIVERY_PARTNER'
          ? batch.assignedPartnerId === reporterUserId || batch.batchTasks.some((bt) => bt.deliveryTask?.assignedRiderId === reporterUserId)
          : cleanRole.startsWith('VENDOR')
            ? Boolean(vendorId && batch.batchTasks.some((bt) => bt.deliveryTask?.vendorOrder?.vendorId === vendorId))
            : batch.batchTasks.some((bt) => bt.deliveryTask?.vendorOrder?.customerOrder?.userId === reporterUserId);
      if (!isBatchAuthorized) {
        throw new AppError('Forbidden: delivery batch reference is not authorized', 403, ErrorCodes.FORBIDDEN);
      }
      districtId = districtId || batch.districtId || batch.district?.id || null;
      regionId = regionId || batch.district?.regionId || null;
    }

    if (!districtId && cleanRole === 'DELIVERY_PARTNER' && tx.deliveryPartnerProfile?.findUnique) {
      const profile = await tx.deliveryPartnerProfile.findUnique({
        where: { userId: reporterUserId },
        include: { primaryDistrict: { select: { id: true, regionId: true } } },
      });
      districtId = profile?.primaryDistrictId || null;
      regionId = profile?.primaryDistrict?.regionId || null;
    }

    return { districtId, regionId };
  }

  // =========================================================================
  // 1. THREE-WAY DELIVERY RATINGS
  // =========================================================================

  async submitRating({
    raterUserId,
    deliveryTaskId,
    ratingDirection,
    score,
    categories = null,
    feedback = null,
    vendorId = null,
  }) {
    if (!raterUserId) throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    const cleanDir = String(ratingDirection || '').toUpperCase();
    if (!['CUSTOMER_TO_PARTNER', 'VENDOR_TO_PARTNER', 'PARTNER_TO_CUSTOMER', 'PARTNER_TO_VENDOR'].includes(cleanDir)) {
      throw new AppError('Invalid ratingDirection', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const intScore = Number(score);
    if (!Number.isInteger(intScore) || intScore < 1 || intScore > 5) {
      throw new AppError('Rating score must be an integer between 1 and 5', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const task = await tx.deliveryTask.findUnique({
        where: { id: deliveryTaskId },
        include: {
          vendorOrder: {
            select: {
              id: true,
              vendorId: true,
              customerOrder: { select: { userId: true } },
            },
          },
        },
      });
      if (!task) throw new AppError('Delivery task not found', 404, ErrorCodes.NOT_FOUND);
      if (task.taskStatus !== 'DELIVERED') {
        throw new AppError('Ratings are only allowed after delivery completion (DELIVERED)', 409, ErrorCodes.CONFLICT);
      }

      const customerId = task.vendorOrder?.customerOrder?.userId || null;
      const taskVendorId = task.vendorOrder?.vendorId || null;
      const partnerId = task.assignedRiderId || null;

      let rateeUserId = null;
      let targetVendorId = null;

      if (cleanDir === 'CUSTOMER_TO_PARTNER') {
        if (!customerId || raterUserId !== customerId) {
          throw new AppError('Forbidden: only the order customer may submit CUSTOMER_TO_PARTNER rating', 403, ErrorCodes.FORBIDDEN);
        }
        if (!partnerId) throw new AppError('No partner assigned to this task', 409, ErrorCodes.CONFLICT);
        rateeUserId = partnerId;
      } else if (cleanDir === 'VENDOR_TO_PARTNER') {
        if (!vendorId || vendorId !== taskVendorId) {
          throw new AppError('Forbidden: only the order vendor may submit VENDOR_TO_PARTNER rating', 403, ErrorCodes.FORBIDDEN);
        }
        if (!partnerId) throw new AppError('No partner assigned to this task', 409, ErrorCodes.CONFLICT);
        rateeUserId = partnerId;
        targetVendorId = taskVendorId;
      } else if (cleanDir === 'PARTNER_TO_CUSTOMER') {
        if (!partnerId || raterUserId !== partnerId) {
          throw new AppError('Forbidden: only the assigned partner may submit PARTNER_TO_CUSTOMER rating', 403, ErrorCodes.FORBIDDEN);
        }
        rateeUserId = customerId;
      } else if (cleanDir === 'PARTNER_TO_VENDOR') {
        if (!partnerId || raterUserId !== partnerId) {
          throw new AppError('Forbidden: only the assigned partner may submit PARTNER_TO_VENDOR rating', 403, ErrorCodes.FORBIDDEN);
        }
        targetVendorId = taskVendorId;
      }

      if (rateeUserId && rateeUserId === raterUserId) {
        throw new AppError('Self-rating is forbidden', 403, ErrorCodes.FORBIDDEN);
      }

      try {
        const rating = await tx.deliveryRating.create({
          data: {
            deliveryTaskId,
            raterUserId,
            rateeUserId,
            vendorId: targetVendorId,
            ratingDirection: cleanDir,
            score: intScore,
            categories: categories || null,
            feedback: feedback ? String(feedback).trim().slice(0, 1000) : null,
            moderationStatus: 'PUBLISHED',
          },
        });
        return rating;
      } catch (err) {
        if (err?.code === 'P2002') {
          throw new AppError('You have already submitted a rating for this delivery relationship', 409, ErrorCodes.CONFLICT);
        }
        throw err;
      }
    });
  }

  async getPartnerRatingAggregate({ partnerId }) {
    const agg = await this.prisma.deliveryRating.aggregate({
      where: { rateeUserId: partnerId, moderationStatus: 'PUBLISHED' },
      _avg: { score: true },
      _count: { id: true },
    });
    return {
      partnerId,
      averageScore: agg._avg?.score != null ? Math.round(Number(agg._avg.score) * 100) / 100 : null,
      totalRatings: agg._count?.id || 0,
    };
  }

  async moderateRating({ actorContext, ratingId, moderationStatus, reason }) {
    if (!['CORE_ADMIN', 'REGIONAL_ADMIN', 'CUSTOMER_CARE_SUPERVISOR'].includes(actorContext?.activeRole)) {
      throw new AppError('Forbidden: rating moderation requires Admin or Supervisor authority', 403, ErrorCodes.FORBIDDEN);
    }
    const cleanStatus = String(moderationStatus || '').toUpperCase();
    if (!['PUBLISHED', 'HIDDEN', 'FLAGGED'].includes(cleanStatus)) {
      throw new AppError('moderationStatus must be PUBLISHED, HIDDEN, or FLAGGED', 400, ErrorCodes.VALIDATION_ERROR);
    }
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.deliveryRating.findUnique({ where: { id: ratingId } });
      if (!existing) throw new AppError('Rating not found', 404, ErrorCodes.NOT_FOUND);
      const updated = await tx.deliveryRating.update({
        where: { id: ratingId },
        data: {
          moderationStatus: cleanStatus,
          moderationReason: reason ? String(reason).trim() : null,
          moderatedByUserId: actorContext.userId,
          moderatedAt: new Date(),
        },
      });
      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: `DELIVERY_RATING_${cleanStatus}`,
          targetEntityType: 'DELIVERY_RATING',
          targetEntityId: ratingId,
          changes: { fromStatus: existing.moderationStatus, toStatus: cleanStatus, reason: reason || null },
        },
      });
      return updated;
    });
  }

  // =========================================================================
  // 2. DELIVERY SUPPORT TICKETS
  // =========================================================================

  async createTicket({
    reporterUserId,
    reporterRole = 'CUSTOMER',
    vendorId = null,
    deliveryTaskId = null,
    batchId = null,
    category = 'OTHER',
    priority = 'MEDIUM',
    subject,
    description,
    attachmentMediaIds = [],
  }) {
    if (!reporterUserId) throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    if (!subject || !description) {
      throw new AppError('subject and description are required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const safeMediaIds = Array.isArray(attachmentMediaIds) ? attachmentMediaIds.filter(Boolean) : [];
      for (const mediaId of safeMediaIds) {
        const asset = await tx.mediaAsset.findUnique({
          where: { id: mediaId },
          select: { id: true, uploadedByUserId: true },
        });
        if (!asset || asset.uploadedByUserId !== reporterUserId) {
          throw new AppError('Forbidden: attachment media asset must be owned by the reporter', 403, ErrorCodes.FORBIDDEN);
        }
      }

      const { districtId, regionId } = await this._assertTaskAndBatchOwnership(tx, {
        reporterUserId,
        reporterRole,
        vendorId,
        deliveryTaskId,
        batchId,
      });

      const cleanPriority = String(priority).toUpperCase();
      const ticket = await tx.deliverySupportTicket.create({
        data: {
          ticketNumber: this._genRef('DST'),
          reporterUserId,
          reporterRole: String(reporterRole).toUpperCase(),
          vendorId,
          deliveryTaskId,
          batchId,
          districtId,
          category: String(category).toUpperCase(),
          priority: cleanPriority,
          status: 'OPEN',
          subject: String(subject).trim().slice(0, 200),
          description: String(description).trim(),
          attachmentMediaIds: safeMediaIds.length > 0 ? safeMediaIds : null,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: reporterUserId,
          actorRole: String(reporterRole).toUpperCase(),
          action: 'DELIVERY_SUPPORT_TICKET_CREATED',
          targetEntityType: 'DELIVERY_SUPPORT_TICKET',
          targetEntityId: ticket.id,
          changes: { ticketNumber: ticket.ticketNumber, category: ticket.category, priority: ticket.priority },
        },
      });

      if (['HIGH', 'URGENT'].includes(cleanPriority) && tx.transactionalOutboxEvent?.create) {
        const staffResponders = await this._resolveAuthorizedResponders(tx, { districtId, regionId });
        if (staffResponders.length > 0) {
          await tx.transactionalOutboxEvent.create({
            data: {
              aggregateType: 'DELIVERY_SUPPORT_TICKET',
              aggregateId: ticket.id,
              eventType: 'DELIVERY_SUPPORT_TICKET_CREATED',
              idempotencyKey: `DELIVERY_SUPPORT_TICKET_CREATED:${ticket.id}`,
              payload: {
                ticketId: ticket.id,
                ticketNumber: ticket.ticketNumber,
                priority: cleanPriority,
                districtId,
                recipientUserIds: staffResponders.map((r) => r.userId),
                title: `[${cleanPriority}] Delivery Support Ticket ${ticket.ticketNumber}`,
                body: `New ${cleanPriority} ticket (${ticket.category}): ${ticket.subject}`,
                actionUrl: '/intelligence/delivery',
              },
              status: 'PENDING',
              attemptCount: 0,
              maxAttempts: 5,
              nextRetryAt: new Date(),
            },
          });
        }
      }

      return ticket;
    });
  }

  async _assertTicketAccess(actorContext, ticket) {
    if (!ticket) throw new AppError('Support ticket not found', 404, ErrorCodes.NOT_FOUND);
    if (this._isStaff(actorContext)) {
      const role = actorContext.activeRole;
      if (role === 'CORE_ADMIN') return;
      if (role === 'DISTRICT_ADMIN') {
        if (!actorContext.districtId || ticket.districtId !== actorContext.districtId) {
          throw new AppError('Forbidden: ticket outside District Admin scope', 403, ErrorCodes.FORBIDDEN);
        }
        return;
      }
      if (role === 'REGIONAL_ADMIN') {
        const ticketRegionId = ticket.district?.regionId || null;
        if (!actorContext.regionId || ticketRegionId !== actorContext.regionId) {
          throw new AppError('Forbidden: ticket outside Regional Admin scope', 403, ErrorCodes.FORBIDDEN);
        }
        return;
      }
      if (role === 'CUSTOMER_CARE_SUPERVISOR' || role === 'CUSTOMER_CARE_AGENT') {
        if (actorContext.districtId) {
          if (ticket.districtId !== actorContext.districtId) {
            throw new AppError('Forbidden: ticket outside Customer Care district scope', 403, ErrorCodes.FORBIDDEN);
          }
          return;
        }
        if (actorContext.regionId) {
          if (ticket.district?.regionId !== actorContext.regionId) {
            throw new AppError('Forbidden: ticket outside Customer Care region scope', 403, ErrorCodes.FORBIDDEN);
          }
          return;
        }
        if (actorContext.scopeLevel === 'GLOBAL') return;
        throw new AppError('Forbidden: Customer Care scope missing', 403, ErrorCodes.FORBIDDEN);
      }
      throw new AppError('Forbidden: insufficient staff scope', 403, ErrorCodes.FORBIDDEN);
    }
    if (ticket.reporterUserId === actorContext?.userId) return;
    if (actorContext?.vendorId && ticket.vendorId === actorContext.vendorId) return;
    throw new AppError('Forbidden: cannot access another user or vendor support ticket', 403, ErrorCodes.FORBIDDEN);
  }

  async listTicketsForStaff({ actorContext, status = null, priority = null, page = 1, limit = 20 } = {}) {
    if (!this._isStaff(actorContext)) {
      throw new AppError('Forbidden: support staff or admin authority required', 403, ErrorCodes.FORBIDDEN);
    }
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
    const where = { ...this._buildStaffGeoWhere(actorContext) };
    if (status) where.status = String(status).toUpperCase();
    if (priority) where.priority = String(priority).toUpperCase();

    const [tickets, total] = await Promise.all([
      this.prisma.deliverySupportTicket.findMany({
        where,
        include: {
          district: { select: { id: true, name: true, districtCode: true, regionId: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
      this.prisma.deliverySupportTicket.count({ where }),
    ]);

    return {
      tickets,
      pagination: { page: safePage, limit: safeLimit, total },
    };
  }

  async getTicket({ actorContext, ticketId }) {
    const ticket = await this.prisma.deliverySupportTicket.findUnique({
      where: { id: ticketId },
      include: {
        district: { select: { id: true, name: true, regionId: true } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    await this._assertTicketAccess(actorContext, ticket);
    const isStaff = this._isStaff(actorContext);
    return {
      ...ticket,
      // Strictly strip internal support notes from non-staff actors
      messages: (ticket.messages || []).filter((m) => isStaff || !m.isInternalNote),
    };
  }

  async addTicketMessage({ actorContext, ticketId, body, isInternalNote = false, attachmentMediaId = null }) {
    if (!body || !String(body).trim()) {
      throw new AppError('Message body is required', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const isStaff = this._isStaff(actorContext);
    if (isInternalNote && !isStaff) {
      throw new AppError('Forbidden: only support staff or admins may post internal notes', 403, ErrorCodes.FORBIDDEN);
    }

    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.deliverySupportTicket.findUnique({
        where: { id: ticketId },
        include: { district: { select: { id: true, regionId: true } } },
      });
      await this._assertTicketAccess(actorContext, ticket);

      if (attachmentMediaId) {
        const asset = await tx.mediaAsset.findUnique({
          where: { id: attachmentMediaId },
          select: { id: true, uploadedByUserId: true },
        });
        if (!asset || asset.uploadedByUserId !== actorContext.userId) {
          throw new AppError('Forbidden: attachment must belong to message sender', 403, ErrorCodes.FORBIDDEN);
        }
      }

      return tx.deliverySupportMessage.create({
        data: {
          ticketId,
          senderUserId: actorContext.userId,
          senderRole: actorContext.activeRole || 'USER',
          body: String(body).trim(),
          isInternalNote: Boolean(isInternalNote && isStaff),
          attachmentMediaId,
        },
      });
    });
  }

  async updateTicketStatus({ actorContext, ticketId, status, assignedToUserId = null, resolutionSummary = null }) {
    const cleanStatus = String(status || '').toUpperCase();
    if (!['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'REOPENED'].includes(cleanStatus)) {
      throw new AppError('Invalid ticket status', 400, ErrorCodes.VALIDATION_ERROR);
    }
    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.deliverySupportTicket.findUnique({
        where: { id: ticketId },
        include: { district: { select: { id: true, regionId: true } } },
      });
      await this._assertTicketAccess(actorContext, ticket);

      const isStaff = this._isStaff(actorContext);
      if (!isStaff && !(cleanStatus === 'REOPENED' && ['RESOLVED', 'CLOSED'].includes(ticket.status))) {
        throw new AppError('Forbidden: only support staff may transition ticket status', 403, ErrorCodes.FORBIDDEN);
      }

      if (assignedToUserId) {
        if (!isStaff) {
          throw new AppError('Forbidden: only support staff may assign tickets', 403, ErrorCodes.FORBIDDEN);
        }
        const assignee = await tx.employee.findUnique({
          where: { userId: assignedToUserId },
          select: { userId: true, status: true, primaryRole: true },
        });
        if (!assignee || assignee.status !== 'ACTIVE' || !STAFF_SUPPORT_ROLES.has(assignee.primaryRole)) {
          throw new AppError('Invalid assignee: must be an active authorized support or admin employee', 400, ErrorCodes.VALIDATION_ERROR);
        }
      }

      const now = new Date();
      const updated = await tx.deliverySupportTicket.update({
        where: { id: ticketId },
        data: {
          status: cleanStatus,
          ...(assignedToUserId ? { assignedToUserId } : {}),
          ...(resolutionSummary ? { resolutionSummary: String(resolutionSummary).trim() } : {}),
          ...(cleanStatus === 'RESOLVED' ? { resolvedAt: now } : {}),
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole || 'USER',
          action: `DELIVERY_SUPPORT_TICKET_${cleanStatus}`,
          targetEntityType: 'DELIVERY_SUPPORT_TICKET',
          targetEntityId: ticketId,
          changes: { fromStatus: ticket.status, toStatus: cleanStatus, assignedToUserId: assignedToUserId || undefined },
        },
      });

      if (tx.transactionalOutboxEvent?.create && ticket.reporterUserId) {
        await tx.transactionalOutboxEvent.create({
          data: {
            aggregateType: 'DELIVERY_SUPPORT_TICKET',
            aggregateId: ticketId,
            eventType: 'DELIVERY_SUPPORT_TICKET_UPDATED',
            idempotencyKey: `DELIVERY_SUPPORT_TICKET_UPDATED:${ticketId}:${cleanStatus}:${now.getTime()}`,
            payload: {
              recipientUserId: ticket.reporterUserId,
              ticketId,
              ticketNumber: ticket.ticketNumber,
              status: cleanStatus,
              title: `Support Ticket ${ticket.ticketNumber}: ${cleanStatus}`,
              body: `Your support ticket status changed from ${ticket.status} to ${cleanStatus}.`,
            },
            status: 'PENDING',
            attemptCount: 0,
            maxAttempts: 5,
            nextRetryAt: now,
          },
        });
      }

      return updated;
    });
  }

  // =========================================================================
  // 3. SOS & INCIDENT ESCALATION
  // =========================================================================

  async triggerSosIncident({
    reporterUserId,
    reporterRole = 'DELIVERY_PARTNER',
    incidentType = 'PARTNER_SOS',
    severity = 'CRITICAL',
    deliveryTaskId = null,
    batchId = null,
    latitude = null,
    longitude = null,
    description,
    idempotencyKey,
  }) {
    if (!reporterUserId) throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    if (!idempotencyKey || String(idempotencyKey).trim().length < 8) {
      throw new AppError('A valid idempotencyKey (min 8 chars) is required for SOS alerts', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const existingByKey = await tx.deliverySafetyIncident.findUnique({ where: { idempotencyKey } });
      if (existingByKey) {
        return { incident: existingByKey, duplicateSuppressed: true };
      }

      // Duplicate open SOS protection within 5 minutes for same reporter + task
      const recentCutoff = new Date(Date.now() - 5 * 60 * 1000);
      const activeDup = await tx.deliverySafetyIncident.findFirst({
        where: {
          reporterUserId,
          deliveryTaskId: deliveryTaskId || null,
          status: { in: ['OPEN', 'ACKNOWLEDGED', 'ESCALATED'] },
          createdAt: { gte: recentCutoff },
        },
      });
      if (activeDup) {
        return { incident: activeDup, duplicateSuppressed: true };
      }

      const { districtId, regionId } = await this._assertTaskAndBatchOwnership(tx, {
        reporterUserId,
        reporterRole,
        deliveryTaskId,
        batchId,
      });

      const hasCoords = latitude != null && longitude != null && isValidLatLng(latitude, longitude);
      const incident = await tx.deliverySafetyIncident.create({
        data: {
          incidentNumber: this._genRef('SOS'),
          reporterUserId,
          reporterRole: String(reporterRole).toUpperCase(),
          incidentType: String(incidentType).toUpperCase(),
          severity: String(severity).toUpperCase() === 'HIGH' ? 'HIGH' : 'CRITICAL',
          status: 'OPEN',
          deliveryTaskId,
          batchId,
          districtId,
          latitude: hasCoords ? new Prisma.Decimal(latitude) : null,
          longitude: hasCoords ? new Prisma.Decimal(longitude) : null,
          description: String(description || 'Emergency SOS triggered').trim(),
          idempotencyKey,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: reporterUserId,
          actorRole: String(reporterRole).toUpperCase(),
          action: 'DELIVERY_SOS_INCIDENT_TRIGGERED',
          targetEntityType: 'DELIVERY_SAFETY_INCIDENT',
          targetEntityId: incident.id,
          changes: { incidentNumber: incident.incidentNumber, incidentType: incident.incidentType, severity: incident.severity },
        },
      });

      const responders = await this._resolveAuthorizedResponders(tx, { districtId, regionId });
      let outboxEvent = null;
      if (tx.transactionalOutboxEvent?.create) {
        outboxEvent = await tx.transactionalOutboxEvent.create({
          data: {
            aggregateType: 'DELIVERY_SAFETY_INCIDENT',
            aggregateId: incident.id,
            eventType: 'DELIVERY_SOS_ALERT',
            idempotencyKey: `DELIVERY_SOS_ALERT:${incident.id}`,
            payload: {
              incidentId: incident.id,
              incidentNumber: incident.incidentNumber,
              incidentType: incident.incidentType,
              severity: incident.severity,
              districtId,
              recipientUserIds: responders.map((r) => r.userId),
              title: `URGENT SOS: ${incident.incidentNumber}`,
              body: `Safety alert (${incident.incidentType}) reported in authorized scope. Open Admin Delivery Operations to review and acknowledge.`,
              actionUrl: '/intelligence/delivery',
            },
            status: 'PENDING',
            attemptCount: 0,
            maxAttempts: 5,
            nextRetryAt: new Date(),
          },
        });
      }

      return {
        incident,
        duplicateSuppressed: false,
        respondersResolvedCount: responders.length,
        notificationStatus: responders.length > 0 ? 'QUEUED_FOR_RESPONDERS' : 'NO_RESPONDERS_CONFIGURED',
        outboxEventId: outboxEvent?.id || null,
      };
    });
  }

  async listIncidentsForAdmin({ actorContext, status = null } = {}) {
    if (!this._isStaff(actorContext)) {
      throw new AppError('Forbidden: authorized responder or admin authority required', 403, ErrorCodes.FORBIDDEN);
    }
    const where = { ...this._buildStaffGeoWhere(actorContext) };
    if (status) where.status = String(status).toUpperCase();
    return this.prisma.deliverySafetyIncident.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async updateIncidentStatus({ actorContext, incidentId, status, resolutionNotes = null }) {
    if (!this._isStaff(actorContext)) {
      throw new AppError('Forbidden: authorized responder or admin authority required', 403, ErrorCodes.FORBIDDEN);
    }
    const cleanStatus = String(status || '').toUpperCase();
    if (!['ACKNOWLEDGED', 'ESCALATED', 'RESOLVED', 'CLOSED'].includes(cleanStatus)) {
      throw new AppError('Invalid incident status transition', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const incident = await tx.deliverySafetyIncident.findUnique({
        where: { id: incidentId },
        include: { district: { select: { id: true, regionId: true } } },
      });
      if (!incident) throw new AppError('Safety incident not found', 404, ErrorCodes.NOT_FOUND);
      if (actorContext.activeRole === 'DISTRICT_ADMIN' && (!actorContext.districtId || incident.districtId !== actorContext.districtId)) {
        throw new AppError('Forbidden: incident outside District Admin scope', 403, ErrorCodes.FORBIDDEN);
      }
      if (actorContext.activeRole === 'REGIONAL_ADMIN' && (!actorContext.regionId || incident.district?.regionId !== actorContext.regionId)) {
        throw new AppError('Forbidden: incident outside Regional Admin scope', 403, ErrorCodes.FORBIDDEN);
      }
      if (
        ['CUSTOMER_CARE_SUPERVISOR', 'CUSTOMER_CARE_AGENT'].includes(actorContext.activeRole) &&
        actorContext.scopeLevel !== 'GLOBAL'
      ) {
        if (actorContext.districtId && incident.districtId !== actorContext.districtId) {
          throw new AppError('Forbidden: incident outside Customer Care district scope', 403, ErrorCodes.FORBIDDEN);
        }
        if (!actorContext.districtId && actorContext.regionId && incident.district?.regionId !== actorContext.regionId) {
          throw new AppError('Forbidden: incident outside Customer Care region scope', 403, ErrorCodes.FORBIDDEN);
        }
        if (!actorContext.districtId && !actorContext.regionId) {
          throw new AppError('Forbidden: Customer Care scope missing', 403, ErrorCodes.FORBIDDEN);
        }
      }

      const now = new Date();
      const updated = await tx.deliverySafetyIncident.update({
        where: { id: incidentId },
        data: {
          status: cleanStatus,
          ...(cleanStatus === 'ACKNOWLEDGED' ? { acknowledgedByUserId: actorContext.userId, acknowledgedAt: now } : {}),
          ...(['RESOLVED', 'CLOSED'].includes(cleanStatus)
            ? {
                resolvedByUserId: actorContext.userId,
                resolvedAt: now,
                resolutionNotes: resolutionNotes ? String(resolutionNotes).trim() : null,
              }
            : {}),
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: `DELIVERY_SOS_INCIDENT_${cleanStatus}`,
          targetEntityType: 'DELIVERY_SAFETY_INCIDENT',
          targetEntityId: incidentId,
          changes: { fromStatus: incident.status, toStatus: cleanStatus },
        },
      });

      return updated;
    });
  }
}

module.exports = DeliverySafetyRepository;

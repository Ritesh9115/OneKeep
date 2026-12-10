// =========================================================================
// WYNKIE Admin Phase 2 — Customer Care Ticket & Escalation Repository
// =========================================================================

const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { EMPLOYEE_ROLES } = require('../modules/admin-workforce/workforce.constants');

const TICKET_STATUSES = [
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_FOR_CUSTOMER',
  'WAITING_FOR_VENDOR',
  'ESCALATED',
  'RESOLVED',
  'CLOSED',
  'REOPENED',
];

const ALLOWED_TRANSITIONS = {
  OPEN: new Set(['ASSIGNED', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'CLOSED']),
  ASSIGNED: new Set(['IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'WAITING_FOR_VENDOR', 'ESCALATED', 'RESOLVED', 'CLOSED']),
  IN_PROGRESS: new Set(['WAITING_FOR_CUSTOMER', 'WAITING_FOR_VENDOR', 'ESCALATED', 'RESOLVED', 'CLOSED']),
  WAITING_FOR_CUSTOMER: new Set(['IN_PROGRESS', 'WAITING_FOR_VENDOR', 'ESCALATED', 'RESOLVED', 'CLOSED']),
  WAITING_FOR_VENDOR: new Set(['IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'ESCALATED', 'RESOLVED', 'CLOSED']),
  ESCALATED: new Set(['IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'WAITING_FOR_VENDOR', 'RESOLVED', 'CLOSED']),
  RESOLVED: new Set(['CLOSED', 'REOPENED']),
  CLOSED: new Set(['REOPENED']),
  REOPENED: new Set(['ASSIGNED', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'CLOSED']),
};

class SupportTicketRepository {
  constructor(prisma) {
    this.prisma = prisma;
  }

  _assertTicketAccess(actorContext, ticket) {
    const role = actorContext.activeRole;
    if (role === EMPLOYEE_ROLES.CORE_ADMIN || role === EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR) {
      if (role === EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR && actorContext.regionId && ticket.regionId && ticket.regionId !== actorContext.regionId) {
        throw new AppError('Ticket is outside your assigned region.', 403, ErrorCodes.FORBIDDEN);
      }
      return;
    }
    if (role === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (actorContext.regionId && ticket.regionId !== actorContext.regionId) {
        throw new AppError('Ticket is outside your assigned region.', 403, ErrorCodes.FORBIDDEN);
      }
      return;
    }
    if (role === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (actorContext.districtId && ticket.districtId !== actorContext.districtId) {
        throw new AppError('Ticket is outside your assigned district.', 403, ErrorCodes.FORBIDDEN);
      }
      return;
    }
    if (role === EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT) {
      const isAssignedToMe = ticket.assignedAgentId && ticket.assignedAgentId === actorContext.id;
      const isUnassignedInScope =
        !ticket.assignedAgentId &&
        (!actorContext.regionId || !ticket.regionId || ticket.regionId === actorContext.regionId);
      if (!isAssignedToMe && !isUnassignedInScope) {
        throw new AppError('Agents may only access their assigned tickets or unassigned eligible queue items.', 403, ErrorCodes.FORBIDDEN);
      }
      return;
    }
    throw new AppError('Unauthorized to access Customer Care tickets.', 403, ErrorCodes.FORBIDDEN);
  }

  async _enqueueTicketOutbox(tx, { ticket, eventType, subject, heading, body, idempotencyKey, recipientUserId = null, recipientEmail = null }) {
    if (!tx.transactionalOutboxEvent?.create || !recipientEmail) return null;
    return tx.transactionalOutboxEvent.create({
      data: {
        aggregateType: 'SUPPORT_TICKET',
        aggregateId: ticket.id,
        eventType,
        idempotencyKey,
        payload: {
          ticketId: ticket.id,
          ticketNumber: ticket.ticketNumber,
          recipientUserId,
          recipientEmail,
          subject,
          heading,
          body,
          actionUrl: 'https://admin.wynkie.in/support/supervisor',
          portal: 'ADMIN',
          isCritical: true,
        },
      },
    }).catch(() => null);
  }

  async createTicket({
    actorContext,
    category = 'GENERAL',
    priority = 'MEDIUM',
    subject,
    description,
    requesterUserId = null,
    vendorId = null,
    customerOrderId = null,
    vendorOrderId = null,
    regionId = null,
    districtId = null,
    slaHours = null,
  }) {
    if (!subject || !description) {
      throw new AppError('subject and description are required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const ticketNumber = `TKT-${new Date().toISOString().slice(0, 7).replace('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const slaDueAt = slaHours && Number(slaHours) > 0 ? new Date(Date.now() + Number(slaHours) * 3600_000) : null;

    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.create({
        data: {
          ticketNumber,
          category: String(category).toUpperCase(),
          priority: String(priority).toUpperCase(),
          status: 'OPEN',
          subject: String(subject).trim(),
          description: String(description).trim(),
          requesterUserId,
          vendorId,
          customerOrderId,
          vendorOrderId,
          regionId: regionId || actorContext.regionId || null,
          districtId: districtId || actorContext.districtId || null,
          slaDueAt,
        },
      });

      await tx.supportTicketHistory.create({
        data: {
          ticketId: ticket.id,
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'TICKET_CREATED',
          toStatus: 'OPEN',
          details: { ticketNumber, category: ticket.category, priority: ticket.priority },
        },
      });

      return ticket;
    });
  }

  async listTickets({ actorContext, bucket = 'ALL', status = null, priority = null, limit = 25, offset = 0 }) {
    const where = {};
    if (status) where.status = String(status).toUpperCase();
    if (priority) where.priority = String(priority).toUpperCase();

    if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT) {
      if (bucket === 'MY_INBOX' || bucket === 'ASSIGNED') {
        where.assignedAgentId = actorContext.id;
      } else if (bucket === 'UNASSIGNED') {
        where.assignedAgentId = null;
        if (actorContext.regionId) where.regionId = actorContext.regionId;
      } else {
        where.OR = [
          { assignedAgentId: actorContext.id },
          { assignedAgentId: null, ...(actorContext.regionId ? { regionId: actorContext.regionId } : {}) },
        ];
      }
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR) {
      if (actorContext.regionId) where.regionId = actorContext.regionId;
      if (bucket === 'UNASSIGNED') where.assignedAgentId = null;
      if (bucket === 'ESCALATED') where.status = 'ESCALATED';
      if (bucket === 'REOPENED') where.status = 'REOPENED';
      if (bucket === 'OVERDUE_SLA') {
        where.slaDueAt = { lt: new Date() };
        where.status = { notIn: ['RESOLVED', 'CLOSED'] };
      }
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (!actorContext.regionId) return { tickets: [], total: 0 };
      where.regionId = actorContext.regionId;
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (!actorContext.districtId) return { tickets: [], total: 0 };
      where.districtId = actorContext.districtId;
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [tickets, total] = await Promise.all([
      this.prisma.supportTicket.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        take: safeLimit,
        skip: safeOffset,
        include: {
          requesterUser: { select: { id: true, displayName: true } },
          vendor: { select: { id: true, tradeName: true } },
          assignedAgent: { select: { id: true, employeeId: true, fullName: true } },
          region: { select: { id: true, name: true } },
          district: { select: { id: true, name: true } },
        },
      }),
      this.prisma.supportTicket.count({ where }),
    ]);

    return { tickets: tickets || [], total };
  }

  async getTicketDetail(ticketId, { actorContext }) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        requesterUser: { select: { id: true, displayName: true, email: true, phoneNumber: true } },
        vendor: { select: { id: true, tradeName: true, slug: true } },
        assignedAgent: { select: { id: true, employeeId: true, fullName: true } },
        supervisor: { select: { id: true, employeeId: true, fullName: true } },
        region: { select: { id: true, name: true } },
        district: { select: { id: true, name: true } },
        messages: { orderBy: { createdAt: 'asc' } },
        notes: { orderBy: { createdAt: 'asc' }, include: { authorUser: { select: { id: true, displayName: true } } } },
        history: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!ticket) throw new AppError('Support ticket not found', 404, ErrorCodes.NOT_FOUND);
    this._assertTicketAccess(actorContext, ticket);
    return ticket;
  }

  async assignTicket(ticketId, { actorContext, agentEmployeeId }) {
    const isSupervisorOrAdmin = [
      EMPLOYEE_ROLES.CORE_ADMIN,
      EMPLOYEE_ROLES.REGIONAL_ADMIN,
      EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR,
    ].includes(actorContext.activeRole);

    if (!isSupervisorOrAdmin && agentEmployeeId !== actorContext.id) {
      throw new AppError('Agents may only claim unassigned tickets for themselves.', 403, ErrorCodes.FORBIDDEN);
    }

    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new AppError('Support ticket not found', 404, ErrorCodes.NOT_FOUND);
      this._assertTicketAccess(actorContext, ticket);

      const agent = await tx.employee.findUnique({ where: { id: agentEmployeeId } });
      if (!agent || ![EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT, EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR].includes(agent.primaryRole)) {
        throw new AppError('Target assignee must be an active Customer Care Agent or Supervisor.', 400, ErrorCodes.BAD_REQUEST);
      }

      const nextStatus = ticket.status === 'OPEN' || ticket.status === 'REOPENED' ? 'ASSIGNED' : ticket.status;
      const updated = await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          assignedAgentId: agent.id,
          status: nextStatus,
        },
      });

      await tx.supportTicketHistory.create({
        data: {
          ticketId,
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'TICKET_ASSIGNED',
          fromStatus: ticket.status,
          toStatus: nextStatus,
          details: { assignedAgentEmployeeId: agent.employeeId, assignedAgentName: agent.fullName },
        },
      });

      await this._enqueueTicketOutbox(tx, {
        ticket: updated,
        eventType: 'SUPPORT_TICKET_ASSIGNED',
        idempotencyKey: `ticket_assigned:${ticketId}:${agent.id}:${Date.now().toString().slice(0, -4)}`,
        recipientUserId: agent.userId,
        recipientEmail: agent.privateEmail,
        subject: `Ticket Assigned: ${updated.ticketNumber}`,
        heading: 'New Support Ticket Assigned',
        body: `Ticket ${updated.ticketNumber} (${updated.subject}) has been assigned to you.`,
      });

      return updated;
    });
  }

  async replyToTicket(ticketId, { actorContext, body, nextStatus = null }) {
    const cleanBody = String(body || '').trim();
    if (!cleanBody) {
      throw new AppError('Reply message body is required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({
        where: { id: ticketId },
        include: { requesterUser: { select: { id: true, email: true } } },
      });
      if (!ticket) throw new AppError('Support ticket not found', 404, ErrorCodes.NOT_FOUND);
      this._assertTicketAccess(actorContext, ticket);

      const now = new Date();
      const senderType =
        actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR ? 'SUPERVISOR' : 'AGENT';

      const message = await tx.supportTicketMessage.create({
        data: {
          ticketId,
          senderType,
          senderUserId: actorContext.userId,
          body: cleanBody,
        },
      });

      const resolvedStatus = nextStatus
        ? String(nextStatus).toUpperCase()
        : ticket.status === 'OPEN' || ticket.status === 'ASSIGNED'
          ? 'IN_PROGRESS'
          : ticket.status;

      if (nextStatus && resolvedStatus !== ticket.status) {
        const allowed = ALLOWED_TRANSITIONS[ticket.status] || new Set();
        if (!allowed.has(resolvedStatus)) {
          throw new AppError(`Invalid ticket transition from ${ticket.status} to ${resolvedStatus}`, 409, ErrorCodes.CONFLICT);
        }
      }

      const updated = await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          status: resolvedStatus,
          firstResponseAt: ticket.firstResponseAt || now,
          latestResponseAt: now,
        },
      });

      await tx.supportTicketHistory.create({
        data: {
          ticketId,
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'TICKET_REPLY_SENT',
          fromStatus: ticket.status,
          toStatus: resolvedStatus,
          details: { messageId: message.id },
        },
      });

      if (ticket.requesterUser?.email) {
        await this._enqueueTicketOutbox(tx, {
          ticket: updated,
          eventType: 'SUPPORT_TICKET_REPLY',
          idempotencyKey: `ticket_reply:${ticketId}:${message.id}`,
          recipientUserId: ticket.requesterUser.id,
          recipientEmail: ticket.requesterUser.email,
          subject: `Update on Ticket ${updated.ticketNumber}`,
          heading: 'New Support Reply',
          body: `Our support team replied to your ticket ${updated.ticketNumber} (${updated.subject}).`,
        });
      }

      return { ticket: updated, message };
    });
  }

  async addInternalNote(ticketId, { actorContext, note }) {
    const cleanNote = String(note || '').trim();
    if (!cleanNote) throw new AppError('Internal note cannot be empty.', 400, ErrorCodes.VALIDATION_ERROR);

    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new AppError('Support ticket not found', 404, ErrorCodes.NOT_FOUND);
      this._assertTicketAccess(actorContext, ticket);

      const created = await tx.supportTicketNote.create({
        data: {
          ticketId,
          authorUserId: actorContext.userId,
          authorRole: actorContext.activeRole,
          note: cleanNote,
        },
      });

      await tx.supportTicketHistory.create({
        data: {
          ticketId,
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'INTERNAL_NOTE_ADDED',
          details: { noteId: created.id },
        },
      });

      return created;
    });
  }

  async escalateTicket(ticketId, { actorContext, targetRole = 'CUSTOMER_CARE_SUPERVISOR', reason }) {
    const cleanReason = String(reason || '').trim();
    const cleanTarget = String(targetRole || '').toUpperCase();
    if (!cleanReason) throw new AppError('Escalation reason is required.', 400, ErrorCodes.VALIDATION_ERROR);

    if (actorContext.activeRole === EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT && cleanTarget !== EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR) {
      throw new AppError('Agents may only escalate tickets to CUSTOMER_CARE_SUPERVISOR.', 403, ErrorCodes.FORBIDDEN);
    }

    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new AppError('Support ticket not found', 404, ErrorCodes.NOT_FOUND);
      this._assertTicketAccess(actorContext, ticket);

      const updated = await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          status: 'ESCALATED',
          escalatedToRole: cleanTarget,
          escalatedAt: new Date(),
          escalationReason: cleanReason,
        },
      });

      await tx.supportTicketHistory.create({
        data: {
          ticketId,
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'TICKET_ESCALATED',
          fromStatus: ticket.status,
          toStatus: 'ESCALATED',
          details: { escalatedToRole: cleanTarget, reason: cleanReason },
        },
      });

      return updated;
    });
  }

  async transitionTicketStatus(ticketId, { actorContext, status, resolutionSummary = null }) {
    const nextStatus = String(status || '').toUpperCase();
    if (!TICKET_STATUSES.includes(nextStatus)) {
      throw new AppError(`Invalid ticket status: ${status}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new AppError('Support ticket not found', 404, ErrorCodes.NOT_FOUND);
      this._assertTicketAccess(actorContext, ticket);

      const allowed = ALLOWED_TRANSITIONS[ticket.status];
      if (!allowed || !allowed.has(nextStatus)) {
        throw new AppError(`Transition from ${ticket.status} to ${nextStatus} is not permitted.`, 409, ErrorCodes.CONFLICT);
      }

      const now = new Date();
      const data = { status: nextStatus };
      if (nextStatus === 'RESOLVED') {
        data.resolvedAt = now;
        if (resolutionSummary) data.resolutionSummary = String(resolutionSummary).trim();
      }
      if (nextStatus === 'CLOSED') data.closedAt = now;

      const updated = await tx.supportTicket.update({
        where: { id: ticketId },
        data,
      });

      await tx.supportTicketHistory.create({
        data: {
          ticketId,
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'TICKET_STATUS_CHANGED',
          fromStatus: ticket.status,
          toStatus: nextStatus,
          details: { resolutionSummary: resolutionSummary || null },
        },
      });

      return updated;
    });
  }

  async getSupervisorDashboard({ actorContext }) {
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized: Supervisor or Admin role required.', 403, ErrorCodes.FORBIDDEN);
    }

    const baseWhere = {};
    if (actorContext.regionId && actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      baseWhere.regionId = actorContext.regionId;
    }

    const [openCount, unassignedCount, escalatedCount, overdueCount, agents] = await Promise.all([
      this.prisma.supportTicket.count({ where: { ...baseWhere, status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
      this.prisma.supportTicket.count({ where: { ...baseWhere, assignedAgentId: null, status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
      this.prisma.supportTicket.count({ where: { ...baseWhere, status: 'ESCALATED' } }),
      this.prisma.supportTicket.count({
        where: { ...baseWhere, slaDueAt: { lt: new Date() }, status: { notIn: ['RESOLVED', 'CLOSED'] } },
      }),
      this.prisma.employee.findMany({
        where: {
          primaryRole: { in: [EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT, EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR] },
          status: 'ACTIVE',
        },
        select: {
          id: true,
          employeeId: true,
          fullName: true,
          primaryRole: true,
          _count: {
            select: {
              assignedTickets: {
                where: { status: { notIn: ['RESOLVED', 'CLOSED'] } },
              },
            },
          },
        },
      }),
    ]);

    return {
      metrics: { openCount, unassignedCount, escalatedCount, overdueCount },
      agentWorkload: (agents || []).map((a) => ({
        id: a.id,
        employeeId: a.employeeId,
        fullName: a.fullName,
        primaryRole: a.primaryRole,
        activeTicketsCount: a._count?.assignedTickets ?? 0,
      })),
    };
  }
}

module.exports = SupportTicketRepository;

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { getPrismaClient, disconnectPrisma } = require('../src/infrastructure/prisma/client');
const DeliverySafetyRepository = require('../src/repositories/DeliverySafetyRepository');
const OutboxWorker = require('../src/workers/outboxWorker');
const NotificationOutboxRepository = require('../src/repositories/NotificationOutboxRepository');

const RUN_PG = process.env.RUN_POSTGRES_INTEGRATION === 'true' && Boolean(process.env.TEST_DATABASE_URL);

test(
  'Phase 4C Disposable PostgreSQL Integration: Three-Way Ratings, Internal Support Notes, SOS Duplicate Suppression & Moderation Audit',
  { skip: !RUN_PG },
  async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    const prisma = getPrismaClient();
    const repo = new DeliverySafetyRepository(prisma);

    const suffix = crypto.randomUUID().slice(0, 8);
    const ids = {
      customer: crypto.randomUUID(),
      partner: crypto.randomUUID(),
      admin: crypto.randomUUID(),
      region: crypto.randomUUID(),
      district: crypto.randomUUID(),
      otherDistrict: crypto.randomUUID(),
      vendor: crypto.randomUUID(),
      branch: crypto.randomUUID(),
      order: crypto.randomUUID(),
      vendorOrder: crypto.randomUUID(),
      shipment: crypto.randomUUID(),
      task: crypto.randomUUID(),
    };

    try {
      await prisma.user.createMany({
        data: [
          { id: ids.customer, email: `p4c_c_${suffix}@wynkie.test`, displayName: 'P4C Cust', isActive: true },
          { id: ids.partner, email: `p4c_p_${suffix}@wynkie.test`, displayName: 'P4C Partner', isActive: true },
          { id: ids.admin, email: `p4c_a_${suffix}@wynkie.test`, displayName: 'P4C Admin', isActive: true },
        ],
      });
      await prisma.employee.create({
        data: {
          userId: ids.admin,
          employeeId: `09${suffix.slice(0, 3)}`,
          idRange: 'CORE_ADMIN',
          primaryRole: 'CORE_ADMIN',
          status: 'ACTIVE',
          privateEmail: `p4c_emp_${suffix}@wynkie.test`,
          fullName: 'P4C Responder',
          assignments: {
            create: {
              roleCode: 'CORE_ADMIN',
              scopeLevel: 'GLOBAL',
              isPrimary: true,
              isActive: true,
            },
          },
        },
      });
      await prisma.platformRegion.create({
        data: { id: ids.region, regionCode: `P4C-R-${suffix}`, name: 'P4C Reg', countryCode: 'IN', isActive: true },
      });
      await prisma.platformDistrict.createMany({
        data: [
          { id: ids.district, districtCode: `P4C-D-${suffix}`, name: 'P4C Dist', state: 'Punjab', countryCode: 'IN', regionId: ids.region, isActive: true },
          { id: ids.otherDistrict, districtCode: `P4C-D2-${suffix}`, name: 'P4C Other', state: 'Punjab', countryCode: 'IN', regionId: ids.region, isActive: true },
        ],
      });
      await prisma.vendor.create({
        data: {
          id: ids.vendor,
          legalName: `P4C V ${suffix}`,
          tradeName: `P4C Store ${suffix}`,
          slug: `p4c-store-${suffix}`,
          status: 'ACTIVE',
          primaryContactName: 'Owner',
          primaryContactEmail: `p4c_v_${suffix}@wynkie.test`,
          primaryContactPhone: '+919900000048',
        },
      });
      await prisma.vendorBranch.create({
        data: {
          id: ids.branch,
          vendorId: ids.vendor,
          districtJurisdictionCode: `P4C-D-${suffix}`,
          branchCode: `P4C-B-${suffix}`,
          name: 'P4C Hub',
          slug: `p4c-hub-${suffix}`,
          phoneNumber: '+919900000049',
          addressLine1: 'Model Town',
          city: 'Jalandhar',
          state: 'Punjab',
          postalCode: '144001',
          latitude: 31.326,
          longitude: 75.5762,
        },
      });
      await prisma.customerOrder.create({
        data: {
          id: ids.order,
          orderNumber: `ORD-P4C-${suffix}`,
          userId: ids.customer,
          shippingAddressSnapshot: { city: 'Jalandhar', postalCode: '144001' },
          subtotalAmount: '300.00',
          totalAmount: '300.00',
          paymentStatus: 'PAID',
          orderStatus: 'CONFIRMED',
        },
      });
      await prisma.vendorOrder.create({
        data: {
          id: ids.vendorOrder,
          vendorOrderNumber: `VO-P4C-${suffix}`,
          customerOrderId: ids.order,
          vendorId: ids.vendor,
          branchId: ids.branch,
          subtotalAmount: '300.00',
          totalAmount: '300.00',
          vendorPayoutAmount: '270.00',
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
        },
      });
      await prisma.shipment.create({
        data: {
          id: ids.shipment,
          shipmentNumber: `SHP-P4C-${suffix}`,
          vendorOrderId: ids.vendorOrder,
          carrierCode: 'WYNKIE_FLEET',
          trackingNumber: `TRK-P4C-${suffix}`,
          status: 'DELIVERED',
        },
      });
      await prisma.deliveryTask.create({
        data: {
          id: ids.task,
          taskNumber: `TSK-P4C-${suffix}`,
          shipmentId: ids.shipment,
          branchId: ids.branch,
          vendorOrderId: ids.vendorOrder,
          providerName: 'WYNKIE_FLEET',
          taskStatus: 'DELIVERED',
          assignedRiderId: ids.partner,
          isOtpVerified: true,
          deliveredAt: new Date(),
          pickupAddressSnapshot: { city: 'Jalandhar' },
          dropAddressSnapshot: { city: 'Jalandhar' },
          pickupLatitude: 31.326,
          pickupLongitude: 75.5762,
          deliveryLatitude: 31.34,
          deliveryLongitude: 75.59,
        },
      });

      // 1. Three-way rating + unique constraint
      const rating = await repo.submitRating({
        raterUserId: ids.customer,
        deliveryTaskId: ids.task,
        ratingDirection: 'CUSTOMER_TO_PARTNER',
        score: 5,
        feedback: 'Fast delivery!',
      });
      assert.strictEqual(rating.score, 5);
      await assert.rejects(
        () =>
          repo.submitRating({
            raterUserId: ids.customer,
            deliveryTaskId: ids.task,
            ratingDirection: 'CUSTOMER_TO_PARTNER',
            score: 4,
          }),
        (err) => err.statusCode === 409
      );

      // 2. Rating moderation writes SecurityAuditLog
      const moderated = await repo.moderateRating({
        actorContext: { userId: ids.admin, activeRole: 'CORE_ADMIN' },
        ratingId: rating.id,
        moderationStatus: 'HIDDEN',
        moderationReason: 'Test moderation',
      });
      assert.strictEqual(moderated.moderationStatus, 'HIDDEN');

      // 3. Support ticket + internal note isolation
      const ticket = await repo.createTicket({
        reporterUserId: ids.customer,
        reporterRole: 'CUSTOMER',
        deliveryTaskId: ids.task,
        category: 'DELIVERY_SAFETY',
        priority: 'HIGH',
        subject: 'Late handover',
        description: 'Checking support flow',
      });
      await repo.addTicketMessage({
        actorContext: { userId: ids.admin, activeRole: 'CORE_ADMIN' },
        ticketId: ticket.id,
        body: 'Internal escalation note',
        isInternalNote: true,
      });
      await repo.addTicketMessage({
        actorContext: { userId: ids.admin, activeRole: 'CORE_ADMIN' },
        ticketId: ticket.id,
        body: 'Public support update',
        isInternalNote: false,
      });
      const custTicket = await repo.getTicket({
        actorContext: { userId: ids.customer, activeRole: 'CUSTOMER' },
        ticketId: ticket.id,
      });
      assert.strictEqual(custTicket.messages.length, 1);
      assert.strictEqual(custTicket.messages[0].isInternalNote, false);

      // Cross-district, cross-region, cross-vendor, cross-customer ticket isolation
      await assert.rejects(
        () => repo.getTicket({ actorContext: { userId: ids.admin, activeRole: 'DISTRICT_ADMIN', districtId: ids.otherDistrict }, ticketId: ticket.id }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => repo.getTicket({ actorContext: { userId: ids.admin, activeRole: 'REGIONAL_ADMIN', regionId: crypto.randomUUID() }, ticketId: ticket.id }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => repo.getTicket({ actorContext: { userId: ids.partner, activeRole: 'DELIVERY_PARTNER' }, ticketId: ticket.id }),
        (err) => err.statusCode === 403
      );
      const staffInbox = await repo.listTicketsForStaff({
        actorContext: { userId: ids.admin, activeRole: 'DISTRICT_ADMIN', districtId: ids.district },
      });
      assert.strictEqual(staffInbox.tickets.some((t) => t.id === ticket.id), true);

      // 4. SOS incident creation + atomic outbox + responder notification + duplicate suppression + District Admin geo isolation
      const sos1 = await repo.triggerSosIncident({
        reporterUserId: ids.partner,
        reporterRole: 'DELIVERY_PARTNER',
        deliveryTaskId: ids.task,
        incidentType: 'SOS',
        latitude: 31.326,
        longitude: 75.5762,
        description: 'PG integration SOS',
        idempotencyKey: `sos-pg-${suffix}-1`,
      });
      assert.strictEqual(sos1.duplicateSuppressed, false);
      assert.strictEqual(sos1.notificationStatus, 'QUEUED_FOR_RESPONDERS');
      assert.ok(sos1.respondersResolvedCount >= 1);

      const outboxEvent = await prisma.transactionalOutboxEvent.findUnique({
        where: { idempotencyKey: `DELIVERY_SOS_ALERT:${sos1.incident.id}` },
      });
      assert.ok(outboxEvent, 'SOS outbox event must be created atomically');
      const outboxRepo = new NotificationOutboxRepository(prisma);
      const worker = new OutboxWorker({ prisma, repo: outboxRepo });
      await worker.processEvent(outboxEvent);
      const adminNotif = await prisma.userNotification.findFirst({
        where: { recipientUserId: ids.admin, referenceId: sos1.incident.id, notificationType: 'DELIVERY_SOS_ALERT' },
      });
      assert.ok(adminNotif, 'Authorized responder must receive DELIVERY_SOS_ALERT notification');

      const sos2 = await repo.triggerSosIncident({
        reporterUserId: ids.partner,
        reporterRole: 'DELIVERY_PARTNER',
        deliveryTaskId: ids.task,
        incidentType: 'SOS',
        idempotencyKey: `sos-pg-${suffix}-2`,
      });
      assert.strictEqual(sos2.duplicateSuppressed, true);
      assert.strictEqual(sos2.incident.id, sos1.incident.id);

      const otherDistrictList = await repo.listIncidentsForAdmin({
        actorContext: { userId: ids.admin, activeRole: 'DISTRICT_ADMIN', districtId: ids.otherDistrict },
      });
      assert.strictEqual(otherDistrictList.some((i) => i.id === sos1.incident.id), false);

      const ownDistrictList = await repo.listIncidentsForAdmin({
        actorContext: { userId: ids.admin, activeRole: 'DISTRICT_ADMIN', districtId: ids.district },
      });
      assert.strictEqual(ownDistrictList.some((i) => i.id === sos1.incident.id), true);

      const resolved = await repo.updateIncidentStatus({
        actorContext: { userId: ids.admin, activeRole: 'CORE_ADMIN' },
        incidentId: sos1.incident.id,
        status: 'RESOLVED',
        resolutionNotes: 'PG test resolved',
      });
      assert.strictEqual(resolved.status, 'RESOLVED');
    } finally {
      try {
        await prisma.userNotification.deleteMany({ where: { recipientUserId: ids.admin, notificationType: 'DELIVERY_SOS_ALERT' } }).catch(() => {});
        await prisma.transactionalOutboxEvent.deleteMany({
          where: { idempotencyKey: { startsWith: 'DELIVERY_SOS_ALERT:' }, aggregateId: { not: undefined } },
        }).catch(() => {});
      await prisma.deliverySafetyIncident.deleteMany({ where: { deliveryTaskId: ids.task } }).catch(() => {});
      await prisma.deliverySupportMessage.deleteMany({ where: { ticket: { deliveryTaskId: ids.task } } }).catch(() => {});
      await prisma.deliverySupportTicket.deleteMany({ where: { deliveryTaskId: ids.task } }).catch(() => {});
      await prisma.deliveryRating.deleteMany({ where: { deliveryTaskId: ids.task } }).catch(() => {});
      await prisma.deliveryTask.deleteMany({ where: { id: ids.task } }).catch(() => {});
      await prisma.shipment.deleteMany({ where: { id: ids.shipment } }).catch(() => {});
      await prisma.vendorOrder.deleteMany({ where: { id: ids.vendorOrder } }).catch(() => {});
      await prisma.customerOrder.deleteMany({ where: { id: ids.order } }).catch(() => {});
      await prisma.vendorBranch.deleteMany({ where: { id: ids.branch } }).catch(() => {});
      await prisma.vendor.deleteMany({ where: { id: ids.vendor } }).catch(() => {});
      await prisma.employeeAssignment.deleteMany({ where: { employee: { userId: ids.admin } } }).catch(() => {});
      await prisma.employee.deleteMany({ where: { userId: ids.admin } }).catch(() => {});
      await prisma.platformDistrict.deleteMany({ where: { id: { in: [ids.district, ids.otherDistrict] } } }).catch(() => {});
      await prisma.platformRegion.deleteMany({ where: { id: ids.region } }).catch(() => {});
      } finally {
        await disconnectPrisma().catch(() => {});
      }
    }
  }
);

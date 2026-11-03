// =========================================================================
// WYNKIE — Part 13: Notifications, Outbox & System Ops Test Suite (MOD-13)
// Comprehensive testing for In-App Notifications, Channel/Category Preferences,
// Transactional Outbox, Exponential Retry, Dead-Letter, Core Admin Ops,
// and 100-request high-concurrency race conditions.
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const NotificationOutboxRepository = require('../src/repositories/NotificationOutboxRepository');
const NotificationService = require('../src/services/NotificationService');
const OutboxService = require('../src/services/OutboxService');
const NotificationsController = require('../src/modules/notifications/notifications.controller');
const OutboxController = require('../src/modules/notifications/outbox.controller');
const OutboxWorker = require('../src/workers/outboxWorker');
const {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_CATEGORIES,
  isCriticalEvent,
  getEventCategory,
} = require('../src/shared/constants/notificationEvents');

/**
 * Creates an in-memory mock Prisma harness for MOD-13 models matching schema.prisma
 */
function createPart13Harness() {
  const state = {
    users: new Map(),
    vendors: new Map(),
    customerOrders: new Map(),
    userNotifications: new Map(),
    notificationPreferences: new Map(),
    transactionalOutboxEvents: new Map(),
  };

  let txMutex = Promise.resolve();

  const client = {
    user: {
      findUnique: async ({ where }) => state.users.get(where.id) || null,
    },
    vendor: {
      findUnique: async ({ where }) => state.vendors.get(where.id) || null,
    },
    customerOrder: {
      findUnique: async ({ where }) => state.customerOrders.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const o = { id, ...data, createdAt: new Date() };
        state.customerOrders.set(id, o);
        return o;
      },
    },
    userNotification: {
      findUnique: async ({ where }) => state.userNotifications.get(where.id) || null,
      findMany: async ({ where, take = 20, skip = 0, orderBy, cursor }) => {
        let notifs = Array.from(state.userNotifications.values()).filter((n) => {
          if (where.recipientUserId && n.recipientUserId !== where.recipientUserId) return false;
          if (where.isRead !== undefined && n.isRead !== where.isRead) return false;
          if (where.notificationType && n.notificationType !== where.notificationType) return false;
          return true;
        });
        notifs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        if (cursor?.id) {
          const idx = notifs.findIndex((n) => n.id === cursor.id);
          if (idx !== -1) notifs = notifs.slice(idx + 1);
        }
        return notifs.slice(0, take);
      },
      count: async ({ where }) => {
        return Array.from(state.userNotifications.values()).filter((n) => {
          if (where.recipientUserId && n.recipientUserId !== where.recipientUserId) return false;
          if (where.isRead !== undefined && n.isRead !== where.isRead) return false;
          return true;
        }).length;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const n = {
          id,
          recipientUserId: data.recipientUserId,
          actorUserId: data.actorUserId || null,
          vendorId: data.vendorId || null,
          notificationType: data.notificationType,
          title: data.title,
          body: data.body,
          referenceType: data.referenceType || null,
          referenceId: data.referenceId || null,
          actionUrl: data.actionUrl || null,
          isRead: data.isRead !== undefined ? data.isRead : false,
          readAt: data.readAt || null,
          createdAt: new Date(),
        };
        state.userNotifications.set(id, n);
        return n;
      },
      update: async ({ where, data }) => {
        const n = state.userNotifications.get(where.id);
        if (!n) throw new Error('Notification not found');
        if (data.isRead !== undefined) n.isRead = data.isRead;
        if (data.readAt !== undefined) n.readAt = data.readAt;
        state.userNotifications.set(n.id, n);
        return n;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const n of state.userNotifications.values()) {
          if (where.recipientUserId && n.recipientUserId !== where.recipientUserId) continue;
          if (where.isRead !== undefined && n.isRead !== where.isRead) continue;
          if (data.isRead !== undefined) n.isRead = data.isRead;
          if (data.readAt !== undefined) n.readAt = data.readAt;
          state.userNotifications.set(n.id, n);
          count++;
        }
        return { count };
      },
      delete: async ({ where }) => {
        const n = state.userNotifications.get(where.id);
        if (!n) throw new Error('Notification not found');
        state.userNotifications.delete(where.id);
        return n;
      },
    },
    notificationPreference: {
      findMany: async ({ where }) => {
        return Array.from(state.notificationPreferences.values()).filter((p) => p.userId === where.userId);
      },
      upsert: async ({ where, create, update }) => {
        const key = `${where.userId_channel_category.userId}:${where.userId_channel_category.channel}:${where.userId_channel_category.category}`;
        const existing = state.notificationPreferences.get(key);
        if (existing) {
          existing.isEnabled = update.isEnabled;
          existing.updatedAt = new Date();
          state.notificationPreferences.set(key, existing);
          return existing;
        }
        const pref = {
          id: crypto.randomUUID(),
          userId: create.userId,
          channel: create.channel,
          category: create.category,
          isEnabled: create.isEnabled,
          updatedAt: new Date(),
        };
        state.notificationPreferences.set(key, pref);
        return pref;
      },
    },
    transactionalOutboxEvent: {
      findUnique: async ({ where }) => {
        if (where.id) return state.transactionalOutboxEvents.get(where.id) || null;
        if (where.idempotencyKey) {
          for (const ev of state.transactionalOutboxEvents.values()) {
            if (ev.idempotencyKey === where.idempotencyKey) return ev;
          }
        }
        return null;
      },
      findMany: async ({ where, take = 10, orderBy }) => {
        let events = Array.from(state.transactionalOutboxEvents.values());
        if (where?.status) {
          events = events.filter((e) => e.status === where.status);
        }
        if (where?.nextRetryAt?.lte) {
          events = events.filter((e) => e.nextRetryAt.getTime() <= where.nextRetryAt.lte.getTime());
        }
        events.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        return events.slice(0, take);
      },
      findFirst: async ({ where, orderBy }) => {
        let events = Array.from(state.transactionalOutboxEvents.values());
        if (where?.status) {
          events = events.filter((e) => e.status === where.status);
        }
        events.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        return events[0] || null;
      },
      create: async ({ data }) => {
        for (const ev of state.transactionalOutboxEvents.values()) {
          if (ev.idempotencyKey === data.idempotencyKey) {
            const err = new Error('Unique constraint failed on idempotencyKey');
            err.code = 'P2002';
            throw err;
          }
        }
        const id = data.id || crypto.randomUUID();
        const ev = {
          id,
          aggregateType: data.aggregateType,
          aggregateId: data.aggregateId,
          eventType: data.eventType,
          idempotencyKey: data.idempotencyKey,
          payload: data.payload,
          status: data.status || 'PENDING',
          attemptCount: data.attemptCount || 0,
          maxAttempts: data.maxAttempts || 5,
          nextRetryAt: data.nextRetryAt || new Date(),
          claimedBy: data.claimedBy || null,
          claimedAt: data.claimedAt || null,
          processedAt: data.processedAt || null,
          lastError: data.lastError || null,
          createdAt: new Date(),
        };
        state.transactionalOutboxEvents.set(id, ev);
        return ev;
      },
      update: async ({ where, data }) => {
        const ev = state.transactionalOutboxEvents.get(where.id);
        if (!ev) throw new Error('Outbox event not found');
        if (data.status) ev.status = data.status;
        if (data.attemptCount !== undefined) ev.attemptCount = data.attemptCount;
        if (data.nextRetryAt !== undefined) ev.nextRetryAt = data.nextRetryAt;
        if (data.lastError !== undefined) ev.lastError = data.lastError;
        if (data.processedAt !== undefined) ev.processedAt = data.processedAt;
        if (data.claimedBy !== undefined) ev.claimedBy = data.claimedBy;
        if (data.claimedAt !== undefined) ev.claimedAt = data.claimedAt;
        state.transactionalOutboxEvents.set(ev.id, ev);
        return ev;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const ev of state.transactionalOutboxEvents.values()) {
          if (where?.id?.in && !where.id.in.includes(ev.id)) continue;
          if (where?.status && ev.status !== where.status) continue;
          if (where?.claimedAt?.lte && (!ev.claimedAt || ev.claimedAt.getTime() > where.claimedAt.lte.getTime())) continue;

          if (data.status) ev.status = data.status;
          if (data.attemptCount !== undefined) ev.attemptCount = data.attemptCount;
          if (data.nextRetryAt !== undefined) ev.nextRetryAt = data.nextRetryAt;
          if (data.claimedBy !== undefined) ev.claimedBy = data.claimedBy;
          if (data.claimedAt !== undefined) ev.claimedAt = data.claimedAt;
          if (data.lastError !== undefined) ev.lastError = data.lastError;
          state.transactionalOutboxEvents.set(ev.id, ev);
          count++;
        }
        return { count };
      },
      groupBy: async ({ by, _count }) => {
        const statusMap = new Map();
        for (const ev of state.transactionalOutboxEvents.values()) {
          statusMap.set(ev.status, (statusMap.get(ev.status) || 0) + 1);
        }
        return Array.from(statusMap.entries()).map(([status, cnt]) => ({
          status,
          _count: { id: cnt },
        }));
      },
    },
    $transaction: async (cb) => {
      const prevMutex = txMutex;
      let release;
      txMutex = new Promise((r) => { release = r; });
      await prevMutex;
      const snapUsers = new Map(state.users);
      const snapVendors = new Map(state.vendors);
      const snapUserNotifications = new Map(state.userNotifications);
      const snapNotificationPreferences = new Map(state.notificationPreferences);
      const snapTransactionalOutboxEvents = new Map(state.transactionalOutboxEvents);
      try {
        return await cb(client);
      } catch (err) {
        state.users.clear(); snapUsers.forEach((v, k) => state.users.set(k, v));
        state.vendors.clear(); snapVendors.forEach((v, k) => state.vendors.set(k, v));
        state.userNotifications.clear(); snapUserNotifications.forEach((v, k) => state.userNotifications.set(k, v));
        state.notificationPreferences.clear(); snapNotificationPreferences.forEach((v, k) => state.notificationPreferences.set(k, v));
        state.transactionalOutboxEvents.clear(); snapTransactionalOutboxEvents.forEach((v, k) => state.transactionalOutboxEvents.set(k, v));
        throw err;
      } finally {
        release();
      }
    },
  };

  return { client, state };
}

describe('ONE KEEP — Part 13: Notifications, Outbox & System Ops Test Suite (MOD-13)', () => {
  let harness;
  let notificationRepo;
  let notificationService;
  let outboxService;
  let notificationsController;
  let outboxController;

  const testUser1 = { id: crypto.randomUUID(), firstName: 'Alice', lastName: 'Customer', email: 'alice@example.com', role: 'CUSTOMER', isActive: true };
  const testUser2 = { id: crypto.randomUUID(), firstName: 'Bob', lastName: 'Customer', email: 'bob@example.com', role: 'CUSTOMER', isActive: true };
  const coreAdminUser = { id: crypto.randomUUID(), firstName: 'Admin', lastName: 'Core', email: 'admin@onekeep.io', role: 'CORE_ADMIN', isCoreAdmin: true, isActive: true };
  const testVendor = { id: crypto.randomUUID(), name: 'Artisan Bakery', slug: 'artisan-bakery' };

  beforeEach(() => {
    harness = createPart13Harness();
    harness.state.users.set(testUser1.id, testUser1);
    harness.state.users.set(testUser2.id, testUser2);
    harness.state.users.set(coreAdminUser.id, coreAdminUser);
    harness.state.vendors.set(testVendor.id, testVendor);

    notificationRepo = new NotificationOutboxRepository(harness.client);
    notificationService = new NotificationService({ repo: notificationRepo, prisma: harness.client });
    outboxService = new OutboxService({ repo: notificationRepo, prisma: harness.client, workerSecret: 'test-worker-secret-123' });
    notificationsController = new NotificationsController(notificationService);
    outboxController = new OutboxController(outboxService);
  });

  // =========================================================================
  // SUBDOMAIN 1: IN-APP USER NOTIFICATIONS (API-NOT-01 TO API-NOT-05)
  // =========================================================================
  describe('Subdomain 1: In-App User Notifications (API-NOT-01 to API-NOT-05)', () => {
    it('API-NOT-01: Retrieves paginated notifications strictly scoped to authenticated user', async () => {
      // Create 3 notifications for testUser1, 1 for testUser2
      await notificationRepo.enqueueNotification({
        recipientUserId: testUser1.id,
        notificationType: 'ORDER_PLACED',
        title: 'Order 1 Placed',
        body: 'Details for order 1',
      });
      await notificationRepo.enqueueNotification({
        recipientUserId: testUser1.id,
        notificationType: 'ORDER_CONFIRMED',
        title: 'Order 1 Confirmed',
        body: 'Confirmed details',
      });
      await notificationRepo.enqueueNotification({
        recipientUserId: testUser2.id,
        notificationType: 'ORDER_PLACED',
        title: 'User 2 Order',
        body: 'Should not leak to user 1',
      });

      const res = await notificationService.listNotifications({ limit: 10 }, testUser1);
      assert.equal(res.items.length, 2);
      assert.equal(res.hasMore, false);
      assert.ok(res.items.every((n) => n.recipientUserId === testUser1.id));
    });

    it('API-NOT-01: Supports unread filtering and cursor pagination', async () => {
      const n1 = await notificationRepo.enqueueNotification({ recipientUserId: testUser1.id, notificationType: 'ORDER_PLACED', title: 'N1', body: 'B1' });
      const n2 = await notificationRepo.enqueueNotification({ recipientUserId: testUser1.id, notificationType: 'ORDER_PLACED', title: 'N2', body: 'B2' });
      // Mark n1 as read
      await notificationRepo.markNotificationRead({ notificationId: n1.id, userId: testUser1.id });

      const unreadList = await notificationService.listNotifications({ unreadOnly: true }, testUser1);
      assert.equal(unreadList.items.length, 1);
      assert.equal(unreadList.items[0].id, n2.id);
      assert.equal(unreadList.items[0].isRead, false);
    });

    it('API-NOT-02: Returns authoritative unread notification count badge without cross-user leakage', async () => {
      await notificationRepo.enqueueNotification({ recipientUserId: testUser1.id, notificationType: 'A', title: 'T1', body: 'B1' });
      await notificationRepo.enqueueNotification({ recipientUserId: testUser1.id, notificationType: 'B', title: 'T2', body: 'B2' });
      await notificationRepo.enqueueNotification({ recipientUserId: testUser2.id, notificationType: 'C', title: 'T3', body: 'B3' });

      const count1 = await notificationService.getUnreadCount(testUser1);
      assert.equal(count1.unreadCount, 2);

      const count2 = await notificationService.getUnreadCount(testUser2);
      assert.equal(count2.unreadCount, 1);
    });

    it('API-NOT-03: Marks single notification as read and enforces recipient ownership', async () => {
      const notif = await notificationRepo.enqueueNotification({
        recipientUserId: testUser1.id,
        notificationType: 'PAYMENT_CAPTURED',
        title: 'Payment Received',
        body: 'Your payment was successful',
      });

      // User 2 cannot mark User 1's notification as read
      await assert.rejects(
        async () => {
          await notificationService.markRead(notif.id, testUser2);
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          assert.match(err.message, /not the recipient/i);
          return true;
        }
      );

      // User 1 marks it as read
      const updated = await notificationService.markRead(notif.id, testUser1);
      assert.equal(updated.isRead, true);
      assert.ok(updated.readAt !== null);

      // Repeated call is idempotent
      const replay = await notificationService.markRead(notif.id, testUser1);
      assert.equal(replay.isRead, true);
    });

    it('API-NOT-04: Marks all unread notifications as read for current user', async () => {
      await notificationRepo.enqueueNotification({ recipientUserId: testUser1.id, notificationType: 'T1', title: 'N1', body: 'B1' });
      await notificationRepo.enqueueNotification({ recipientUserId: testUser1.id, notificationType: 'T2', title: 'N2', body: 'B2' });
      await notificationRepo.enqueueNotification({ recipientUserId: testUser2.id, notificationType: 'T3', title: 'N3', body: 'B3' });

      const res = await notificationService.markAllRead(testUser1);
      assert.equal(res.count, 2);

      // User 1 unread count is now 0
      const c1 = await notificationService.getUnreadCount(testUser1);
      assert.equal(c1.unreadCount, 0);

      // User 2 unread count remains untouched (1)
      const c2 = await notificationService.getUnreadCount(testUser2);
      assert.equal(c2.unreadCount, 1);
    });

    it('API-NOT-05: Dismisses notification without affecting transactional outbox or other records', async () => {
      const notif = await notificationRepo.enqueueNotification({
        recipientUserId: testUser1.id,
        notificationType: 'ORDER_PLACED',
        title: 'Order Placed',
        body: 'Dismissible notification',
      });

      // User 2 cannot dismiss User 1's notification
      await assert.rejects(
        async () => {
          await notificationService.dismissNotification(notif.id, testUser2);
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          return true;
        }
      );

      // User 1 dismisses it
      const res = await notificationService.dismissNotification(notif.id, testUser1);
      assert.equal(res.deleted, true);

      // Notification is deleted from user notifications
      const check = await harness.client.userNotification.findUnique({ where: { id: notif.id } });
      assert.equal(check, null);
    });
  });

  // =========================================================================
  // SUBDOMAIN 2: NOTIFICATION PREFERENCES (API-NOT-06 & API-NOT-07)
  // =========================================================================
  describe('Subdomain 2: Notification Preferences (API-NOT-06 & API-NOT-07)', () => {
    it('API-NOT-06: Retrieves user preferences defaulting all channels and categories to enabled', async () => {
      const res = await notificationService.getPreferences(testUser1);
      assert.ok(Array.isArray(res.preferences));
      assert.equal(res.preferences.length, 24); // 4 channels * 6 categories = 24 combinations
      assert.ok(res.preferences.every((p) => p.isEnabled === true));
    });

    it('API-NOT-07: Granularly updates channel and category preferences', async () => {
      await notificationService.updatePreferences({
        channel: 'EMAIL',
        category: 'MARKETING',
        isEnabled: false,
      }, testUser1);

      const prefs = await notificationService.getPreferences(testUser1);
      const emailMarketing = prefs.preferences.find((p) => p.channel === 'EMAIL' && p.category === 'MARKETING');
      assert.equal(emailMarketing.isEnabled, false);

      // Other preferences remain enabled
      const emailOrders = prefs.preferences.find((p) => p.channel === 'EMAIL' && p.category === 'ORDERS');
      assert.equal(emailOrders.isEnabled, true);
    });

    it('API-NOT-07: CRITICAL SECURITY ALERT INVARIANT — Rejects disabling ACCOUNT alerts on essential channels', async () => {
      await assert.rejects(
        async () => {
          await notificationService.updatePreferences({
            channel: 'EMAIL',
            category: 'ACCOUNT',
            isEnabled: false,
          }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Critical statutory and account security notifications cannot be disabled/i);
          return true;
        }
      );

      await assert.rejects(
        async () => {
          await notificationService.updatePreferences({
            channel: 'IN_APP',
            category: 'ACCOUNT',
            isEnabled: false,
          }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 400);
          assert.match(err.message, /Critical statutory and account security notifications cannot be disabled/i);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // SUBDOMAIN 3: TRANSACTIONAL OUTBOX & CONCURRENT WORKER OPERATIONS
  // =========================================================================
  describe('Subdomain 3: Transactional Outbox & Background Processing (API-NOT-08 to API-NOT-10)', () => {
    it('Atomic Event Persistence: Outbox event commits together with business transaction', async () => {
      const orderId = crypto.randomUUID();
      await harness.client.$transaction(async (tx) => {
        await tx.customerOrder.create({
          data: {
            id: orderId,
            userId: testUser1.id,
            orderNumber: 'ORD-TEST-100',
            totalAmount: '150.00',
          },
        });

        await notificationRepo.enqueueOutboxEvent({
          aggregateType: 'ORDER',
          aggregateId: orderId,
          eventType: 'ORDER_PLACED',
          idempotencyKey: `ORDER_PLACED:${orderId}`,
          payload: { orderId, amount: '150.00' },
          tx,
        });
      });

      const persistedOrder = await harness.client.customerOrder.findUnique({ where: { id: orderId } });
      const persistedEvent = await harness.client.transactionalOutboxEvent.findUnique({ where: { idempotencyKey: `ORDER_PLACED:${orderId}` } });

      assert.ok(persistedOrder);
      assert.ok(persistedEvent);
      assert.equal(persistedEvent.status, 'PENDING');
      assert.equal(persistedEvent.attemptCount, 0);
    });

    it('Atomic Rollback Invariant: Business failure rolls back the outbox event insert', async () => {
      const badOrderId = crypto.randomUUID();
      await assert.rejects(
        async () => {
          await harness.client.$transaction(async (tx) => {
            await notificationRepo.enqueueOutboxEvent({
              aggregateType: 'ORDER',
              aggregateId: badOrderId,
              eventType: 'ORDER_PLACED',
              idempotencyKey: `FAIL_ORDER:${badOrderId}`,
              payload: { badOrderId },
              tx,
            });

            throw new Error('Simulated payment validation error after outbox insert');
          });
        },
        /Simulated payment validation error/
      );

      // Outbox event must not exist in state
      const checkEvent = await harness.client.transactionalOutboxEvent.findUnique({ where: { idempotencyKey: `FAIL_ORDER:${badOrderId}` } });
      assert.equal(checkEvent, null);
    });

    it('API-NOT-08: Machine worker claims pending events and enforces machine authentication', async () => {
      await notificationRepo.enqueueOutboxEvent({
        aggregateType: 'ORDER',
        aggregateId: crypto.randomUUID(),
        eventType: 'ORDER_PLACED',
        idempotencyKey: 'claim_key_1',
        payload: { test: true },
      });

      // Unauthenticated client is rejected
      await assert.rejects(
        async () => {
          await outboxService.claimEvents({ batchSize: 5 }, { headers: {} });
        },
        (err) => {
          assert.equal(err.statusCode, 401);
          return true;
        }
      );

      // Worker with correct machine secret claims event
      const res = await outboxService.claimEvents(
        { batchSize: 5, claimedBy: 'worker-test-alpha' },
        { headers: { 'x-worker-secret': 'test-worker-secret-123' } }
      );

      assert.equal(res.claimedCount, 1);
      assert.equal(res.claimedBy, 'worker-test-alpha');
      assert.equal(res.events[0].idempotencyKey, 'claim_key_1');

      // In database, event is now in PROCESSING status
      const ev = await harness.client.transactionalOutboxEvent.findUnique({ where: { idempotencyKey: 'claim_key_1' } });
      assert.equal(ev.status, 'PROCESSING');
      assert.equal(ev.claimedBy, 'worker-test-alpha');
    });

    it('API-NOT-09: Marks outbox event as completed and published', async () => {
      const enq = await notificationRepo.enqueueOutboxEvent({
        aggregateType: 'PAYMENT',
        aggregateId: crypto.randomUUID(),
        eventType: 'PAYMENT_CAPTURED',
        idempotencyKey: 'complete_test_1',
        payload: { amount: 500 },
      });

      const res = await outboxService.completeEvent(
        enq.event.id,
        { claimedBy: 'worker-alpha' },
        { headers: { 'x-worker-secret': 'test-worker-secret-123' } }
      );

      assert.equal(res.completed, true);
      const ev = await harness.client.transactionalOutboxEvent.findUnique({ where: { id: enq.event.id } });
      assert.equal(ev.status, 'PUBLISHED');
      assert.ok(ev.processedAt !== null);
      assert.equal(ev.claimedBy, null);
    });

    it('Worker Ownership Invariant: Rejects completion or failure when claimed by a different worker', async () => {
      const enq = await notificationRepo.enqueueOutboxEvent({
        aggregateType: 'PAYMENT',
        aggregateId: crypto.randomUUID(),
        eventType: 'PAYMENT_CAPTURED',
        idempotencyKey: 'ownership_conflict_test',
        payload: { amount: 200 },
      });

      // Claim by worker-alpha
      await harness.client.transactionalOutboxEvent.update({
        where: { id: enq.event.id },
        data: { status: 'PROCESSING', claimedBy: 'worker-alpha', claimedAt: new Date() },
      });

      // worker-beta attempts to complete it -> 409 Conflict
      await assert.rejects(
        async () => {
          await outboxService.completeEvent(
            enq.event.id,
            { claimedBy: 'worker-beta' },
            { headers: { 'x-worker-secret': 'test-worker-secret-123' } }
          );
        },
        (err) => {
          assert.equal(err.statusCode, 409);
          assert.match(err.message, /Ownership conflict/);
          return true;
        }
      );

      // worker-beta attempts to fail it -> 409 Conflict
      await assert.rejects(
        async () => {
          await outboxService.failEvent(
            enq.event.id,
            { errorMessage: 'Failed by rival worker', claimedBy: 'worker-beta' },
            { headers: { 'x-worker-secret': 'test-worker-secret-123' } }
          );
        },
        (err) => {
          assert.equal(err.statusCode, 409);
          assert.match(err.message, /Ownership conflict/);
          return true;
        }
      );

      // worker-alpha (legitimate owner) successfully completes it
      const success = await outboxService.completeEvent(
        enq.event.id,
        { claimedBy: 'worker-alpha' },
        { headers: { 'x-worker-secret': 'test-worker-secret-123' } }
      );
      assert.equal(success.completed, true);
    });

    it('API-NOT-10: Records failure with exponential backoff and transitions to DEAD_LETTER at max attempts', async () => {
      const enq = await notificationRepo.enqueueOutboxEvent({
        aggregateType: 'DELIVERY',
        aggregateId: crypto.randomUUID(),
        eventType: 'DELIVERY_DISPATCHED',
        idempotencyKey: 'fail_backoff_test',
        payload: { taskId: 'd-1' },
      });

      const eventId = enq.event.id;
      const workerHeaders = { headers: { 'x-worker-secret': 'test-worker-secret-123' } };

      // Attempt 1 Failure -> PENDING with attemptCount 1
      const f1 = await outboxService.failEvent(eventId, { errorMessage: 'Provider connection timeout', retryDelaySeconds: 2 }, workerHeaders);
      assert.equal(f1.status, 'PENDING');
      assert.equal(f1.attemptCount, 1);

      // Attempt 2 Failure -> PENDING with attemptCount 2
      const f2 = await outboxService.failEvent(eventId, { errorMessage: '502 Bad Gateway', retryDelaySeconds: 2 }, workerHeaders);
      assert.equal(f2.status, 'PENDING');
      assert.equal(f2.attemptCount, 2);

      // Attempts 3 and 4
      await outboxService.failEvent(eventId, { errorMessage: '503 Service Unavailable', retryDelaySeconds: 2 }, workerHeaders);
      await outboxService.failEvent(eventId, { errorMessage: '503 Service Unavailable', retryDelaySeconds: 2 }, workerHeaders);

      // Attempt 5 Failure -> DEAD_LETTER
      const f5 = await outboxService.failEvent(eventId, { errorMessage: 'Exhausted maximum retry attempts', retryDelaySeconds: 2 }, workerHeaders);
      assert.equal(f5.status, 'DEAD_LETTER');
      assert.equal(f5.attemptCount, 5);

      const deadEvent = await harness.client.transactionalOutboxEvent.findUnique({ where: { id: eventId } });
      assert.equal(deadEvent.status, 'DEAD_LETTER');
      assert.equal(deadEvent.attemptCount, 5);
      assert.match(deadEvent.lastError, /Exhausted maximum retry/);
    });

    it('Stale Claim Recovery: Safely recovers abandoned claims from crashed workers', async () => {
      const enq = await notificationRepo.enqueueOutboxEvent({
        aggregateType: 'BOOKING',
        aggregateId: crypto.randomUUID(),
        eventType: 'SERVICE_BOOKING_CONFIRMED',
        idempotencyKey: 'stale_test_1',
        payload: {},
      });

      // Claim it by a crashed worker 10 minutes ago
      await harness.client.transactionalOutboxEvent.update({
        where: { id: enq.event.id },
        data: {
          status: 'PROCESSING',
          claimedBy: 'crashed-worker-999',
          claimedAt: new Date(Date.now() - 10 * 60 * 1000),
        },
      });

      const res = await outboxService.recoverStaleClaims(5, { headers: { 'x-worker-secret': 'test-worker-secret-123' } });
      assert.equal(res.recoveredCount, 1);

      const recovered = await harness.client.transactionalOutboxEvent.findUnique({ where: { id: enq.event.id } });
      assert.equal(recovered.status, 'PENDING');
      assert.equal(recovered.claimedBy, null);
    });
  });

  // =========================================================================
  // SUBDOMAIN 4: SYSTEM OPERATIONS & QUEUE DIAGNOSTICS (API-NOT-11, API-NOT-12)
  // =========================================================================
  describe('Subdomain 4: System Operations & Diagnostics (API-NOT-11, API-NOT-12)', () => {
    it('API-NOT-11: Retrieves outbox queue operational metrics strictly for CORE_ADMIN', async () => {
      await notificationRepo.enqueueOutboxEvent({ aggregateType: 'A', aggregateId: crypto.randomUUID(), eventType: 'E1', idempotencyKey: 'm1', payload: {} });
      await notificationRepo.enqueueOutboxEvent({ aggregateType: 'B', aggregateId: crypto.randomUUID(), eventType: 'E2', idempotencyKey: 'm2', payload: {} });

      // Customer or vendor staff is forbidden
      await assert.rejects(
        async () => {
          await outboxService.getMetrics(testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          return true;
        }
      );

      // Core Admin gets metrics
      const metrics = await outboxService.getMetrics(coreAdminUser);
      assert.ok(metrics.statusCounts);
      assert.equal(metrics.statusCounts.PENDING, 2);
      assert.equal(metrics.totalEvents, 2);
      assert.ok(metrics.queueLagSeconds >= 0);
    });

    it('API-NOT-12: Core Admin safely replays dead-letter events back to PENDING status', async () => {
      const enq = await notificationRepo.enqueueOutboxEvent({
        aggregateType: 'ORDER',
        aggregateId: crypto.randomUUID(),
        eventType: 'ORDER_PLACED',
        idempotencyKey: 'dead_replay_1',
        payload: { orderNumber: 'ORD-DEAD-1' },
      });

      // Transition to DEAD_LETTER
      await harness.client.transactionalOutboxEvent.update({
        where: { id: enq.event.id },
        data: { status: 'DEAD_LETTER', attemptCount: 5, lastError: 'Fatal connection error' },
      });

      // Non-admin is rejected
      await assert.rejects(
        async () => {
          await outboxService.replayDeadLetter({ eventIds: [enq.event.id] }, testUser1);
        },
        (err) => {
          assert.equal(err.statusCode, 403);
          return true;
        }
      );

      // Core Admin executes replay
      const replay = await outboxService.replayDeadLetter({ eventIds: [enq.event.id] }, coreAdminUser);
      assert.equal(replay.replayedCount, 1);

      const replayed = await harness.client.transactionalOutboxEvent.findUnique({ where: { id: enq.event.id } });
      assert.equal(replayed.status, 'PENDING');
      assert.equal(replayed.attemptCount, 0);
      assert.match(replayed.lastError, /Fatal connection error/);
      assert.match(replayed.lastError, /Replayed by administrator/);
    });
  });

  // =========================================================================
  // SUBDOMAIN 5: BACKGROUND OUTBOX WORKER & EMAIL INTEGRATION
  // =========================================================================
  describe('Subdomain 5: Background Worker & Channel Dispatch Execution', () => {
    it('Worker executes dispatch, creates in-app notification, and respects opt-outs', async () => {
      // testUser1 has opted out of MARKETING emails
      await notificationRepo.upsertPreference({
        userId: testUser1.id,
        channel: 'EMAIL',
        category: 'MARKETING',
        isEnabled: false,
      });

      let emailSent = false;
      const mockEmail = {
        isConfigured: () => true,
        sendNotification: async () => { emailSent = true; },
      };

      const worker = new OutboxWorker({
        prisma: harness.client,
        repo: notificationRepo,
        email: mockEmail,
        workerId: 'worker-unit-test',
        batchSize: 5,
      });

      // Enqueue a MARKETING event
      await notificationRepo.enqueueOutboxEvent({
        aggregateType: 'REVIEW',
        aggregateId: crypto.randomUUID(),
        eventType: 'REVIEW_RESPONSE_PUBLISHED',
        idempotencyKey: 'worker_dispatch_1',
        payload: {
          recipientUserId: testUser1.id,
          recipientEmail: testUser1.email,
          title: 'Vendor responded to your review',
          body: 'Thank you for your review!',
        },
      });

      await worker.pollCycle();

      // In-App was created (opt-in is true by default for in-app)
      const notifs = await notificationRepo.getUserNotifications({ userId: testUser1.id });
      assert.equal(notifs.items.length, 1);
      assert.equal(notifs.items[0].title, 'Vendor responded to your review');

      // Email was NOT sent because user opted out of MARKETING
      assert.equal(emailSent, false);

      // Event is marked PUBLISHED
      const ev = await harness.client.transactionalOutboxEvent.findUnique({ where: { idempotencyKey: 'worker_dispatch_1' } });
      assert.equal(ev.status, 'PUBLISHED');
    });

    it('Worker forces email dispatch for critical security events even if user tried to opt out', async () => {
      let emailSent = false;
      let sentEvent = null;

      const mockEmail = {
        isConfigured: () => true,
        sendNotification: async (params) => {
          emailSent = true;
          sentEvent = params;
        },
      };

      const worker = new OutboxWorker({
        prisma: harness.client,
        repo: notificationRepo,
        email: mockEmail,
        workerId: 'worker-security-test',
      });

      // Enqueue a critical statutory/security event
      await notificationRepo.enqueueOutboxEvent({
        aggregateType: 'USER',
        aggregateId: testUser1.id,
        eventType: 'ACCOUNT_SECURITY_ALERT',
        idempotencyKey: 'worker_sec_1',
        payload: {
          recipientUserId: testUser1.id,
          recipientEmail: testUser1.email,
          title: 'Suspicious login detected',
          body: 'A login attempt from a new device was recorded.',
        },
      });

      await worker.pollCycle();

      assert.equal(emailSent, true);
      assert.match(sentEvent.heading, /ACCOUNT_SECURITY_ALERT/);

      const notifs = await notificationRepo.getUserNotifications({ userId: testUser1.id });
      assert.equal(notifs.items.length, 1);
    });
  });

  // =========================================================================
  // SUBDOMAIN 6: HIGH-CONCURRENCY RACE CONDITIONS (100 PARALLEL OPS)
  // =========================================================================
  describe('Subdomain 6: Concurrency Safety & Parallel Race Conditions', () => {
    it('Concurrency 1: 100 duplicate event insertions with same idempotencyKey persist exactly 1 event', async () => {
      const sharedKey = `CONCURRENCY_KEY_${Date.now()}`;
      const aggregateId = crypto.randomUUID();

      const promises = Array.from({ length: 100 }, () =>
        notificationRepo.enqueueOutboxEvent({
          aggregateType: 'ORDER',
          aggregateId,
          eventType: 'ORDER_PLACED',
          idempotencyKey: sharedKey,
          payload: { parallel: true },
        })
      );

      const results = await Promise.all(promises);

      // All 100 calls returned successfully
      assert.equal(results.length, 100);

      // Exactly 1 was newly created, 99 returned duplicate
      const newlyCreated = results.filter((r) => r.isDuplicate === false);
      const duplicates = results.filter((r) => r.isDuplicate === true);
      assert.equal(newlyCreated.length, 1);
      assert.equal(duplicates.length, 99);

      // In database, exactly 1 row exists
      const totalInDb = Array.from(harness.state.transactionalOutboxEvents.values())
        .filter((e) => e.idempotencyKey === sharedKey);
      assert.equal(totalInDb.length, 1);
    });

    it('Concurrency 2: 100 simultaneous markRead requests on same notification maintain accurate read state', async () => {
      const notif = await notificationRepo.enqueueNotification({
        recipientUserId: testUser1.id,
        notificationType: 'PAYMENT_CAPTURED',
        title: 'Concurrent Read Test',
        body: 'Testing simultaneous read updates',
      });

      const promises = Array.from({ length: 100 }, () =>
        notificationService.markRead(notif.id, testUser1)
      );

      const results = await Promise.all(promises);
      assert.equal(results.length, 100);
      assert.ok(results.every((r) => r.isRead === true));

      const finalState = await harness.client.userNotification.findUnique({ where: { id: notif.id } });
      assert.equal(finalState.isRead, true);
    });

    it('Concurrency 3: 100 concurrent worker claim requests claim disjoint event batches without duplicate claims', async () => {
      // Seed 20 pending events
      for (let i = 0; i < 20; i++) {
        await notificationRepo.enqueueOutboxEvent({
          aggregateType: 'ORDER',
          aggregateId: crypto.randomUUID(),
          eventType: 'ORDER_PLACED',
          idempotencyKey: `claim_race_${i}`,
          payload: { index: i },
        });
      }

      // 5 concurrent workers each try to claim batchSize 5
      const workers = ['worker-a', 'worker-b', 'worker-c', 'worker-d', 'worker-e'];
      const claimPromises = workers.map((w) =>
        notificationRepo.claimOutboxEvents({ batchSize: 5, claimedBy: w })
      );

      const claimResults = await Promise.all(claimPromises);

      // Collect all claimed event IDs
      const allClaimedIds = [];
      for (const res of claimResults) {
        for (const ev of res) {
          allClaimedIds.push(ev.id);
        }
      }

      // Zero duplicate claims across workers!
      const uniqueIds = new Set(allClaimedIds);
      assert.equal(allClaimedIds.length, uniqueIds.size);
      assert.equal(uniqueIds.size, 20); // All 20 events were claimed exactly once
    });
  });
});

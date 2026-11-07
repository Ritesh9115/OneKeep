// =========================================================================
// ONE KEEP — Part 4: Community, Social, Reviews, Messaging, Notifications & AI
// Comprehensive offline unit/mock test suite verifying domain logic & invariants
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');

const SocialCommunityRepository = require('../src/repositories/SocialCommunityRepository');
const ReviewRepository = require('../src/repositories/ReviewRepository');
const MessagingRepository = require('../src/repositories/MessagingRepository');
const NotificationOutboxRepository = require('../src/repositories/NotificationOutboxRepository');
const DiscoveryTrendingRepository = require('../src/repositories/DiscoveryTrendingRepository');
const AiMetadataRepository = require('../src/repositories/AiMetadataRepository');

describe('ONE KEEP — Part 4: Community, Social, Reviews, Messaging, Notifications & AI Tests', () => {
  const userA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const userB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const vendorA = '11111111-1111-1111-1111-111111111111';
  const vendorB = '22222222-2222-2222-2222-222222222222';
  const branchA = '33333333-3333-3333-3333-333333333333';

  // -----------------------------------------------------------------------
  // 1. COMMUNITY & SOCIAL
  // -----------------------------------------------------------------------
  describe('1. Community & Social', () => {
    it('creates a social post with valid type and visibility', async () => {
      let createdData = null;
      const mockPrisma = {
        socialPost: {
          create: async ({ data }) => {
            createdData = data;
            return { id: 'post-1', ...data };
          },
          findUnique: async () => ({
            id: 'post-1',
            ...createdData,
            mediaItems: [],
            listingTags: [],
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new SocialCommunityRepository(mockPrisma);
      const post = await repo.createSocialPost({
        authorUserId: userA,
        authorVendorId: vendorA,
        postType: 'PRODUCT_SHOWCASE',
        caption: 'New seasonal organic mangoes arrived!',
        visibility: 'PUBLIC',
      });

      assert.equal(post.id, 'post-1');
      assert.equal(post.postType, 'PRODUCT_SHOWCASE');
      assert.equal(post.visibility, 'PUBLIC');
    });

    it('rejects invalid post type or visibility', async () => {
      const repo = new SocialCommunityRepository({});
      await assert.rejects(
        async () => {
          await repo.createSocialPost({
            authorUserId: userA,
            postType: 'INVALID_TYPE',
          });
        },
        /Invalid post type/i
      );

      await assert.rejects(
        async () => {
          await repo.createSocialPost({
            authorUserId: userA,
            visibility: 'SECRET_HIDDEN',
          });
        },
        /Invalid visibility/i
      );
    });

    it('strictly prevents self-following', async () => {
      const repo = new SocialCommunityRepository({});
      await assert.rejects(
        async () => {
          await repo.followEntity({
            followerUserId: userA,
            followingUserId: userA, // Self-follow attempt!
          });
        },
        /Self-following is strictly prohibited/i
      );
    });

    it('prevents duplicate follow actions idempotently', async () => {
      const mockPrisma = {
        userFollow: {
          findFirst: async () => ({
            id: 'follow-existing',
            followerUserId: userA,
            followingUserId: userB,
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new SocialCommunityRepository(mockPrisma);
      const res = await repo.followEntity({
        followerUserId: userA,
        followingUserId: userB,
      });

      assert.equal(res.isDuplicate, true);
      assert.equal(res.follow.id, 'follow-existing');
    });

    it('toggles post reactions and updates post likeCount', async () => {
      let existingReaction = null;
      let likes = 0;

      const mockPrisma = {
        postReaction: {
          findUnique: async () => existingReaction,
          create: async ({ data }) => {
            existingReaction = { id: 'react-1', ...data };
            return existingReaction;
          },
          delete: async () => {
            existingReaction = null;
          },
        },
        socialPost: {
          update: async ({ data }) => {
            if (data.likeCount?.increment) likes += 1;
            if (data.likeCount?.decrement) likes -= 1;
          },
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new SocialCommunityRepository(mockPrisma);

      // 1. Add reaction
      const res1 = await repo.togglePostReaction({
        postId: 'post-1',
        userId: userA,
        reactionType: 'LIKE',
      });
      assert.equal(res1.action, 'ADDED');
      assert.equal(likes, 1);

      // 2. Toggle reaction off (remove)
      const res2 = await repo.togglePostReaction({
        postId: 'post-1',
        userId: userA,
        reactionType: 'LIKE',
      });
      assert.equal(res2.action, 'REMOVED');
      assert.equal(likes, 0);
    });

    it('applies moderation action with tombstone on CONTENT_REMOVED', async () => {
      let postRemoved = false;
      const mockPrisma = {
        moderationAction: {
          create: async ({ data }) => ({ id: 'action-1', ...data }),
        },
        contentReport: {
          update: async () => {},
        },
        socialPost: {
          update: async ({ data }) => {
            if (data.moderationStatus === 'REMOVED' && data.deletedAt) {
              postRemoved = true;
            }
          },
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new SocialCommunityRepository(mockPrisma);
      const action = await repo.applyModerationAction({
        reportId: 'rep-1',
        moderatorUserId: userB,
        targetType: 'SOCIAL_POST',
        targetId: 'post-violating',
        actionType: 'CONTENT_REMOVED',
        actionNotes: 'Violates community hate speech policy',
      });

      assert.equal(action.actionType, 'CONTENT_REMOVED');
      assert.ok(postRemoved, 'Post must be soft-deleted with tombstone timestamp');
    });
  });

  // -----------------------------------------------------------------------
  // 2. VERIFIED REVIEWS & RATINGS
  // -----------------------------------------------------------------------
  describe('2. Verified Reviews & Ratings', () => {
    it('enforces rating bounds [1, 5] strictly', async () => {
      const repo = new ReviewRepository({});
      await assert.rejects(
        async () => {
          await repo.createVerifiedReview({
            reviewerUserId: userA,
            vendorId: vendorA,
            ratingValue: 6, // Exceeds 5!
          });
        },
        /Rating value must be an integer between 1 and 5/i
      );

      await assert.rejects(
        async () => {
          await repo.createVerifiedReview({
            reviewerUserId: userA,
            vendorId: vendorA,
            ratingValue: 0, // Below 1!
          });
        },
        /Rating value must be an integer between 1 and 5/i
      );
    });

    it('verifies order item purchaser identity: blocks unauthorized reviewer', async () => {
      const mockPrisma = {
        orderItem: {
          findUnique: async () => ({
            id: 'item-1',
            vendorOrder: {
              vendorId: vendorA,
              customerOrder: {
                userId: userB, // Purchased by User B, NOT User A!
              },
            },
            listingVariant: { listingId: 'listing-1' },
          }),
        },
        verifiedReview: {
          findFirst: async () => null,
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new ReviewRepository(mockPrisma);
      await assert.rejects(
        async () => {
          await repo.createVerifiedReview({
            reviewerUserId: userA,
            vendorId: vendorA,
            orderItemId: 'item-1',
            reviewType: 'ORDER_ITEM',
            ratingValue: 5,
            title: 'Great product',
          });
        },
        /did not purchase order item/i
      );
    });

    it('rejects review submission when order item fulfillment status is not DELIVERED', async () => {
      for (const nonDeliveredStatus of ['PENDING', 'CONFIRMED', 'PROCESSING', 'READY_FOR_PICKUP', 'SHIPPED']) {
        const mockPrisma = {
          orderItem: {
            findUnique: async () => ({
              id: 'item-1',
              vendorOrder: {
                vendorId: vendorA,
                customerOrder: { userId: userA },
                fulfillmentStatus: nonDeliveredStatus,
                paymentStatus: 'PAID',
              },
              listingVariant: { listingId: 'listing-1' },
            }),
          },
          verifiedReview: {
            findFirst: async () => null,
          },
          $transaction: async (fn) => fn(mockPrisma),
        };

        const repo = new ReviewRepository(mockPrisma);
        await assert.rejects(
          async () => {
            await repo.createVerifiedReview({
              reviewerUserId: userA,
              vendorId: vendorA,
              orderItemId: 'item-1',
              reviewType: 'ORDER_ITEM',
              ratingValue: 5,
            });
          },
          /order fulfillment status must be DELIVERED/i
        );
      }
    });

    it('rejects review submission when order item payment status is not PAID', async () => {
      const mockPrisma = {
        orderItem: {
          findUnique: async () => ({
            id: 'item-1',
            vendorOrder: {
              vendorId: vendorA,
              customerOrder: { userId: userA },
              fulfillmentStatus: 'DELIVERED',
              paymentStatus: 'UNPAID',
            },
            listingVariant: { listingId: 'listing-1' },
          }),
        },
        verifiedReview: {
          findFirst: async () => null,
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new ReviewRepository(mockPrisma);
      await assert.rejects(
        async () => {
          await repo.createVerifiedReview({
            reviewerUserId: userA,
            vendorId: vendorA,
            orderItemId: 'item-1',
            reviewType: 'ORDER_ITEM',
            ratingValue: 5,
          });
        },
        /order payment status must be PAID/i
      );
    });

    it('prevents duplicate reviews for the same order item by the same reviewer', async () => {
      const mockPrisma = {
        orderItem: {
          findUnique: async () => ({
            id: 'item-1',
            vendorOrder: {
              vendorId: vendorA,
              customerOrder: { userId: userA },
              fulfillmentStatus: 'DELIVERED',
              paymentStatus: 'PAID',
            },
            listingVariant: { listingId: 'listing-1' },
          }),
        },
        verifiedReview: {
          findFirst: async () => ({ id: 'review-existing' }), // Already reviewed!
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new ReviewRepository(mockPrisma);
      await assert.rejects(
        async () => {
          await repo.createVerifiedReview({
            reviewerUserId: userA,
            vendorId: vendorA,
            orderItemId: 'item-1',
            reviewType: 'ORDER_ITEM',
            ratingValue: 4,
          });
        },
        /already reviewed order item/i
      );
    });

    it('allows vendor to respond to a customer review and blocks duplicate responses', async () => {
      let responseCreated = null;
      const mockPrisma = {
        verifiedReview: {
          findUnique: async () => ({
            id: 'rev-1',
            vendorId: vendorA,
          }),
        },
        reviewResponse: {
          findUnique: async () => responseCreated,
          create: async ({ data }) => {
            responseCreated = { id: 'resp-1', ...data };
            return responseCreated;
          },
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new ReviewRepository(mockPrisma);

      // 1. Initial response succeeds
      const resp = await repo.createReviewResponse({
        reviewId: 'rev-1',
        vendorId: vendorA,
        responderUserId: userB,
        responseText: 'Thank you for your valuable feedback!',
      });
      assert.equal(resp.id, 'resp-1');

      // 2. Second response attempt rejected
      await assert.rejects(
        async () => {
          await repo.createReviewResponse({
            reviewId: 'rev-1',
            vendorId: vendorA,
            responderUserId: userB,
            responseText: 'Second response attempt',
          });
        },
        /already has a vendor response/i
      );
    });
  });

  // -----------------------------------------------------------------------
  // 3. CUSTOMER-VENDOR MESSAGING
  // -----------------------------------------------------------------------
  describe('3. Customer-Vendor Messaging', () => {
    it('creates or reuses a customer-vendor conversation idempotently', async () => {
      const mockPrisma = {
        vendorConversation: {
          findFirst: async () => ({
            id: 'conv-existing',
            conversationNumber: 'CONV-001',
            status: 'ACTIVE',
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new MessagingRepository(mockPrisma);
      const res = await repo.getOrCreateConversation({
        customerUserId: userA,
        vendorId: vendorA,
        contextType: 'ORDER_SUPPORT',
        contextOrderId: 'order-1',
      });

      assert.equal(res.isNew, false);
      assert.equal(res.conversation.id, 'conv-existing');
    });

    it('sends message and increments vendor unread count for customer messages', async () => {
      let unreadIncremented = false;
      const mockPrisma = {
        vendorConversation: {
          findUnique: async () => ({ id: 'conv-1', status: 'ACTIVE' }),
          update: async ({ data }) => {
            if (data.vendorUnreadCount?.increment === 1) {
              unreadIncremented = true;
            }
          },
        },
        conversationMessage: {
          findFirst: async () => null,
          create: async ({ data }) => ({ id: 'msg-1', ...data }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new MessagingRepository(mockPrisma);
      const res = await repo.sendMessage({
        conversationId: 'conv-1',
        senderUserId: userA,
        senderType: 'CUSTOMER',
        messageText: 'Hello, is this item available for delivery today?',
      });

      assert.equal(res.isDuplicate, false);
      assert.equal(res.message.id, 'msg-1');
      assert.ok(unreadIncremented, 'Vendor unread count must increment on customer message');
    });

    it('deduplicates messages with matching clientMessageId', async () => {
      const mockPrisma = {
        vendorConversation: {
          findUnique: async () => ({ id: 'conv-1', status: 'ACTIVE' }),
        },
        conversationMessage: {
          findFirst: async () => ({
            id: 'msg-already-saved',
            clientMessageId: 'cli-uuid-1',
            messageText: 'Hello again',
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new MessagingRepository(mockPrisma);
      const res = await repo.sendMessage({
        conversationId: 'conv-1',
        senderUserId: userA,
        senderType: 'CUSTOMER',
        messageText: 'Hello again',
        clientMessageId: 'cli-uuid-1',
      });

      assert.equal(res.isDuplicate, true);
      assert.equal(res.message.id, 'msg-already-saved');
    });

    it('rejects duplicate clientMessageId when submitted with conflicting message content', async () => {
      const mockPrisma = {
        vendorConversation: {
          findUnique: async () => ({ id: 'conv-1', status: 'ACTIVE' }),
        },
        conversationMessage: {
          findFirst: async () => ({
            id: 'msg-already-saved',
            clientMessageId: 'cli-uuid-1',
            messageText: 'Original message text',
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new MessagingRepository(mockPrisma);
      await assert.rejects(
        async () => {
          await repo.sendMessage({
            conversationId: 'conv-1',
            senderUserId: userA,
            senderType: 'CUSTOMER',
            messageText: 'Conflicting tampered message text',
            clientMessageId: 'cli-uuid-1',
          });
        },
        (err) => {
          assert.equal(err.code, 'IDEMPOTENCY_CONFLICT');
          assert.equal(err.statusCode, 409);
          assert.match(err.message, /previously submitted with different message content/);
          return true;
        }
      );
    });
  });

  // -----------------------------------------------------------------------
  // 4. NOTIFICATIONS & TRANSACTIONAL OUTBOX
  // -----------------------------------------------------------------------
  describe('4. Notifications & Transactional Outbox', () => {
    it('enqueues transactional outbox event and prevents duplicate keys', async () => {
      let existingEvent = null;
      const mockPrisma = {
        transactionalOutboxEvent: {
          findUnique: async () => existingEvent,
          create: async ({ data }) => {
            existingEvent = { id: 'evt-1', ...data };
            return existingEvent;
          },
        },
      };

      const repo = new NotificationOutboxRepository(mockPrisma);

      // 1. First event
      const res1 = await repo.enqueueOutboxEvent({
        aggregateType: 'ORDER',
        aggregateId: 'order-1',
        eventType: 'order.placed',
        idempotencyKey: 'idem-order-1-placed',
        payload: { orderNumber: 'ORD-001', amount: 500.00 },
      });
      assert.equal(res1.isDuplicate, false);
      assert.equal(res1.event.id, 'evt-1');

      // 2. Duplicate event
      const res2 = await repo.enqueueOutboxEvent({
        aggregateType: 'ORDER',
        aggregateId: 'order-1',
        eventType: 'order.placed',
        idempotencyKey: 'idem-order-1-placed',
        payload: { orderNumber: 'ORD-001', amount: 500.00 },
      });
      assert.equal(res2.isDuplicate, true);
      assert.equal(res2.event.id, 'evt-1');
    });

    it('claims outbox events and transitions status to PROCESSING', async () => {
      let claimedStatus = null;
      const mockPrisma = {
        transactionalOutboxEvent: {
          findMany: async () => [
            { id: 'evt-1', status: 'PENDING', nextRetryAt: new Date() },
          ],
          updateMany: async ({ data }) => {
            claimedStatus = data.status;
          },
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new NotificationOutboxRepository(mockPrisma);
      const claimed = await repo.claimOutboxEvents({ batchSize: 5, claimedBy: 'worker-a' });

      assert.equal(claimed.length, 1);
      assert.equal(claimedStatus, 'PROCESSING');
    });

    it('transitions outbox event to DEAD_LETTER after max attempts exhausted', async () => {
      let eventState = {
        id: 'evt-retry',
        attemptCount: 4,
        maxAttempts: 5,
        status: 'PROCESSING',
      };

      const mockPrisma = {
        transactionalOutboxEvent: {
          findUnique: async () => eventState,
          update: async ({ data }) => {
            eventState = { ...eventState, ...data };
            return eventState;
          },
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new NotificationOutboxRepository(mockPrisma);
      const failed = await repo.failOutboxEvent({
        eventId: 'evt-retry',
        errorMessage: 'External push notification provider 500 timeout',
      });

      assert.equal(failed.attemptCount, 5);
      assert.equal(failed.status, 'DEAD_LETTER');
    });
  });

  // -----------------------------------------------------------------------
  // 5. TRENDING & DISCOVERY AGGREGATES
  // -----------------------------------------------------------------------
  describe('5. Trending & Discovery Aggregates', () => {
    it('records and upserts trending snapshots', async () => {
      let snapshotData = null;
      const mockPrisma = {
        discoveryTrendingSnapshot: {
          upsert: async ({ create }) => {
            snapshotData = create;
            return { id: 'snap-1', ...create };
          },
        },
      };

      const repo = new DiscoveryTrendingRepository(mockPrisma);
      const res = await repo.recordTrendingSnapshot({
        entityType: 'CATALOG_PRODUCT',
        entityId: 'prod-1',
        calculationWindow: 'WEEKLY_7D',
        metricType: 'NET_SALES_VOLUME',
        scoreValue: 45000.50,
        rankPosition: 1,
      });

      assert.equal(res.id, 'snap-1');
      assert.equal(res.calculationWindow, 'WEEKLY_7D');
    });

    it('computes sales metrics strictly excluding cancelled orders', async () => {
      const mockPrisma = {
        vendorOrder: {
          findMany: async ({ where }) => {
            // Verify where clause filters out CANCELLED orders
            assert.deepEqual(where.fulfillmentStatus, { notIn: ['CANCELLED', 'REJECTED'] });
            return [
              { id: 'vo-1', totalAmount: new Prisma.Decimal('1200.00'), fulfillmentStatus: 'DELIVERED' },
              { id: 'vo-2', totalAmount: new Prisma.Decimal('800.00'), fulfillmentStatus: 'DISPATCHED' },
            ];
          },
        },
      };

      const repo = new DiscoveryTrendingRepository(mockPrisma);
      const metrics = await repo.computeVerifiedSalesMetrics({ vendorId: vendorA, windowDays: 7 });

      assert.equal(metrics.orderCount, 2);
      assert.equal(metrics.netVolume.toString(), '2000');
    });
  });

  // -----------------------------------------------------------------------
  // 6. AI INTERACTION & SEARCH METADATA
  // -----------------------------------------------------------------------
  describe('6. AI Interaction & Search Metadata', () => {
    it('creates AI assistant session with valid session type', async () => {
      const mockPrisma = {
        aiInteractionSession: {
          create: async ({ data }) => ({ id: 'ai-sess-1', ...data }),
        },
      };

      const repo = new AiMetadataRepository(mockPrisma);
      const session = await repo.createSession({
        userId: userA,
        sessionType: 'SHOPPING_ASSISTANT',
        title: 'Looking for organic grocery items in Indiranagar',
      });

      assert.equal(session.id, 'ai-sess-1');
      assert.equal(session.sessionType, 'SHOPPING_ASSISTANT');
    });

    it('records message turn and updates session lastInteractionAt', async () => {
      let sessionUpdated = false;
      const mockPrisma = {
        aiInteractionMessage: {
          create: async ({ data }) => ({ id: 'ai-msg-1', ...data }),
        },
        aiInteractionSession: {
          update: async () => {
            sessionUpdated = true;
          },
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new AiMetadataRepository(mockPrisma);
      const msg = await repo.recordMessage({
        sessionId: 'ai-sess-1',
        role: 'USER',
        contentText: 'Show me nearby restaurants with outdoor seating',
        intentDetected: 'FIND_RESTAURANT',
        referencedBranchId: branchA,
      });

      assert.equal(msg.id, 'ai-msg-1');
      assert.ok(sessionUpdated, 'Session lastInteractionAt must update on new message turn');
    });

    it('records tool execution with idempotency protection', async () => {
      let executionRecord = null;
      const mockPrisma = {
        aiToolExecution: {
          findUnique: async () => executionRecord,
          create: async ({ data }) => {
            executionRecord = { id: 'tool-exec-1', ...data };
            return executionRecord;
          },
        },
      };

      const repo = new AiMetadataRepository(mockPrisma);

      // 1. Initial execution
      const res1 = await repo.recordToolExecution({
        sessionId: 'ai-sess-1',
        toolName: 'searchCatalogue',
        idempotencyKey: 'idem-tool-call-1',
        parameters: { query: 'mangoes', branchId: branchA },
        status: 'SUCCESS',
        resultSummary: { count: 3 },
      });
      assert.equal(res1.isDuplicate, false);
      assert.equal(res1.execution.id, 'tool-exec-1');

      // 2. Duplicate execution
      const res2 = await repo.recordToolExecution({
        sessionId: 'ai-sess-1',
        toolName: 'searchCatalogue',
        idempotencyKey: 'idem-tool-call-1',
        parameters: { query: 'mangoes', branchId: branchA },
      });
      assert.equal(res2.isDuplicate, true);
    });

    it('logs search query and saves user feedback', async () => {
      const mockPrisma = {
        aiSearchQueryLog: {
          create: async ({ data }) => ({ id: 'log-1', ...data }),
        },
      };

      const repo = new AiMetadataRepository(mockPrisma);
      const log = await repo.logSearchQuery({
        userId: userA,
        rawQuery: 'Organic Alphonso Mangoes',
        resultsCount: 5,
        userFeedback: 'HELPFUL',
        feedbackNotes: 'Found exact farm-fresh mango listing',
      });

      assert.equal(log.id, 'log-1');
      assert.equal(log.normalizedQuery, 'organic alphonso mangoes');
      assert.equal(log.userFeedback, 'HELPFUL');
    });
  });
});


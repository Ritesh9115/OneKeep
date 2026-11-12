// =========================================================================
// ONE KEEP — Server-Sent Events (SSE) Real-Time Transport Manager (MOD-12)
// Multi-instance distributed event transport via Redis Pub/Sub,
// with connection lifecycle management, heartbeat keep-alive,
// Last-Event-ID cursor replay, and tenant/branch authorization enforcement.
// =========================================================================

const crypto = require('crypto');
const { redisManager } = require('../cache/redis.client');
const { getPrismaClient } = require('../prisma/client');

class SSEManager {
  constructor({ redis = redisManager } = {}) {
    this.redis = redis;
    // Map of conversationId -> Set<{ id, res, userId, vendorId, branchId, isAllBranches }>
    this.conversationClients = new Map();
    // Map of userId -> Set<{ id, res }>
    this.userClients = new Map();
    // Map of postId -> Set<{ id, res, userId }>
    this.postClients = new Map();

    this.subscriberClient = null;
    this.publisherClient = null;
    this.channelName = 'onekeep:realtime:events';
    this.heartbeatInterval = null;

    if (process.env.NODE_ENV !== 'test' || process.env.ENABLE_SSE_PUBSUB) {
      this._initPubSub();
    }
    if (process.env.NODE_ENV !== 'test' || process.env.ENABLE_SSE_HEARTBEAT) {
      this._startHeartbeat();
    }
  }

  /**
   * Initialize Redis Pub/Sub subscriber and publisher for multi-instance sync
   */
  _initPubSub() {
    try {
      if (this.redis && typeof this.redis.getClient === 'function' && this.redis.isReady) {
        const client = this.redis.getClient();
        if (client && typeof client.duplicate === 'function') {
          this.subscriberClient = client.duplicate();
          this.publisherClient = client.duplicate();

          this.subscriberClient.subscribe(this.channelName, (err) => {
            if (err) {
              // Non-fatal, local in-process delivery remains active
            }
          });

          this.subscriberClient.on('message', (channel, messageStr) => {
            if (channel === this.channelName) {
              try {
                const payload = JSON.parse(messageStr);
                this._deliverLocally(payload);
              } catch (_) {}
            }
          });
        }
      }
    } catch (_) {
      // Operating in resilient standalone / in-process mode
    }
  }

  /**
   * Start 20-second heartbeat ping to prevent connection drops through NATs/proxies
   */
  _startHeartbeat() {
    this.heartbeatInterval = setInterval(() => {
      const ping = ': ping\n\n';
      for (const clients of this.conversationClients.values()) {
        for (const client of clients) {
          try {
            client.res.write(ping);
          } catch (_) {}
        }
      }
      for (const clients of this.userClients.values()) {
        for (const client of clients) {
          try {
            client.res.write(ping);
          } catch (_) {}
        }
      }
      for (const clients of this.postClients.values()) {
        for (const client of clients) {
          try {
            client.res.write(ping);
          } catch (_) {}
        }
      }
    }, 20000);

    if (this.heartbeatInterval.unref) {
      this.heartbeatInterval.unref();
    }
  }

  /**
   * Register an SSE client for a specific conversation
   */
  async registerConversationClient({
    conversationId,
    req,
    res,
    userContext,
    conversationBranchId = null,
    prisma = null,
  }) {
    // Write SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const clientId = crypto.randomUUID();
    const vendorScope = userContext.vendorScopes?.find((vs) => vs.vendorId === userContext.vendorId);

    const clientEntry = {
      id: clientId,
      res,
      userId: userContext.id,
      vendorId: userContext.vendorId || null,
      branchId: conversationBranchId,
      isAllBranches: Boolean(vendorScope?.isAllBranches || userContext.isCoreAdmin),
      authorizedBranchIds: vendorScope?.branchIds || [],
    };

    if (!this.conversationClients.has(conversationId)) {
      this.conversationClients.set(conversationId, new Set());
    }
    this.conversationClients.get(conversationId).add(clientEntry);

    // Initial handshake comment and subscription ACK
    res.write(`: connected (clientId: ${clientId})\n\n`);
    this.sendEventToClient(res, 'subscription.ack', {
      status: 'SUBSCRIBED',
      channel: `conversation:${conversationId}`,
      timestamp: new Date().toISOString(),
    });

    // Durable Last-Event-ID Cursor Replay
    const lastEventId = req.headers?.['last-event-id'] || req.query?.lastEventId || null;
    if (lastEventId) {
      await this._replayConversationEvents({
        conversationId,
        lastEventId,
        res,
        prisma,
      });
    }

    req.on('close', () => {
      this.unregisterConversationClient(conversationId, clientId);
    });

    return clientId;
  }

  /**
   * Replay missed messages from durable PostgreSQL conversation_messages
   */
  async _replayConversationEvents({ conversationId, lastEventId, res, prisma }) {
    try {
      const db = prisma || (typeof getPrismaClient === 'function' ? getPrismaClient() : null);
      if (!db || !db.conversationMessage) return;

      const lastMsg = await db.conversationMessage.findUnique({
        where: { id: lastEventId },
      });

      if (!lastMsg) {
        // Unknown, deleted, or expired cursor
        this.sendEventToClient(res, 'stream.resync_required', {
          reason: 'CURSOR_EXPIRED_OR_UNKNOWN',
          lastEventId,
          instruction: 'Perform authoritative REST fetch via GET /conversations/:id/messages',
        });
        return;
      }

      const missed = await db.conversationMessage.findMany({
        where: {
          conversationId,
          createdAt: { gt: lastMsg.createdAt },
        },
        orderBy: { createdAt: 'asc' },
        take: 101, // Detect overflow past 100
      });

      if (missed.length > 100) {
        this.sendEventToClient(res, 'stream.resync_required', {
          reason: 'REPLAY_LIMIT_EXCEEDED',
          missedCount: missed.length,
          instruction: 'Perform authoritative REST fetch via GET /conversations/:id/messages',
        });
        return;
      }

      for (const msg of missed) {
        const formatted = {
          ...msg,
          isUnsent: Boolean(msg.deletedAt),
          content: msg.deletedAt ? 'This message was unsent' : msg.messageText,
        };
        this.sendEventToClient(res, 'message.created', formatted, msg.id);
      }
    } catch (_) {
      this.sendEventToClient(res, 'stream.resync_required', {
        reason: 'REPLAY_QUERY_FAILED',
        instruction: 'Perform authoritative REST fetch via GET /conversations/:id/messages',
      });
    }
  }

  /**
   * Unregister an SSE client from a tracked client map by key and clientId
   */
  _unregisterClientFromMap(clientMap, targetKey, clientId) {
    const clients = clientMap.get(targetKey);
    if (!clients) return;
    for (const client of clients) {
      if (client.id === clientId) {
        clients.delete(client);
        break;
      }
    }
    if (clients.size === 0) {
      clientMap.delete(targetKey);
    }
  }

  /**
   * Unregister an SSE client from a conversation
   */
  unregisterConversationClient(conversationId, clientId) {
    this._unregisterClientFromMap(this.conversationClients, conversationId, clientId);
  }

  /**
   * Unregister a user-level SSE client (inbox / notifications)
   */
  unregisterUserClient(userId, clientId) {
    this._unregisterClientFromMap(this.userClients, userId, clientId);
  }

  /**
   * Register a user-level SSE client (for inbox / notification / unread count updates)
   */
  async registerUserClient({ req, res, userContext, prisma = null }) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const clientId = crypto.randomUUID();
    const clientEntry = { id: clientId, res, userId: userContext.id };

    if (!this.userClients.has(userContext.id)) {
      this.userClients.set(userContext.id, new Set());
    }
    this.userClients.get(userContext.id).add(clientEntry);

    res.write(`: connected (clientId: ${clientId})\n\n`);
    this.sendEventToClient(res, 'subscription.ack', {
      status: 'SUBSCRIBED',
      channel: `user:${userContext.id}`,
      timestamp: new Date().toISOString(),
    });

    // Durable User Event Cursor Replay (Notifications)
    const lastEventId = req.headers?.['last-event-id'] || req.query?.lastEventId || null;
    if (lastEventId) {
      await this._replayUserNotifications({
        userId: userContext.id,
        lastEventId,
        res,
        prisma,
      });
    }

    req.on('close', () => {
      this.unregisterUserClient(userContext.id, clientId);
    });

    return clientId;
  }

  /**
   * Replay missed user notifications from durable PostgreSQL user_notifications
   */
  async _replayUserNotifications({ userId, lastEventId, res, prisma }) {
    try {
      const db = prisma || (typeof getPrismaClient === 'function' ? getPrismaClient() : null);
      if (!db || !db.userNotification) return;

      const lastNotif = await db.userNotification.findUnique({
        where: { id: lastEventId },
      });

      if (!lastNotif || lastNotif.recipientUserId !== userId) {
        this.sendEventToClient(res, 'stream.resync_required', {
          reason: 'CURSOR_EXPIRED_OR_UNKNOWN',
          lastEventId,
          instruction: 'Perform authoritative REST fetch via GET /api/v1/notifications',
        });
        return;
      }

      const missed = await db.userNotification.findMany({
        where: {
          recipientUserId: userId,
          createdAt: { gt: lastNotif.createdAt },
        },
        orderBy: { createdAt: 'asc' },
        take: 51,
      });

      if (missed.length > 50) {
        this.sendEventToClient(res, 'stream.resync_required', {
          reason: 'REPLAY_LIMIT_EXCEEDED',
          instruction: 'Perform authoritative REST fetch via GET /api/v1/notifications',
        });
        return;
      }

      for (const notif of missed) {
        this.sendEventToClient(res, 'notification.received', notif, notif.id);
      }
    } catch (_) {
      this.sendEventToClient(res, 'stream.resync_required', {
        reason: 'REPLAY_QUERY_FAILED',
        instruction: 'Perform authoritative REST fetch via GET /api/v1/notifications',
      });
    }
  }

  /**
   * Format and send a single SSE event to a response stream
   */
  sendEventToClient(res, eventName, data, eventId = null) {
    try {
      const idStr = eventId ? `id: ${eventId}\n` : `id: ${Date.now()}\n`;
      const eventStr = `event: ${eventName}\n`;
      const dataStr = `data: ${JSON.stringify(data)}\n\n`;
      res.write(`${idStr}${eventStr}${dataStr}`);
    } catch (_) {}
  }

  /**
   * Broadcast an event to a conversation stream across cluster via Redis Pub/Sub
   */
  async broadcastToConversation(conversationId, eventName, data, { branchId = null } = {}) {
    const payload = {
      targetType: 'CONVERSATION',
      targetId: conversationId,
      branchId,
      eventName,
      data,
      eventId: data.id || crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };

    // 1. Deliver locally to clients connected to this instance
    this._deliverLocally(payload);

    // 2. Publish to Redis channel for peer instances
    if (this.publisherClient && typeof this.publisherClient.publish === 'function') {
      try {
        await this.publisherClient.publish(this.channelName, JSON.stringify(payload));
      } catch (_) {}
    }
  }

  /**
   * Broadcast an event to a specific user across cluster
   */
  async broadcastToUser(userId, eventName, data) {
    const payload = {
      targetType: 'USER',
      targetId: userId,
      eventName,
      data,
      eventId: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };

    this._deliverLocally(payload);

    if (this.publisherClient && typeof this.publisherClient.publish === 'function') {
      try {
        await this.publisherClient.publish(this.channelName, JSON.stringify(payload));
      } catch (_) {}
    }
  }

  /**
   * Deliver event to local in-process connected clients with branch authorization filtering
   */
  _deliverLocally(payload) {
    const { targetType, targetId, branchId, eventName, data, eventId } = payload;

    if (targetType === 'CONVERSATION') {
      const clients = this.conversationClients.get(targetId);
      if (clients) {
        for (const client of clients) {
          // Cross-branch check: if client is branch staff and conversation is bound to a specific branch
          const targetBranch = branchId || client.branchId;
          if (client.vendorId && !client.isAllBranches && targetBranch) {
            if (!client.authorizedBranchIds || !client.authorizedBranchIds.includes(targetBranch)) {
              continue; // Skip delivery to unauthorized branch staff
            }
          }
          this.sendEventToClient(client.res, eventName, data, eventId);
        }
      }
    } else if (targetType === 'USER') {
      const clients = this.userClients.get(targetId);
      if (clients) {
        for (const client of clients) {
          this.sendEventToClient(client.res, eventName, data, eventId);
        }
      }
    }
  }

  /**
   * Clean shutdown of SSE manager
   */
  close() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }
    if (this.subscriberClient) {
      try {
        this.subscriberClient.disconnect();
      } catch (_) {}
    }
    if (this.publisherClient) {
      try {
        this.publisherClient.disconnect();
      } catch (_) {}
    }
  }
}

const sseManager = new SSEManager();

module.exports = {
  SSEManager,
  sseManager,
};

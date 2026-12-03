// =========================================================================
// WYNKIE — Customer-Vendor Messaging API & SSE Real-time Service
// Supports conversation listing, cursor pagination, message sending with
// idempotency keys & media attachments, and short-lived ticket SSE streams.
// =========================================================================

import { apiRequest, API_BASE_URL } from './apiClient';

function buildStreamUrl(path, ticket) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = `${API_BASE_URL}${cleanPath}`;
  if (!ticket) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}ticket=${encodeURIComponent(ticket)}`;
}

export const messagingService = {
  /**
   * List customer and authorized branch-scoped conversations
   */
  async listConversations(signal, options = {}) {
    const res = await apiRequest('/messaging/conversations', {
      method: 'GET',
      params: {
        scope: options.scope || 'all',
        vendorId: options.vendorId,
        cursor: options.cursor,
        limit: options.limit,
      },
      signal,
    });
    return res.data?.items || res.data?.conversations || (Array.isArray(res.data) ? res.data : []);
  },

  /**
   * Retrieve total unread conversations count via lightweight server COUNT endpoint
   */
  async getUnreadCount(signal) {
    try {
      const res = await apiRequest('/messaging/unread-count', {
        method: 'GET',
        signal,
      });
      return Number(res.data?.unreadCount ?? res.data?.count ?? 0);
    } catch {
      return 0;
    }
  },

  /**
   * Retrieve conversation header & messages with cursor pagination
   */
  async getMessages(conversationId, cursor, limit = 50, signal) {
    const res = await apiRequest(
      `/messaging/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: 'GET',
        params: { cursor, limit },
        signal,
      }
    );
    return {
      conversation: res.data?.conversation || null,
      messages: res.data?.items || res.data?.messages || (Array.isArray(res.data) ? res.data : []),
      nextCursor: res.data?.nextCursor || null,
      hasMore: Boolean(res.data?.hasMore),
    };
  },

  /**
   * Send a direct message with client idempotency key & optional uploaded mediaAssetId
   */
  async sendMessage(conversationId, content, clientMessageId, options = {}) {
    const cid = clientMessageId || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const payload = {
      messageText: content,
      clientMessageId: cid,
    };
    if (options?.mediaAssetId) {
      payload.mediaAssetId = options.mediaAssetId;
    }
    const res = await apiRequest(
      `/messaging/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return res.data?.message || res.data;
  },

  /**
   * Mark messages as delivered for a conversation
   */
  async markDelivered(conversationId, messageIds) {
    if (!conversationId || !messageIds || messageIds.length === 0) return null;
    try {
      const res = await apiRequest(
        `/messaging/conversations/${encodeURIComponent(conversationId)}/delivered`,
        {
          method: 'POST',
          body: JSON.stringify({ messageIds }),
        }
      );
      return res.data;
    } catch {
      return null;
    }
  },

  /**
   * Mark messages as read for a conversation
   */
  async markRead(conversationId, messageIds) {
    if (!conversationId || !messageIds || messageIds.length === 0) return null;
    try {
      const res = await apiRequest(
        `/messaging/conversations/${encodeURIComponent(conversationId)}/read`,
        {
          method: 'POST',
          body: JSON.stringify({ messageIds }),
        }
      );
      return res.data;
    } catch {
      return null;
    }
  },

  /**
   * Unsend a message for everyone (author-only)
   */
  async unsendMessage(conversationId, messageId) {
    if (!conversationId || !messageId) return null;
    const res = await apiRequest(
      `/messaging/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
      {
        method: 'DELETE',
      }
    );
    return res.data;
  },

  /**
   * Initiate or resume a conversation with a vendor
   */
  async createConversation(vendorId, branchId, subjectOrOptions) {
    const opts =
      typeof subjectOrOptions === 'string'
        ? { subject: subjectOrOptions }
        : subjectOrOptions || {};

    const body = { vendorId };
    if (branchId) body.branchId = branchId;
    if (opts.subject) body.subject = opts.subject;
    if (opts.contextOrderId) {
      body.contextOrderId = opts.contextOrderId;
      body.contextType = opts.contextType || 'ORDER_INQUIRY';
    } else if (opts.contextListingId) {
      body.contextListingId = opts.contextListingId;
      if (opts.contextType) body.contextType = opts.contextType;
    } else if (opts.contextType) {
      body.contextType = opts.contextType;
    }

    const res = await apiRequest('/messaging/conversations', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return res.data?.conversation || res.data;
  },

  /**
   * Issue short-lived opaque SSE ticket for EventSource authentication
   */
  async getSseTicket(signal) {
    const res = await apiRequest('/messaging/sse-token', {
      method: 'POST',
      signal,
    });
    return res.data?.ticket || null;
  },

  /**
   * Connect to conversation SSE stream using a short-lived ticket with polling fallback
   */
  subscribeToStream(conversationId, onMessageOrHandlers, onError) {
    const handlers =
      typeof onMessageOrHandlers === 'function'
        ? { onMessage: onMessageOrHandlers }
        : onMessageOrHandlers || {};

    let eventSource = null;
    let pollInterval = null;
    let isDisposed = false;
    const controller = new AbortController();

    const startPolling = () => {
      if (pollInterval || isDisposed) return;
      handlers.onConnectionChange?.('POLLING');
      pollInterval = setInterval(async () => {
        if (isDisposed) return;
        try {
          const latest = await messagingService.getMessages(conversationId, undefined, 10);
          if (latest.messages && latest.messages.length > 0 && handlers.onMessage) {
            latest.messages.forEach(handlers.onMessage);
          }
        } catch {
          // Transient polling error ignored until next interval
        }
      }, 8000);
    };

    const connect = async () => {
      if (typeof EventSource === 'undefined') {
        startPolling();
        return;
      }

      try {
        const ticket = await messagingService.getSseTicket(controller.signal);
        if (isDisposed) return;
        if (!ticket) {
          startPolling();
          return;
        }

        const url = buildStreamUrl(
          `/messaging/conversations/${encodeURIComponent(conversationId)}/stream`,
          ticket
        );
        eventSource = new EventSource(url, { withCredentials: true });

        eventSource.onopen = () => {
          handlers.onConnectionChange?.('LIVE');
          if (pollInterval) {
            clearInterval(pollInterval);
            pollInterval = null;
          }
        };

        eventSource.addEventListener('message.created', (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data && (data.id || data.content || data.messageText)) {
              handlers.onMessage?.(data);
            }
          } catch {}
        });

        eventSource.addEventListener('message.delivered', (event) => {
          try {
            const data = JSON.parse(event.data);
            handlers.onDelivered?.(data);
          } catch {}
        });

        eventSource.addEventListener('message.read', (event) => {
          try {
            const data = JSON.parse(event.data);
            handlers.onRead?.(data);
          } catch {}
        });

        eventSource.addEventListener('message.deleted', (event) => {
          try {
            const data = JSON.parse(event.data);
            handlers.onDeleted?.(data);
          } catch {}
        });

        eventSource.onerror = (err) => {
          if (eventSource) {
            try {
              eventSource.close();
            } catch {}
            eventSource = null;
          }
          if (onError) onError(err);
          startPolling();
        };
      } catch (err) {
        if (!isDisposed) {
          if (onError) onError(err);
          startPolling();
        }
      }
    };

    connect();

    return () => {
      isDisposed = true;
      controller.abort();
      if (eventSource) {
        try {
          eventSource.close();
        } catch {}
      }
      if (pollInterval) {
        clearInterval(pollInterval);
      }
    };
  },

  /**
   * Connect to user-level SSE channel for live inbox updates and notifications
   */
  subscribeToUserStream(handlers = {}, onError) {
    let eventSource = null;
    let pollInterval = null;
    let isDisposed = false;
    const controller = new AbortController();

    const startPolling = () => {
      if (pollInterval || isDisposed) return;
      pollInterval = setInterval(async () => {
        if (isDisposed) return;
        try {
          const list = await messagingService.listConversations(undefined, { limit: 20 });
          if (list && list.length > 0 && handlers.onInboxUpdated) {
            const firstWithRecent = list.find((c) => c.lastMessage);
            if (firstWithRecent) {
              handlers.onInboxUpdated({
                conversationId: firstWithRecent.id,
                lastMessage: firstWithRecent.lastMessage,
              });
            }
          }
        } catch {
          // ignore transient polling errors
        }
      }, 15000);
    };

    const connect = async () => {
      if (typeof EventSource === 'undefined') {
        startPolling();
        return;
      }
      try {
        const ticket = await messagingService.getSseTicket(controller.signal);
        if (isDisposed) return;
        if (!ticket) {
          startPolling();
          return;
        }

        const url = buildStreamUrl('/messaging/stream', ticket);
        eventSource = new EventSource(url, { withCredentials: true });

        eventSource.onopen = () => {
          if (pollInterval) {
            clearInterval(pollInterval);
            pollInterval = null;
          }
        };

        eventSource.addEventListener('inbox.updated', (event) => {
          try {
            const data = JSON.parse(event.data);
            handlers.onInboxUpdated?.(data);
          } catch {}
        });

        eventSource.addEventListener('notification.received', (event) => {
          try {
            const data = JSON.parse(event.data);
            handlers.onNotification?.(data);
          } catch {}
        });

        eventSource.onerror = (err) => {
          if (eventSource) {
            try {
              eventSource.close();
            } catch {}
            eventSource = null;
          }
          if (onError) onError(err);
          startPolling();
        };
      } catch (err) {
        if (!isDisposed) {
          if (onError) onError(err);
          startPolling();
        }
      }
    };

    connect();

    return () => {
      isDisposed = true;
      controller.abort();
      if (eventSource) {
        try {
          eventSource.close();
        } catch {}
      }
      if (pollInterval) {
        clearInterval(pollInterval);
      }
    };
  },

  /**
   * Alias for subscribeToStream
   */
  subscribeToConversation(conversationId, onMessage, onError) {
    return this.subscribeToStream(conversationId, onMessage, onError);
  },
};

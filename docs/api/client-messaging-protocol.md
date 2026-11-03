# ONE KEEP — Client Messaging & Real-Time Transport Protocol (MOD-12)

**Version:** 1.0  
**Status:** Canonical Production Protocol  
**Date:** 2026-11-04  
**Applies to:** Web (React), Mobile (iOS / Android), and 3rd-Party Integrations

---

## 1. Architecture Overview

ONE KEEP customer-merchant communications utilize a **hybrid REST + Server-Sent Events (SSE)** architecture:
- **Outbound Operations (Write)**: Standard REST API calls over HTTP with client idempotency UUIDs.
- **Inbound Stream (Read / Push)**: Persistent Server-Sent Events (SSE) connections over HTTP (`text/event-stream`) backed by a distributed Redis Pub/Sub multi-instance event bus.
- **Offline / Degraded Fallback**: Cursor-based HTTP polling (`lastMessageAt` / `messageId`) when SSE connectivity is unavailable or prohibited by proxy environments.

```
+-------------+      POST /messages (idempotency key)      +-------------------+
|             | -----------------------------------------> |                   |
|   Client    | <----------------------------------------- |  ONE KEEP Backend |
| (Web / App) |        201 Created (persisted message)     |  Modular Monolith |
|             |                                            +-------------------+
|             |      GET /conversations/:id/stream (SSE)              |
|             | <=========================================     Redis Pub/Sub
+-------------+      Real-time event push: "message.created"          |
                                                           +-------------------+
                                                           |   Redis Cluster   |
                                                           +-------------------+
```

---

## 2. Real-Time Transport Endpoints

### 2.1 Conversation Real-Time Stream
- **Endpoint**: `GET /api/v1/messaging/conversations/:id/stream`
- **Authentication**: Required (`Bearer <JWT>` or session cookie).
- **Rate Limit**: Standard connection rate limit (`generalRateLimiter`, 100 req/min).
- **Scope**: Streams real-time message events (`message.created`, `message.read`, `participant.joined`) for the specified conversation.

#### Handshake Headers
```http
GET /api/v1/messaging/conversations/3fa85f64-5717-4562-b3fc-2c963f66afa6/stream HTTP/1.1
Host: api.onekeep.com
Authorization: Bearer <TOKEN>
Accept: text/event-stream
Cache-Control: no-cache
```

#### Response Stream
```http
HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache, no-transform
Connection: keep-alive
X-Accel-Buffering: no

: connected (clientId: 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d)

id: 1730694000000
event: subscription.ack
data: {"status":"SUBSCRIBED","channel":"conversation:3fa85f64-5717-4562-b3fc-2c963f66afa6","timestamp":"2026-11-04T05:00:00.000Z"}

: ping

id: 550e8400-e29b-41d4-a716-446655440000
event: message.created
data: {"id":"550e8400-e29b-41d4-a716-446655440000","conversationId":"3fa85f64-5717-4562-b3fc-2c963f66afa6","senderUserId":"usr-customer-1","senderType":"CUSTOMER","messageText":"Is this item in stock at the Downtown branch?","createdAt":"2026-11-04T05:00:15.000Z"}
```

---

### 2.2 User-Level Event Stream
- **Endpoint**: `GET /api/v1/messaging/stream`
- **Authentication**: Required.
- **Scope**: Streams user-level inbox events, unread badge counters, and incoming conversation alerts across all authorized conversations.

---

## 3. Protocol Rules & Lifecycle Management

### 3.1 Connection Keep-Alive (Heartbeat)
The ONE KEEP backend emits an empty comment ping (`: ping\n\n`) every **20 seconds**.
- Client libraries MUST treat this ping as a keep-alive signal.
- If a client receives no byte traffic (events or pings) for **45 seconds**, it MUST consider the connection stalled, terminate the connection, and initiate reconnection.

### 3.2 Reconnection & Cursor Recovery
When disconnected due to network switches, device sleep, or server restarts:
1. Client waits with **exponential backoff with jitter**:
   $$\text{delay} = \min(1000 \times 2^{\text{retryCount}} + \text{rand}(0, 500), 30000) \text{ ms}$$
2. Client sends the `Last-Event-ID` header containing the ID of the last processed event:
   ```http
   GET /api/v1/messaging/conversations/:id/stream HTTP/1.1
   Last-Event-ID: 550e8400-e29b-41d4-a716-446655440000
   ```
3. **Server-Side Durable Event Replay**:
   - The backend checks PostgreSQL `conversation_messages` for the provided anchor ID (`Last-Event-ID`).
   - If the anchor is valid, the server automatically replays all missed messages in strict chronological order with their unique `id` and `event: message.created`.
   - **Replay Threshold Limit**: Replay is bounded to **100 messages** (50 for user notifications) to prevent memory exhaustion and buffer bloat.
4. **Resync Required Signal (`stream.resync_required`)**:
   - If the cursor is invalid, pruned, or older than available records (`CURSOR_EXPIRED_OR_UNKNOWN`), or if missed messages exceed 100 (`REPLAY_LIMIT_EXCEEDED`), the server emits:
   ```http
   id: 1730694005000
   event: stream.resync_required
   data: {"reason":"CURSOR_EXPIRED_OR_UNKNOWN","lastEventId":"...","instruction":"Perform authoritative REST fetch via GET /conversations/:id/messages"}
   ```
   - When the client receives `stream.resync_required`, it MUST perform an authoritative REST query `GET /api/v1/messaging/conversations/:id/messages?cursor=<lastKnownMessageId>` to reconcile state, update its local message cache, and reset its tracking cursor.

### 3.3 Degraded Polling Fallback Strategy
If SSE cannot be established (e.g. strict corporate firewall, legacy client, HTTP/1.0 proxy):
- **Active State (conversation screen open)**: Poll `GET /api/v1/messaging/conversations/:id/messages?cursor=<lastId>` every **3 to 5 seconds**.
- **Background State (inbox / list view)**: Poll `GET /api/v1/messaging/conversations` every **30 seconds**.
- **Idempotent Polling**: Always pass `cursor` query parameter to avoid transferring redundant messages.

---

## 4. Multi-Tenant Branch Scoping Rules

In compliance with WYNKIE Security Invariant 3 and ADR 0028:
1. **Branch Staff Isolation**: Staff assigned to Branch A cannot access conversations, read history, or receive real-time SSE push events for Branch B, even within the same vendor organization.
2. **Vendor Owners**: Vendor owners or staff with `isAllBranches: true` receive events across all branch locations under their tenant.
3. **Filtering Guarantee**: Even if a message event is published cluster-wide via Redis Pub/Sub, the local SSE manager discards delivery to any connected client lacking branch clearance.

---

## 5. Client Implementation Example (TypeScript / JavaScript)

```typescript
class OneKeepMessagingClient {
  private eventSource: EventSource | null = null;
  private conversationId: string;
  private authToken: string;

  constructor(conversationId: string, authToken: string) {
    this.conversationId = conversationId;
    this.authToken = authToken;
  }

  public connect(onMessage: (msg: any) => void, onError: (err: any) => void) {
    const url = `/api/v1/messaging/conversations/${this.conversationId}/stream`;
    
    // Note: If using standard browser EventSource, pass token via secure cookie 
    // or use a polyfill (e.g. fetch-event-source) to attach Bearer Authorization headers.
    this.eventSource = new EventSource(url, { withCredentials: true });

    this.eventSource.addEventListener('message.created', (event) => {
      const message = JSON.parse(event.data);
      onMessage(message);
    });

    this.eventSource.addEventListener('subscription.ack', (event) => {
      console.log('Real-time messaging subscribed:', event.data);
    });

    this.eventSource.onerror = (err) => {
      console.warn('SSE connection interrupted, retrying...', err);
      onError(err);
    };
  }

  public async sendMessage(text: string, clientMessageId: string) {
    const res = await fetch(`/api/v1/messaging/conversations/${this.conversationId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.authToken}`,
      },
      body: JSON.stringify({
        messageText: text,
        clientMessageId, // UUID v4 for deduplication
      }),
    });
    return res.json();
  }

  public disconnect() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
  }
}
```


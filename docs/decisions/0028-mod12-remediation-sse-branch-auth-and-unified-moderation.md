# 0028. MOD-12 Engineering Remediation — Real-Time SSE Transport, Branch Authorization & Unified Moderation

Date: 2026-11-04  
Status: Accepted  
Context: WYNKIE MOD-12 (Social Feed, Reviews & Messaging) Acceptance Audit Remediation

---

## 1. Context & Background

During the final engineering acceptance audit of **MOD-12: Social Feed, Reviews & Messaging**, seven architectural and verification items (MOD12-01 through MOD12-07) and four newly audited findings were identified:
1. **Real-Time Push Transport**: Messaging was previously limited to HTTP cursor polling, causing latency and repeated server load.
2. **Vendor Branch Authorization**: Vendor staff could query conversations across different branches of the same vendor without branch-level scoping.
3. **Distributed Rate Limiting**: Social and media routes relied on process-local memory, allowing rate limit bypasses in multi-instance horizontal scaling.
4. **Moderation Audit Completeness & Immutability**: `moderation_actions` lacked explicit state transition columns (`previous_state`, `new_state`) and tenant context (`vendor_id`, `branch_id`), and was vulnerable to accidental record updates or deletions.
5. **API Contract Reconciliation**: Discrepancies between `/community/feed` and `/community/posts`, review helpful vote endpoints, and REST operation numbering.

---

## 2. Decision Log & Architectural Principles

### Decision 1: Real-Time Server-Sent Events (SSE) Transport with Redis Pub/Sub (DEC-12-R1)
- **Transport Mechanism**: Implemented native HTTP Server-Sent Events (SSE) over persistent connections (`text/event-stream`), avoiding the heavy operational overhead and stateful connection pooling of WebSocket servers.
- **Cluster Synchronization**: Deployed a Redis Pub/Sub event bus on channel `onekeep:realtime:events`. When a message or notification is published on any cluster node, all listening instances deliver the event to their local connected clients.
- **Connection Health & Proxy Traversal**: Configured a 20-second heartbeat ping (`: ping\n\n`) to prevent firewalls, load balancers, and cloud NAT gateways from dropping idle client connections.
- **Branch-Aware Local Filtering**: During event delivery, the SSE manager verifies the client's branch assignment against the event's branch context, preventing real-time cross-branch data leaks.

### Decision 2: Strict Multi-Tenant Branch-Level Conversation Scoping (DEC-12-R2)
- **Scope Isolation**: Staff assigned to Branch A are strictly prohibited from viewing, reading, sending messages in, or subscribing to SSE streams for Branch B conversations, even when both branches belong to the same parent vendor.
- **Hierarchical Access Rules**:
  - `CUSTOMER`: Permitted to access conversations they initiated.
  - `BRANCH_STAFF`: Permitted to access conversations matching `branch_id IN (authorized_branch_ids)`.
  - `VENDOR_OWNER` / `ALL_BRANCHES`: Permitted to access all conversations across all branches for their tenant (`vendor_id`).
  - `CORE_ADMIN`: Permitted global oversight across all platform conversations.
- **Database Optimization**: Added composite index `idx_vc_vendor_branch` on `vendor_conversations(vendor_id, branch_id)`.

### Decision 3: Distributed Redis Sliding-Window Rate Limiting (DEC-12-R3)
- **Per-User Key Isolation**: Transitioned rate limit key generation to `user:${userId}` for authenticated users. This prevents attackers from bypassing rate limits by cycling IP addresses or routing requests through proxy networks.
- **Atomic Sliding Window**: Uses Redis Sorted Sets (`ZREMRANGEBYSCORE`, `ZADD`, `ZCARD`, `PEXPIRE`) executed atomically via Redis transactions.
- **Standard Header Emission**: Responses include standard rate-limiting headers: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `Retry-After` on HTTP 429.
- **Dedicated Route Limiters**: Exported dedicated limits for social post creation (5/min), comments (15/min), reactions (60/min), media uploads (10/min), and customer-vendor messaging (30/min).

### Decision 4: Unified Moderation Schema & Immutable Append-Only Ledger (DEC-12-R4)
- **Forward Migration**: Deployed migration `20261104050000_part12_unified_moderation_and_branch_scoping` to live Supabase PostgreSQL.
- **Audit Columns**: Added `previous_state`, `new_state`, `vendor_id`, and `branch_id` to `moderation_actions` with index `idx_ma_vendor`.
- **Database-Level Immutability**: Created PostgreSQL trigger `trg_prevent_moderation_actions_mutation` attached to `moderation_actions`. Any attempted `UPDATE` or `DELETE` statement raises an immediate exception (`P0001: moderation_actions is an immutable append-only audit ledger`), preventing log tampering even by administrative database users.

### Decision 5: Route Alias Compatibility & Documentation Reconciliation (DEC-12-R5)
- **Feed Path Reconciliation**: Maintained canonical `GET /api/v1/community/posts` while registering `GET /api/v1/community/feed` as a full backward-compatible alias.
- **Review Helpful Vote**: Verified and documented `POST /api/v1/reviews/:id/helpful` (`API-REV-05`) with deduplication against double voting.
- **Real-Time Stream Endpoints**: Added and documented:
  - `GET /api/v1/messaging/conversations/:id/stream` (conversation real-time stream)
  - `GET /api/v1/messaging/stream` (user notification/unread stream)

---

## 3. Implementation Verification & Test Evidence

All remediations have been verified by dedicated test suites:
- `tests/part12-branch-conversation-auth.test.js`: 15/15 tests passing.
- `tests/part12-redis-rate-limiter.test.js`: 9/9 tests passing.
- `tests/part12-sse-realtime.test.js`: 6/6 tests passing.
- `tests/part12-unified-moderation.test.js`: 5/5 tests passing (including live database trigger verification).
- `tests/part12-social-feed-reviews-messaging.test.js`: 30/30 tests passing.
- `tests/part12-security-rls.test.js`: 15/15 tests passing on live Supabase PostgreSQL.
- Legacy regression suite: zero regressions, zero skipped tests.


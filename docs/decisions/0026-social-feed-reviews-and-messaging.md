# 0026. Social Feed, Reviews & Messaging (Part 12 / MOD-12)

Date: 2026-11-04  
Status: Accepted  
Context: WYNKIE Part 12 Social Feed, Reviews & Messaging (MOD-12)

---

## 1. Context & Business Need

Following Part 11 (Subscriptions, Leads & Advertising Monetization), WYNKIE implements Part 12 of the 13-part backend roadmap: **MOD-12 — Social Feed, Reviews & Messaging**.

MOD-12 delivers the community engagement, organic social discovery, verified reputation, direct customer-merchant communications, and trust & safety layer for the WYNKIE platform across four specialized subdomains:
1. **Community & Social Feed**: User and vendor short-form posts, product showcases, reel videos, announcements, media attachments, listing tags, follows, reactions, and nested discussions.
2. **Verified Customer Reviews**: Authentic reviews strictly linked to verified, completed transactions across orders, service bookings, and equipment rentals, with official vendor responses and real-time rating aggregations.
3. **Customer-Vendor Messaging**: High-performance, transaction-anchored messaging channels between buyers and sellers with client message idempotency, read receipts, and participant authorization.
4. **Content Moderation & Trust**: User reporting workflows, admin review queues, content removal/tombstoning, and immutable audit logging.

---

## 2. Decision Log & Architectural Invariants

### Decision 1: Reusable PostgreSQL Schema & RLS Architecture (DEC-12-01)
- **Zero Schema Bloat**: Reuses the 15 physical tables deployed in migration `20261028160000_part4_community_social_reviews_messaging_ai`. No new tables or migrations were introduced.
- **Row-Level Security (RLS)**: Enforced via PostgreSQL policies across all 15 tables for the `onekeep_app` operational user, ensuring multi-tenant isolation, participant privacy, and role-based administrative visibility.

### Decision 2: Algorithmic Feed Ranking & Cache Strategy (DEC-12-02)
- **Supported Feed Modes**:
  - `TRENDING`: Discovery feed ranked by engagement score with logarithmic recency decay:
    $$\text{Score} = \frac{\text{reactions\_count} \times 1 + \text{comments\_count} \times 3 + \text{shares\_count} \times 5}{(\text{age\_in\_hours} + 2)^{1.5}}$$
  - `FOLLOWING`: Chronological feed strictly composed of posts created by followed users or vendors.
  - `AUTHOR`: Chronological feed filtered by a specific author user or vendor.
  - `HASHTAG`: Search-oriented feed filtered by specific community hashtags.
- **Cache Strategy**: Feed query results are cached in Redis with a 5-minute TTL. Posts, reactions, and comments invalidate feed caches via pattern deletion (`feed:*`). In accordance with architectural invariants, transactional messaging and review transactions bypass Redis cache and query PostgreSQL directly.

### Decision 3: Transaction-Linked Verified Reviews & Rating Aggregation Invariants (DEC-12-03)
- **Verified Purchase Enforcement**: Reviews can only be submitted for completed transactions:
  - Physical orders: order item must be in `DELIVERED` status.
  - Service bookings: booking must be `CONFIRMED` or `COMPLETED`.
  - Rental bookings: rental must be active, confirmed, or completed (not cancelled).
- **1-to-1 Single-Review Invariant**: Enforced structurally at the database level by partial unique indexes:
  - `uq_vr_order_item_reviewer` on `(order_item_id, reviewer_user_id)`
  - `uq_vr_service_booking_reviewer` on `(service_booking_id, reviewer_user_id)`
  - `uq_vr_rental_booking_reviewer` on `(rental_booking_id, reviewer_user_id)`
- **Rating Bounds**: Numeric ratings are strictly bounded between 1 and 5 inclusive (`chk_vr_rating_range`), with precision `Decimal(3, 2)` for aggregate ratings.
- **Official Vendor Response Threads**: Exactly one official response per verified review is permitted from the vendor or authorized branch staff (`chk_rr_unique_review`), with vendor verification badges (`is_official_vendor_response = true`).

### Decision 4: Customer-Vendor Messaging Channels & Idempotent Delivery (DEC-12-04)
- **Transaction Anchoring**: Conversations can link to orders (`ORDER`), service bookings (`SERVICE`), or rental bookings (`RENTAL`), enabling fast context retrieval for customer support.
- **Strict Participant Authorization**: Non-admin users can only view conversations, read messages, and post messages in channels where their `user_id` is an active participant (`conversation_participants`).
- **Client Message Idempotency**: Messages support client-generated UUID idempotency keys. Database unique index `uq_cm_conv_client_msg` on `(conversation_id, client_message_id)` guarantees that retries or network replays do not duplicate messages in the chat stream.
- **Unread Counter Synchronization**: When a participant reads a conversation, their `last_read_at` timestamp is updated, resetting unread counts dynamically.

### Decision 5: Content Moderation & Abuse Reporting Infrastructure (DEC-12-05)
- **Polymorphic Reporting**: Users can report social posts, comments, reviews, messages, or user/vendor profiles across standardized categories (`SPAM`, `HARASSMENT`, `HATE_SPEECH`, `FRAUD`, `INAPPROPRIATE_CONTENT`, `COUNTERFEIT`, `OTHER`).
- **Administrative Discovery Queue**: In addition to write actions, `GET /api/v1/moderation/reports` provides administrators (`ADMIN`, `SUPER_ADMIN`, `CORE_ADMIN`, `DISTRICT_ADMIN`) with a filterable queue of pending reports.
- **Actionable Remedies & Tombstoning**: Admin moderation actions (`CONTENT_REMOVED`, `CONTENT_HIDDEN`, `WARNING_ISSUED`, `DISMISSED`) update content visibility flags or tombstone content while preserving immutable audit logs in `moderation_actions`.

### Decision 6: Security, Multi-Tenancy & Integrity Constraints (DEC-12-06)
- **Self-Follow Prohibition**: Users are strictly barred from following themselves, enforced by PostgreSQL check constraint `chk_uf_no_self_follow` (`follower_user_id != following_user_id`).
- **Vendor-Scoped Content**: Posts published on behalf of a vendor require the acting user to hold an active staff or manager membership with that specific `vendor_id`.
- **Media Deduplication**: Attachments are referenced by Cloudinary URLs and storage keys, ensuring no unreferenced or orphan binary assets are stored directly in PostgreSQL.

---

## 3. Physical Database Tables Reused & Managed

| Table Name | Domain | Primary Key | Key Constraints & Indexes |
|---|---|---|---|
| `social_posts` | Feed & Posts | `id` (UUIDv7) | `chk_sp_type`, `idx_sp_author_created`, `idx_sp_vendor_created` |
| `social_post_media` | Media Attachments | `id` (UUIDv7) | `fk_spm_post`, `idx_spm_post_order` |
| `social_post_listing_tags`| Product Tags | `id` (UUIDv7) | `uq_splt_post_listing`, `fk_splt_post`, `fk_splt_listing` |
| `user_follows` | Social Graph | `id` (UUIDv7) | `uq_uf_user_following`, `uq_uf_vendor_following`, `chk_uf_no_self_follow` |
| `post_reactions` | Reactions | `id` (UUIDv7) | `uq_pr_post_user_reaction`, `chk_pr_reaction_type` |
| `post_comments` | Nested Comments | `id` (UUIDv7) | `fk_pc_parent_comment`, `idx_pc_post_created` |
| `verified_reviews` | Verified Reviews| `id` (UUIDv7) | `uq_vr_order_item_reviewer`, `uq_vr_service_booking_reviewer`, `uq_vr_rental_booking_reviewer`, `chk_vr_rating_range` |
| `review_media` | Review Photos | `id` (UUIDv7) | `fk_rm_review`, `idx_rm_review_order` |
| `review_helpful_votes` | Helpful Votes | `id` (UUIDv7) | `uq_rhv_review_user` |
| `review_responses` | Vendor Responses| `id` (UUIDv7) | `uq_rr_review_id`, `fk_rr_review` |
| `conversations` | Chat Channels | `id` (UUIDv7) | `idx_conv_type_context`, `idx_conv_updated` |
| `conversation_participants`| Chat Members | `id` (UUIDv7) | `uq_cp_conv_user`, `idx_cp_user_last_read` |
| `conversation_messages` | Chat Messages | `id` (UUIDv7) | `uq_cm_conv_client_msg`, `idx_cm_conv_created` |
| `content_reports` | Abuse Reports | `id` (UUIDv7) | `idx_cr_status_created`, `idx_cr_target` |
| `moderation_actions` | Admin Audit Log | `id` (UUIDv7) | `fk_ma_report`, `idx_ma_target`, `idx_ma_moderator` |

---

## 4. API Allocation (16 Endpoints + Discovery Queue)

### Social Feed & Community
- `POST /api/v1/community/posts` (`API-SOC-01`): Create post with optional media & listing tags.
- `GET /api/v1/community/posts` (`API-SOC-02`): Discover feed (trending, following, author, hashtag).
- `GET /api/v1/community/posts/:id` (`API-SOC-03`): Retrieve post details and interaction counters.
- `POST /api/v1/community/posts/:id/reactions` (`API-SOC-04`): Add/remove reaction (LIKE, LOVE, HELPFUL).
- `POST /api/v1/community/posts/:id/comments` (`API-SOC-05`): Add comment or nested reply.
- `POST /api/v1/community/follows/:entityId` (`API-SOC-06`): Follow/unfollow user or vendor.

### Verified Reviews & Ratings
- `POST /api/v1/reviews` (`API-REV-01`): Submit verified customer review with proof of completed transaction.
- `GET /api/v1/reviews` (`API-REV-02`): List reviews for a vendor or listing with rating aggregates.
- `GET /api/v1/reviews/:id` (`API-REV-03`): Retrieve review details, photos, and vendor response.
- `POST /api/v1/reviews/:id/responses` (`API-REV-04`): Vendor submits official response to review.

### Customer-Vendor Messaging
- `POST /api/v1/messaging/conversations` (`API-MSG-01`): Initiate transaction-linked conversation.
- `GET /api/v1/messaging/conversations` (`API-MSG-02`): List active conversations with unread counts.
- `GET /api/v1/messaging/conversations/:id/messages` (`API-MSG-03`): Retrieve message history with cursor pagination.
- `POST /api/v1/messaging/conversations/:id/messages` (`API-MSG-04`): Send message with idempotency key.

### Content Moderation & Safety
- `POST /api/v1/moderation/reports` (`API-MOD-01`): Submit report for inappropriate content.
- `POST /api/v1/moderation/actions` (`API-MOD-02`): Admin takes moderation action (remove, hide, warn, dismiss).
- `GET /api/v1/moderation/reports` (Discovery Queue): Admin retrieves pending moderation reports.


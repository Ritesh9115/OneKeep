# ONE KEEP — Part 4 Detailed Data Dictionary: Community, Social, Reviews, Messaging, Outbox, Trending & AI

This document provides the complete, column-by-column data dictionary for all 23 implemented Part 4 tables in the ONE KEEP database.

---

# Domain 22: Community & Social

### 1. `social_posts`
User and vendor social feed posts, short video reels, announcements, and showcases.
- **Physical Table**: `social_posts` | **Prisma Model**: `SocialPost`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Unique post UUID |
| `author_user_id` | `authorUserId` | `UUID` | No | None | FK -> `users(id)` ON DELETE CASCADE | Index `(author_user_id, created_at DESC)` | Authorship | Canonical user author |
| `author_vendor_id` | `authorVendorId` | `UUID` | Yes | None | FK -> `vendors(id)` ON DELETE SET NULL | Index `(author_vendor_id, created_at DESC)` | Brand Identity | Vendor page if posted as vendor brand |
| `post_type` | `postType` | `VARCHAR(20)` | No | `'STANDARD'` | CHECK `IN ('STANDARD', 'REEL_VIDEO', 'ANNOUNCEMENT', 'PRODUCT_SHOWCASE')` | None | Classification | Content format type |
| `caption` | `caption` | `TEXT` | Yes | None | None | None | User Content | Text body and hashtags |
| `visibility` | `visibility` | `VARCHAR(20)` | No | `'PUBLIC'` | CHECK `IN ('PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED', 'ARCHIVED')` | Index `(visibility, created_at DESC)` | Privacy | Post audience scope |
| `moderation_status` | `moderationStatus` | `VARCHAR(20)` | No | `'APPROVED'` | CHECK `IN ('PENDING_REVIEW', 'APPROVED', 'FLAGGED', 'REMOVED')` | Index `(moderation_status, created_at DESC)` | Trust & Safety | Content moderation state |
| `is_pinned` | `isPinned` | `BOOLEAN` | No | `false` | None | None | Profile Display | Pinned to top of author profile |
| `like_count` | `likeCount` | `INTEGER` | No | `0` | None | None | Engagement | Aggregated reaction count |
| `comment_count` | `commentCount` | `INTEGER` | No | `0` | None | None | Engagement | Aggregated comment count |
| `share_count` | `shareCount` | `INTEGER` | No | `0` | None | None | Engagement | Aggregated external share count |
| `archived_at` | `archivedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | Index `(author_user_id, archived_at, deleted_at)` | Lifecycle | Owner archive timestamp (`NULL` = unarchived) |
| `previous_visibility` | `previousVisibility` | `VARCHAR(20)` | Yes | None | CHECK `IN ('PUBLIC', 'FOLLOWERS_ONLY', 'RESTRICTED')` | None | Lifecycle | Pre-archive visibility saved for restore |
| `deleted_at` | `deletedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Tombstone | Soft deletion / moderation timestamp |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | Feed retrieval index | Immutable | Post creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Last update timestamp |

---

### 2. `post_media`
Media items attached to social feed posts in strict display order.
- **Physical Table**: `post_media` | **Prisma Model**: `PostMedia`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Unique attachment UUID |
| `post_id` | `postId` | `UUID` | No | None | FK -> `social_posts(id)` ON DELETE CASCADE | Unique `(post_id, media_asset_id)` | Parent Post | Associated social post |
| `media_asset_id` | `mediaAssetId` | `UUID` | No | None | FK -> `media_assets(id)` ON DELETE RESTRICT | None | Media Reference | Core deduplicated media asset |
| `display_order` | `displayOrder` | `INTEGER` | No | `0` | None | Index `(post_id, display_order)` | Carousel Order | Slide/display order |
| `aspect_ratio` | `aspectRatio` | `VARCHAR(20)` | Yes | None | None | None | Layout | Aspect ratio (e.g. '1:1', '9:16') |
| `media_metadata` | `mediaMetadata` | `JSONB` | Yes | None | None | None | Metadata | Video duration, focal point |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |

---

### 3. `post_listing_tags`
Product listing tags embedded within social media posts, linking social discovery directly to catalog checkout.
- **Physical Table**: `post_listing_tags` | **Prisma Model**: `PostListingTag`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK b-tree index | Internal ID | Tag UUID |
| `post_id` | `postId` | `UUID` | No | None | FK -> `social_posts(id)` ON DELETE CASCADE | Unique `(post_id, listing_id)` | Parent Post | Tagged social post |
| `listing_id` | `listingId` | `UUID` | No | None | FK -> `vendor_listings(id)` ON DELETE CASCADE | Index `(listing_id)` | Commerce Link | Tagged vendor product offer |
| `x_coordinate` | `xCoordinate` | `DECIMAL(5, 2)` | Yes | None | None | None | UI Positioning | Horizontal pin percentage (0.00-100.00) |
| `y_coordinate` | `yCoordinate` | `DECIMAL(5, 2)` | Yes | None | None | None | UI Positioning | Vertical pin percentage (0.00-100.00) |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Tag creation timestamp |

---

### 4. `user_follows`
Follow relationships for users and vendor business pages, with self-follow checks.
- **Physical Table**: `user_follows` | **Prisma Model**: `UserFollow`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Follow relationship UUID |
| `follower_user_id` | `followerUserId` | `UUID` | No | None | FK -> `users(id)` ON DELETE CASCADE | Index `(follower_user_id)` | Actor | Following user |
| `following_user_id` | `followingUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE CASCADE | Partial unique `(follower_user_id, following_user_id)` | Target User | Target user followed |
| `following_vendor_id` | `followingVendorId` | `UUID` | Yes | None | FK -> `vendors(id)` ON DELETE CASCADE | Partial unique `(follower_user_id, following_vendor_id)` | Target Vendor | Target vendor page followed |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Follow timestamp |

---

### 5. `post_reactions`
User post likes and reactions with duplicate prevention.
- **Physical Table**: `post_reactions` | **Prisma Model**: `PostReaction`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Reaction UUID |
| `post_id` | `postId` | `UUID` | No | None | FK -> `social_posts(id)` ON DELETE CASCADE | Unique `(post_id, user_id, reaction_type)` | Target Post | Liked post |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE CASCADE | Index `(post_id, reaction_type)` | Actor | Reacting user |
| `reaction_type` | `reactionType` | `VARCHAR(20)` | No | `'LIKE'` | None | None | Type | Reaction type ('LIKE', 'LOVE', etc.) |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Reaction timestamp |

---

### 6. `post_comments`
Nested comments and replies on social posts with moderation state and tombstones.
- **Physical Table**: `post_comments` | **Prisma Model**: `PostComment`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Comment UUID |
| `post_id` | `postId` | `UUID` | No | None | FK -> `social_posts(id)` ON DELETE CASCADE | Index `(post_id, parent_comment_id, created_at)` | Target Post | Parent social post |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE CASCADE | Index `(user_id)` | Author | Commenting user |
| `parent_comment_id`| `parentCommentId` | `UUID` | Yes | None | FK -> `post_comments(id)` ON DELETE CASCADE | Threading | Parent comment UUID if reply |
| `comment_text` | `commentText` | `TEXT` | No | None | None | None | User Content | Text content of comment |
| `is_pinned` | `isPinned` | `BOOLEAN` | No | `false` | None | Index `(post_id, is_pinned)` | Presentation | Author pinned comment flag |
| `like_count` | `likeCount` | `INTEGER` | No | `0` | None | None | Engagement | Cached comment like counter |
| `moderation_status`| `moderationStatus` | `VARCHAR(20)` | No | `'APPROVED'` | None | None | Trust & Safety | Moderation state |
| `deleted_at` | `deletedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Tombstone | Soft deletion timestamp |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Comment timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Edit timestamp |

---

### 7. `hashtags` & 8. `post_hashtags`
Hashtags and many-to-many post associations.
- **Physical Tables**: `hashtags`, `post_hashtags`

---

### 9. `content_reports` & 10. `moderation_actions`
Trust and safety reporting and administrative action log.
- **Physical Tables**: `content_reports`, `moderation_actions`

---

# Domain 23: Verified Reviews & Ratings

### 11. `verified_reviews`
Customer ratings and reviews strictly linked to verified completed transactions.
- **Physical Table**: `verified_reviews` | **Prisma Model**: `VerifiedReview`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Review UUID |
| `reviewer_user_id` | `reviewerUserId` | `UUID` | No | None | FK -> `users(id)` ON DELETE RESTRICT | Index `(reviewer_user_id)` | Customer | Review author |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index `(vendor_id, status)` | Target Vendor | Reviewed merchant |
| `vendor_listing_id`| `vendorListingId`| `UUID` | Yes | None | FK -> `vendor_listings(id)` ON DELETE SET NULL | Index `(vendor_listing_id, status)` | Catalog Link | Reviewed product listing |
| `order_item_id` | `orderItemId` | `UUID` | Yes | None | FK -> `order_items(id)` ON DELETE RESTRICT | Partial unique index | Verification | Order item verified purchase |
| `service_booking_id`|`serviceBookingId`|`UUID` | Yes | None | FK -> `service_bookings(id)` ON DELETE RESTRICT | Partial unique index | Verification | Service appointment verified link |
| `rental_booking_id`| `rentalBookingId` | `UUID` | Yes | None | FK -> `rental_bookings(id)` ON DELETE RESTRICT | Partial unique index | Verification | Rental booking verified link |
| `review_type` | `reviewType` | `VARCHAR(20)` | No | `'ORDER_ITEM'` | CHECK constraint | Classification | Review category |
| `rating_value` | `ratingValue` | `SMALLINT` | No | None | CHECK `rating_value >= 1 AND rating_value <= 5` | None | Score | Integer rating 1 to 5 stars |
| `title` | `title` | `VARCHAR(200)` | Yes | None | None | None | User Content | Short review summary |
| `review_text` | `reviewText` | `TEXT` | Yes | None | None | None | User Content | Detailed review body |
| `status` | `status` | `VARCHAR(20)` | No | `'PUBLISHED'` | CHECK constraint | Moderation | Publication status |
| `is_verified_purchase`|`isVerifiedPurchase`|`BOOLEAN`|No| `true` | None | None | Verification | Verified transaction flag |
| `verified_at` | `verifiedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Verification | Verification timestamp |
| `helpful_count` | `helpfulCount` | `INTEGER` | No | `0` | None | None | Social Proof | Helpful votes |
| `deleted_at` | `deletedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Tombstone | Soft deletion timestamp |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Edit timestamp |

---

### 12. `review_responses`
Official public responses from merchant staff to customer reviews.
- **Physical Table**: `review_responses` | **Prisma Model**: `ReviewResponse`

---

# Domain 24: Customer-Vendor Messaging

### 13. `vendor_conversations`
Direct communication channels between customers and merchants.
- **Physical Table**: `vendor_conversations` | **Prisma Model**: `VendorConversation`

### 14. `conversation_messages`
Individual chat messages and attachments with deduplication keys.
- **Physical Table**: `conversation_messages` | **Prisma Model**: `ConversationMessage`

### 15. `conversation_participants`
Participant tracking and unread cursors.
- **Physical Table**: `conversation_participants` | **Prisma Model**: `ConversationParticipant`

---

# Domain 25: Notifications & Transactional Outbox

### 16. `user_notifications`
In-app user notifications for orders, deliveries, and activity.
- **Physical Table**: `user_notifications` | **Prisma Model**: `UserNotification`

### 17. `notification_preferences`
Channel and category opt-in preferences.
- **Physical Table**: `notification_preferences` | **Prisma Model**: `NotificationPreference`

### 18. `transactional_outbox_events`
Guaranteed event queue for asynchronous processing with concurrent worker claiming.
- **Physical Table**: `transactional_outbox_events` | **Prisma Model**: `TransactionalOutboxEvent`

---

# Domain 26: Trending & Discovery Aggregates

### 19. `discovery_trending_snapshots`
Time-windowed popularity snapshots derived from verified transactions.
- **Physical Table**: `discovery_trending_snapshots` | **Prisma Model**: `DiscoveryTrendingSnapshot`

---

# Domain 27: AI Interaction & Search Metadata

### 20. `ai_interaction_sessions`
Conversational assistant shopping sessions.
- **Physical Table**: `ai_interaction_sessions` | **Prisma Model**: `AiInteractionSession`

### 21. `ai_interaction_messages`
Message turns with detected intents and catalog entity references.
- **Physical Table**: `ai_interaction_messages` | **Prisma Model**: `AiInteractionMessage`

### 22. `ai_tool_executions`
Audit ledger of deterministic tool invocations with idempotency keys.
- **Physical Table**: `ai_tool_executions` | **Prisma Model**: `AiToolExecution`

### 23. `ai_search_query_logs`
Search query logs and user relevance feedback.
- **Physical Table**: `ai_search_query_logs` | **Prisma Model**: `AiSearchQueryLog`

---

# Domain 28: Safety Blocks, Comment Likes & Partner Intake (Phase 6)

### 24. `comment_likes`
Persistent user likes on social post comments with unique `(comment_id, user_id)`.
- **Physical Table**: `comment_likes` | **Prisma Model**: `CommentLike`

### 25. `user_blocks`
User-to-user and user-to-vendor safety blocks with self-block guard (`blocker_user_id <> blocked_user_id`), mutual single-target XOR CHECK (`chk_ub_target`), and partial unique indexes `uq_user_blocks_user_target` / `uq_user_blocks_vendor_target`.
- **Physical Table**: `user_blocks` | **Prisma Model**: `UserBlock`

### 26. `delivery_partner_applications`
Delivery partner onboarding applications from users (`vehicle_type`, `availability_type`, `city`, `status`).
- **Physical Table**: `delivery_partner_applications` | **Prisma Model**: `DeliveryPartnerApplication`

### 27. `advertising_inquiries`
Business advertising and brand campaign intake inquiries (`business_name`, `campaign_goal`, `monthly_budget_inr`, `status`).
- **Physical Table**: `advertising_inquiries` | **Prisma Model**: `AdvertisingInquiry`


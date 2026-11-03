# ADR 0013: Part 4 Community, Verified Reviews, Messaging, Outbox, Trending & AI Architecture

- **Status**: ACCEPTED
- **Date**: 2026-10-28
- **Authors**: Senior Database Architect & Backend Architecture Reviewer
- **Deciders**: ONE KEEP Architectural Review Board
- **Applies to**: Part 4 Database Schema, Migrations, Repositories, Community, Reviews, Messaging, Outbox, and AI Metadata

---

## 1. Context & Business Drivers

ONE KEEP requires social discovery, verified customer reviews, merchant communication, reliable background event dispatching, and AI-assisted shopping capabilities:
1. **Community & Social**: User and merchant content feeds, post media, visual product tagging, follows, reactions, nested comments, and moderation queues.
2. **Verified Reviews & Ratings**: Reviews [1-5] strictly tied to completed transactions (orders, service appointments, rentals) with vendor response capabilities.
3. **Customer-Vendor Messaging**: Scoped direct communication channels tied to orders/bookings with participant authorization and unread counters.
4. **Notifications & Transactional Outbox**: In-app notifications and a guaranteed asynchronous outbox queue using PostgreSQL row locking (`FOR UPDATE SKIP LOCKED`).
5. **Trending & Discovery**: Time-windowed popularity aggregates derived from verified sales transactions, excluding cancelled/refunded data.
6. **AI Interaction Metadata**: Provider-neutral conversational history, tool execution ledgers, and semantic search query logs.

---

## 2. Architectural Decisions

### 2.1 Verified Purchase Reviews via Explicit Foreign Keys
- **Decision**: Avoid ambiguous polymorphic IDs without referential integrity. In `verified_reviews`, define explicit foreign keys to `order_items(id)`, `service_bookings(id)`, and `rental_bookings(id)` with `ON DELETE RESTRICT`.
- **Integrity**: Enforce partial unique indexes on `(order_item_id, reviewer_user_id)`, `(service_booking_id, reviewer_user_id)`, and `(rental_booking_id, reviewer_user_id)`.
- **Benefit**: Guarantees exactly one review per purchased item or booking, preserves review history if an order changes state, and enforces physical database referential integrity.

### 2.2 Transactional Outbox Pattern with `FOR UPDATE SKIP LOCKED`
- **Decision**: Persist domain events in `transactional_outbox_events` within the exact same database transaction as the business operation (e.g. order placement or payment capture).
- **Concurrency**: Background workers claim batches via `SELECT ... FOR UPDATE SKIP LOCKED` where `status = 'PENDING' AND next_retry_at <= now()`.
- **Benefit**: Completely eliminates two-phase commit risks, prevents external message loss during process crashes, and serializes worker queues without contention or deadlocks.

### 2.3 Strict Self-Follow & Duplicate Follow Prevention
- **Decision**: Enforce `chk_uf_no_self_follow` (`follower_user_id != following_user_id`) and partial unique indexes `uq_uf_follower_user` and `uq_uf_follower_vendor`.
- **Benefit**: Prevents artificial engagement inflation and guarantees database-level uniqueness.

### 2.4 Verified Sales Trending Exclusions
- **Decision**: Derive trending snapshots directly from authoritative `vendor_orders` and `customer_orders`, strictly filtering out `CANCELLED` and `REJECTED` orders.
- **Benefit**: Ensures trending rankings reflect genuine consumer demand rather than fabricated or abandoned shopping sessions.

### 2.5 Provider-Neutral AI Metadata Architecture
- **Decision**: Store structured conversation sessions, message turns, tool execution audits, and query logs without storing provider API keys, tokens, or raw embeddings.
- **Benefit**: Decouples the database foundation from specific LLM providers (e.g. OpenAI, Anthropic, Gemini) and supports auditable tool tracking.

---

## 3. Migration & Security Status

- 23 new tables created under migration `20261028160000_part4_community_social_reviews_messaging_ai`.
- Row-Level Security enabled on all 23 tables (`rowsecurity = true`).
- Cross-tenant triggers added: `trg_check_verified_review_vendor_match` and `trg_check_conversation_branch_tenant`.
- Verified against live Supabase PostgreSQL development database (`onekeep-dev`).


# ADR 0006: Inventory Reservations, Concurrency, and Audit Movement Ledger

## Status
Accepted

## Context
Concurrent checkouts for high-demand items (flash sales, limited grocery inventory) can lead to overselling if balance checks rely on naive "read-then-write" application logic. Furthermore, offline POS cash registers and online eCommerce shoppers compete for the exact same physical stock at each branch. All inventory adjustments must be strictly auditable and mathematically consistent.

## Decision
1. **Atomic Concurrency-Safe Reservations**:
   - Stock reservations (`stock_reservations`) must be acquired using atomic single-statement SQL updates or row-level pessimistic locking (`SELECT ... FOR UPDATE`):
     ```sql
     UPDATE inventory_balances
     SET reserved_qty = reserved_qty + :requested_qty,
         updated_at = now()
     WHERE branch_id = :branch_id 
       AND listing_variant_id = :variant_id
       AND (on_hand_qty - reserved_qty) >= :requested_qty;
     ```
   - If the update returns 0 affected rows, the checkout is rejected immediately due to insufficient stock.
2. **5-Minute Reservation TTL & State Transitions**:
   - Every reservation is stamped with `expires_at = now() + interval '5 minutes'`.
   - Reservations follow a strict state machine: `PENDING` -> `CONSUMED` (on order payment) or `RELEASED_EXPIRED` / `RELEASED_CANCELLED`.
   - A scheduled reaper executes every 60 seconds to release expired pending reservations back into available inventory.
3. **Database Constraints**:
   - `inventory_balances` enforces:
     - `CHECK (on_hand_qty >= 0)`
     - `CHECK (reserved_qty >= 0)`
     - `CHECK (on_hand_qty >= reserved_qty)`
4. **Immutable Movement Ledger**:
   - Every change to physical inventory (`on_hand_qty`) or reservations must write an immutable record into `inventory_movements`.
   - The ledger records signed `quantity_delta`, `balance_after_on_hand`, `balance_after_reserved`, `reference_document_type`, and `performed_by_user_id`.

## Alternatives Considered
- *Optimistic Locking with Version Number*: Fails under high contention, causing cascading rollback retries for checkout customers.
- *Redis-based Stock Locks*: Introduces a distributed system failure point where Redis and PostgreSQL state can drift out of sync.

## Consequences
- **Positive**: Absolute mathematical guarantee against overselling, audit compliance for inventory shrinkage and returns, rock-solid consistency between POS and online channels.
- **Negative**: Row-level locking on `inventory_balances` serializes rapid updates to the same SKU at a single branch; acceptable for local branch inventory throughput.

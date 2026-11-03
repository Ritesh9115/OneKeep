# 0024. Service Appointments & Concurrency-Safe Rentals (Part 10 / MOD-10)

Date: 2026-11-04  
Status: Accepted  
Context: WYNKIE Part 10 Service Appointments, Weekly Availability Slots, Quotations, and Concurrency-Safe Equipment/Vehicle Rentals (MOD-10)  

---

## 1. Context & Business Need

Following Part 9 (Restaurant Menus & Kitchen Order Tickets), WYNKIE expands its modular local commerce architecture to support two service and asset-oriented verticals:

1. **Service Appointments Vertical**: Salons, wellness, cleaning, repairs, tuition, and healthcare services that operate on scheduled time slots, staff availability, branch operational hours, home-visit addresses, and custom itemized quotations.
2. **Equipment & Vehicle Rentals Vertical**: Scooters, bikes, cameras, construction equipment, event gear, and party supplies that operate on serialized physical units, daily/weekly/monthly billing cycles, half-open interval reservations, pre/post condition inspections, and security deposit escrow settlements.

These verticals present distinct concurrency and financial invariants that differ from retail e-commerce and food ordering:
- **Service Capacity Overselling**: Multiple customers attempting to book the same service slot simultaneously must never exceed defined slot capacity.
- **Rental Asset Double-Booking**: Exclusive serialized assets (e.g. specific vehicles with registration numbers) must never be booked for overlapping time windows.
- **Address Ownership Guard**: For in-home services (`locationType = 'AT_CUSTOMER_HOME'`), customers must never provide or access addresses belonging to another user.
- **Quotation Expiration**: Customized quotations with negotiated rates must expire safely and prevent stale conversions.
- **Deposit Escrow Safety**: Rental security deposits must be held in escrow, inspected on return, and settled such that deductions plus refunds never exceed the held amount.

---

## 2. Decision Log & Architectural Invariants

### Decision 1: Service Offerings Extension & Pricing Models (DEC-10-01)
- Service offerings extend canonical catalog listings (`service_offerings.listing_id`).
- Supported pricing models: `['FIXED', 'STARTING_AT', 'HOURLY', 'QUOTE_REQUIRED']`.
- Supported location types: `['AT_BRANCH', 'AT_CUSTOMER_HOME', 'ONLINE', 'HYBRID']`.
- Standard duration and buffer minutes are enforced to schedule turn-around times between consecutive appointments.
- Pricing amounts use `Decimal(12, 2)` server-side precision.

### Decision 2: Weekly Availability Slots & Branch Timezone Resolution (DEC-10-02)
- Recurring availability slots are defined per branch and per day of the week (`dayOfWeek`: 1 = Monday to 7 = Sunday).
- Branch operational hours and calendar dates are evaluated against the branch's canonical IANA timezone (`vendor_branches.timezone`, e.g. `Asia/Kolkata`).
- Cross-tenant validation prevents assigning slots for a vendor offering to a branch belonging to another vendor.

### Decision 3: Pessimistic Row Locking (`SELECT ... FOR UPDATE`) & Zero-Overbooking Invariant (DEC-10-03)
- Under high concurrency, simple "read-then-write" slot balance checks cause race conditions where parallel transactions overbook a slot.
- During `requestServiceBooking`, an exclusive row-level lock is acquired on the slot row:
  ```sql
  SELECT id, is_active, slot_capacity, service_offering_id, branch_id
  FROM service_availability_slots
  WHERE id = $1::uuid
  FOR UPDATE;
  ```
- The active booking count (`REQUESTED`, `CONFIRMED`, `IN_PROGRESS`) is counted within the transaction boundary.
- If `activeBookingsCount >= slot.slotCapacity`, the transaction immediately rolls back and throws `409 Slot capacity exceeded`.
- Verified under 100-request parallel concurrency stress testing: exactly capacity $N$ bookings succeed, and $100 - N$ bookings are safely rejected.

### Decision 4: Customer Address Ownership Guard for In-Home Services (DEC-10-04)
- For `AT_CUSTOMER_HOME` appointments, `customerAddressId` is mandatory.
- The repository checks `user_addresses.user_id === customerId`.
- Any attempt to reference another customer's saved address fails with `403 Ownership violation`.

### Decision 5: Custom Quotations, Expiration Windows & Atomic Booking Confirmation (DEC-10-05)
- For complex services requiring bespoke estimates (`isQuoteRequired = true`), vendors issue itemized quotations (`service_quotations`) with line items (`quotation_line_items`).
- Line item amounts ($\text{quantity} \times \text{unitPrice}$) and total estimated amounts are calculated authoritatively on the backend using `Decimal(12, 2)`.
- Quotations carry an immutable `validUntil` timestamp. Acceptance attempts after `validUntil < now()` fail with `400 Quotation has expired`.
- On customer acceptance (`POST /services/quotations/:id/accept`), the quotation status transitions to `ACCEPTED`, and any linked appointment booking is atomically transitioned to `CONFIRMED` with `agreedPrice` locked to the quotation total.

### Decision 6: Rental Offerings & Billing Cycle Precision (DEC-10-06)
- Rental offerings extend catalog listings with billing cycle definitions: `['HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY']`.
- Minimum and maximum rental cycle constraints (`minRentalCycles`, `maxRentalCycles`) and cancellation windows (`cancellationWindowHours`) are validated on creation.
- Security deposit amounts and rates per cycle use `Decimal(12, 2)`.

### Decision 7: PostgreSQL `btree_gist` Exclusion Constraint for Rental Overlap Prevention (DEC-10-07)
- Exclusive rental units (`rental_assets.is_exclusive = true`) cannot be reserved for overlapping time intervals.
- The PostgreSQL `btree_gist` extension provides physical database-level exclusion constraint `ex_rental_bookings_no_overlap`:
  ```sql
  ALTER TABLE rental_bookings
  ADD CONSTRAINT ex_rental_bookings_no_overlap
  EXCLUDE USING gist (
    asset_id WITH =,
    tstzrange(rental_start_time, rental_end_time, '[)') WITH &&
  )
  WHERE (booking_status IN ('RESERVED', 'HANDED_OVER'));
  ```
- Half-open intervals $[T_1, T_2)$ and $[T_2, T_3)$ do not intersect: back-to-back rentals on the exact return minute succeed seamlessly.
- Any concurrent transaction attempting to reserve an overlapping interval triggers PostgreSQL error `23P01` (`exclusion_violation`), which the application adapter catches and returns as `409 RENTAL_ASSET_ALREADY_BOOKED`.

### Decision 8: Pre-Handover and Post-Return Condition Inspection State Machine (DEC-10-08)
- Serialized rentals require physical condition tracking across two critical moments:
  1. `PRE_HANDOVER`: Performed before handover, verifying checklist items, odometer/fuel level, and baseline condition. Transitions booking status from `RESERVED` to `HANDED_OVER`.
  2. `POST_RETURN`: Performed on return, recording odometer reading, fuel/battery level, and reported damages (`hasDamageReported: true`, `damageDescription`). Transitions booking status from `HANDED_OVER` to `RETURNED`.
- Only authorized vendor staff or platform admins can record inspections.

### Decision 9: Rental Security Deposit Financial Accounting Invariants (DEC-10-09)
- On booking creation, a security deposit record (`rental_deposits`) is established in status `HELD`. This represents an **internal platform liability/accounting ledger entry**, not third-party legal banking escrow custody (Cashfree Easy Split provides payment split routing, not custodial escrow).
- Deposit settlement enforces strict financial accounting invariants:
  $$\text{deductedAmount} + \text{refundedAmount} \le \text{heldAmount}$$
  $$\text{remainingHeldAmount} = \text{heldAmount} - (\text{deductedAmount} + \text{refundedAmount})$$
- Status transitions strictly adhere to full-accounting reconciliation:
  - If $\text{remainingHeldAmount} > 0$: The deposit remains in `HELD` status so unsettled funds are not lost or orphaned. A zero deduction never implies a full refund.
  - If $\text{remainingHeldAmount} = 0$ (100% accounted for):
    - If $\text{deductedAmount} = \text{heldAmount}$ and $\text{refundedAmount} = 0$: `FORFEITED`
    - If $\text{refundedAmount} = \text{heldAmount}$ and $\text{deductedAmount} = 0$: `FULLY_REFUNDED`
    - If both $\text{deductedAmount} > 0$ and $\text{refundedAmount} > 0$: `PARTIALLY_REFUNDED`
- Damage deductions strictly require a valid `deductionReason` and supporting post-return inspection evidence.
- Duplicate settlement requests with identical parameters return an idempotent replay without duplicating deductions or ledger postings.

### Decision 10: Multi-Tenant Scoping and Row-Level Security (RLS) (DEC-10-10)
- All 10 physical tables have PostgreSQL Row-Level Security enabled (`rowsecurity = true`) on Supabase.
- Active policies on `service_offerings`, `service_availability_slots`, `service_bookings`, `service_quotations`, `quotation_line_items`, `rental_offerings`, `rental_assets`, `rental_bookings`, `rental_inspections`, and `rental_deposits` enforce:
  - Public visibility for active offerings and bookable slots.
  - Customer tenant isolation: customers can only view and cancel their own bookings and quotations.
  - Vendor tenant isolation: vendor staff can only view, manage, and inspect assets/bookings belonging to their explicit `vendor_id`.
  - Platform administrator bypass for support and dispute mediation.

---

## 3. Consequences

### Positive
- Strict prevention of double bookings: slot capacity locking and rental asset `btree_gist` exclusion eliminate overselling.
- Financial accounting safety: all monetary amounts use `Decimal(12, 2)`, preventing floating-point drift.
- Transparent dispute resolution: pre-handover and post-return inspection logs with media and checklists protect both customers and vendors.
- Seamless developer experience: 14 clean REST endpoints with Zod validation, role authorization, and comprehensive test coverage.

### Operational Guardrails
- Availability slot capacity cannot be reduced below the number of currently active confirmed bookings.
- Rental deposit settlements require a return inspection to justify any damage deductions.


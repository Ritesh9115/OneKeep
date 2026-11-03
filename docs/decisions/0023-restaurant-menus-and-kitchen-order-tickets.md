# 0023. Restaurant Menus & Kitchen Order Tickets (Part 9 / MOD-09)

Date: 2026-11-03  
Status: Accepted  
Context: WYNKIE Part 9 Restaurant Digital Menus, Dietary & Allergen Declarations, Modifier Groups, Instant 86ing, and Kitchen Order Tickets (MOD-09)  

---

## 1. Context & Business Need

Following Part 8 (Delivery, Shipments & 3PL Logistics Integration), WYNKIE requires a dedicated food and beverage restaurant subsystem to support restaurant vendors operating across branches.

Restaurant operations differ fundamentally from standard retail e-commerce:
1. **Digital Menus & Timezone-Aware Availability**: Menus operate on meal types (`BREAKFAST`, `LUNCH`, `DINNER`, `BRUNCH`, `SNACKS`, `ALL_DAY`), specific operational hours (`startTime` to `endTime`), and specific days of the week (`daysOfWeek`), evaluated against each branch's local IANA timezone (`Asia/Kolkata`).
2. **Dietary & Allergen Declarations**: Food safety regulations (FSSAI) mandate strict dietary classifications (`VEG`, `NON_VEG`, `VEGAN`, `EGG`) and structured allergen declarations (`MILK`, `PEANUTS`, `TREE_NUTS`, `GLUTEN`, `SOY`, `EGG`, `FISH`, `CRUSTACEANS`, `SESAME`, `UNKNOWN`). Guessing or omitting allergen disclosures is strictly prohibited.
3. **Dynamic Modifier Customization & Selection Bounds**: Menu items support nested customization groups (e.g. crust selection, beverage size, toppings) with server-side selection bounds (`minSelections <= count <= maxSelections`), required flags, and exact server-side Decimal price adjustments.
4. **Instant 86ing (Out-of-Stock Protection)**: Immediate operational out-of-stock toggling for menu items and individual modifier options without modifying catalog listings. 86ing invalidates Redis menu caches immediately and blocks new cart additions and checkout sessions.
5. **Historical Snapshot Immutability**: Selected modifiers and unit prices must be immutably snapshotted into `checkout_items.selected_options` and `order_items.item_options_snapshot` during checkout. Subsequent menu edits or price changes must never retroactively alter historic orders.
6. **Gapless Sequential KOT Numbering**: Kitchen Order Tickets (KOT) must be sequentially and gaplessly numbered per branch per local business date (`KOT-BRANCH-YYYYMMDD-0001`) with zero duplicate or collision risk under high concurrency.
7. **Multi-Station Dispatch & Kitchen Display System (KDS)**: Digital and printable tickets allocated to specific kitchen stations (`MAIN_KITCHEN`, `BAR`, `DESSERT`, `COLD_SECTION`, `PIZZA_OVEN`, `PACKAGING`) with priority ordering (`URGENT`, `VIP`, `STANDARD`) and live FIFO feeds.
8. **Part 8 Delivery Readiness Gate Integration**: Suborders with food items cannot be picked up by delivery riders until preparation is physically completed. When all active station KOTs reach `READY_FOR_HANDOVER`, the parent `VendorOrder` automatically transitions to `READY_FOR_PICKUP`, unlocking rider pickup instructions without bypassing delivery state machines.

---

## 2. Decision Log & Architectural Invariants

### Decision 1: Digital Menus, Branch Isolation & Timezone-Aware Operational Availability (DEC-09-01)
- Digital menus are scoped strictly to specific branches (`restaurant_menus.branch_id`).
- Cross-tenant and cross-branch menu access is prevented.
- Operational availability is evaluated dynamically:
  - Branch active status: `vendor_branches.is_active = true` and `is_temporarily_closed = false`.
  - Day of week check: Formatted in branch local timezone (`Intl.DateTimeFormat` with IANA timezone, e.g. `Asia/Kolkata`), matching `daysOfWeek` array (1 = Monday, 7 = Sunday).
  - Time window check: Local time of day converted to minutes since midnight and compared against menu `startTime` and `endTime`.
- Menus outside their operational window are flagged `isCurrentlyAvailable = false` and cannot be ordered.

### Decision 2: Dietary Classifications & Structured Allergen Safety (DEC-09-02)
- Dietary classifications are strictly enforced to the allowlist: `['VEG', 'NON_VEG', 'VEGAN', 'EGG']`. Guessing or unmapped values throw validation errors.
- Allergen tags are validated against the 10 recognized categories: `['MILK', 'PEANUTS', 'TREE_NUTS', 'GLUTEN', 'SOY', 'EGG', 'FISH', 'CRUSTACEANS', 'SESAME', 'UNKNOWN']`.
- If no allergen information is provided, `['UNKNOWN']` is stored by default to indicate uncertified allergen status.

### Decision 3: Dynamic Modifier Customization, Selection Bounds & Server-Side Decimal Pricing (DEC-09-03)
- Modifiers are grouped under `menu_item_modifiers` with bounds:
  - `minSelections >= 0`
  - `maxSelections >= minSelections`
  - `isRequired` flag (when `minSelections >= 1`)
- Options under `modifier_options` carry Decimal price adjustments (`price_adjustment @db.Decimal(12, 2)`).
- Pricing calculation:
  $$\text{unitPrice} = \text{baseSellingPrice} + \sum \text{modifierDeltas}$$
  $$\text{totalItemPrice} = (\text{unitPrice} \times \text{quantity}) + \text{packagingFee}$$
- Floating-point arithmetic is strictly prohibited; all calculations use `Prisma.Decimal`.

### Decision 4: Instant 86ing (Out-of-Stock Protection) & Redis Cache Invalidation (DEC-09-04)
- Restaurant staff can immediately mark items or individual modifier options as unavailable (`is_available = false`) with an optional `out_of_stock_reason`.
- 86ing an item immediately purges:
  - Branch menus cache: `restaurant:branch:{branchId}:menus:*`
  - Menu detail cache: `restaurant:menu:{menuId}:full`
- Cart additions and checkout sessions for 86ed items or 86ed options are immediately rejected with `400 BAD_REQUEST`.

### Decision 5: Part 6 Checkout Integration & Historical Price/Option Immutability (DEC-09-05)
- During Part 6 checkout creation, restaurant menu items and selected modifiers are validated against live branch menus.
- Selected option IDs, option names, and price deltas are snapshotted into:
  - `checkout_items.selected_options`
  - `order_items.item_options_snapshot`
- The snapshot preserves complete historical context including base price, modifier breakdown, and packaging fee. Subsequent alterations to menu items or modifier pricing do not alter existing orders.

### Decision 6: Gapless Sequential KOT Numbering via In-Process Mutex & Row Locking (DEC-09-06)
- KOT numbers follow the standard format: `KOT-{BRANCH_CODE}-{YYYYMMDD}-{0001}`.
- To prevent sequence collisions and race conditions:
  1. An in-process Promise serialization queue (mutex) serializes concurrent requests for the same `(branchId, businessDate)`.
  2. Inside a PostgreSQL transaction, `kot_sequence_counters` is locked via `SELECT ... FOR UPDATE` (or atomic upsert).
  3. The counter is incremented atomically, producing strictly sequential, gapless numbers.
  4. Tested under 10 concurrent requests with zero duplicate numbers generated.

### Decision 7: Multi-Station KOT Generation & Kitchen Display System (KDS) Feed (DEC-09-07)
- KOTs are generated upon suborder acceptance (`VendorOrder.fulfillmentStatus === 'ACCEPTED'`).
- A vendor suborder may generate tickets for multiple kitchen stations (e.g. `MAIN_KITCHEN` and `BAR`).
- Idempotency is enforced by unique constraint `[vendorOrderId, kitchenStation]`. Repeated generation requests return the existing ticket idempotently.
- KDS feed queries active branch tickets sorted by priority (`URGENT` -> `VIP` -> `STANDARD`) and ascending creation time (FIFO).

### Decision 8: Part 8 Delivery Readiness Gate Integration (DEC-09-08)
- Kitchen Order Tickets follow the state machine:
  $$\text{QUEUED} \longrightarrow \text{IN\_PREPARATION} \longrightarrow \text{READY\_FOR\_HANDOVER}$$
  (with terminal states `CANCELLED`, `REJECTED`, and hold state `ON_HOLD`).
- When a station KOT transitions to `READY_FOR_HANDOVER`:
  1. The repository evaluates whether **ALL** non-cancelled station KOTs for the suborder have reached `READY_FOR_HANDOVER`.
  2. If any station remains in preparation, the suborder remains in its current fulfillment status (`ACCEPTED`), and Part 8 rider pickup remains blocked.
  3. When all station KOTs reach `READY_FOR_HANDOVER`, the `VendorOrder` automatically transitions to `READY_FOR_PICKUP`.
  4. This unblocks Part 8 rider pickup instructions cleanly without violating state machine boundaries.

---

## 3. Schema & Database Models

### New & Extended Tables
1. `restaurant_menus`: Extended with `meal_type VARCHAR(50) DEFAULT 'ALL_DAY'`.
2. `restaurant_menu_items`: Extended with `allergens_json JSONB DEFAULT '["UNKNOWN"]'` and `out_of_stock_reason VARCHAR(255)`.
3. `checkout_items`: Extended with `selected_options JSONB`.
4. `order_items`: Extended with `item_options_snapshot JSONB`.
5. `kot_sequence_counters`: Created with `PRIMARY KEY (branch_id, business_date)` for atomic sequential numbering.
6. `kitchen_order_tickets`: Created with `UNIQUE (vendor_order_id, kitchen_station)` for multi-station ticket tracking.
7. `kot_items`: Created with `kot_id` foreign key for itemized station tickets and preparation notes.

---

## 4. Testing & Verification

The test suite in `tests/part9-restaurant-menus-and-kot.test.js` covers 29 comprehensive test cases across 9 sections:
- Section 1: Digital Menus & Branch Timezone Availability (4 tests)
- Section 2: Restaurant Menu Items, Dietary Classification & Allergen Declarations (4 tests)
- Section 3: Dynamic Modifier Groups, Selection Bounds & Decimal Pricing (5 tests)
- Section 4: Instant 86ing & Redis Cache Invalidation (4 tests)
- Section 5: Part 6 Checkout Integration & Snapshot Immutability (1 test)
- Section 6: Gapless Sequential KOT Numbering & Concurrency Protection (2 tests)
- Section 7: Kitchen Order Tickets (KOT) Lifecycle & Kitchen Display System (3 tests)
- Section 8: Part 8 Delivery Readiness Gate Integration (Multi-Station KOT) (2 tests)
- Section 9: HTTP Controllers & Route RBAC Integration (4 tests)

All 29 tests pass with 0 failures, and all 226 regression tests across Parts 1–8 continue to pass cleanly.


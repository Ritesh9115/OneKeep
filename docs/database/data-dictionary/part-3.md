# ONE KEEP — Part 3 Detailed Data Dictionary: Verticals & Monetization

This document provides the complete, column-by-column data dictionary for all 20 implemented Part 3 tables in the ONE KEEP database.

---

# Domain 16: Restaurants & Menus

### 1. `restaurant_menus`
Operating menus (e.g., Breakfast, Lunch, Dinner, All-Day) scoped to specific vendor branches.
- **Physical Table**: `restaurant_menus` | **Prisma Model**: `RestaurantMenu`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | Clustered PK b-tree index | Internal ID | Unique menu UUID |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Composite index `(branch_id, is_active)` | Tenant Scope | Branch offering this menu |
| `menu_name` | `menuName` | `VARCHAR(100)` | No | None | None | None | Descriptive | Display name (e.g. "Weekend Brunch") |
| `slug` | `slug` | `VARCHAR(120)` | No | None | Unique `(branch_id, slug)` | Unique constraint | Navigation | URL slug unique per branch |
| `description` | `description` | `TEXT` | Yes | None | None | None | Descriptive | Promotional summary |
| `meal_type` | `mealType` | `VARCHAR(50)` | No | `'ALL_DAY'` | None | Index `(branch_id, meal_type)` | Categorization | Meal category (`BREAKFAST`, `LUNCH`, `DINNER`, `BRUNCH`, `SNACKS`, `ALL_DAY`) |
| `display_order` | `displayOrder` | `INTEGER` | No | `0` | None | None | UI Order | Menu display sequence |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Index `(branch_id, is_active)` | Operational | Active visibility flag |
| `start_time` | `startTime` | `TIME(6)` | Yes | None | None | None | Operational | Service opening time |
| `end_time` | `endTime` | `TIME(6)` | Yes | None | None | None | Operational | Service closing time |
| `days_of_week_json` | `daysOfWeekJson` | `JSONB` | No | `'[1,2,3,4,5,6,7]'` | None | None | Operational | Days active (1=Monday ... 7=Sunday) |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Last update timestamp |

---

### 2. `restaurant_menu_items`
Association table linking food items on a menu directly to canonical/vendor listings with restaurant-specific attributes.
- **Physical Table**: `restaurant_menu_items` | **Prisma Model**: `RestaurantMenuItem`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Menu item UUID |
| `menu_id` | `menuId` | `UUID` | No | None | FK -> `restaurant_menus(id)` ON DELETE CASCADE | Index `(menu_id, display_order)` | Foreign Key | Parent restaurant menu |
| `listing_id` | `listingId` | `UUID` | No | None | FK -> `vendor_listings(id)` ON DELETE CASCADE | Unique `(menu_id, listing_id)` | Catalog Link | Core commercial listing offer |
| `section_name` | `sectionName` | `VARCHAR(100)` | Yes | None | None | None | Categorization | Section (e.g. "Tandoori Starters") |
| `dietary_type` | `dietaryType` | `VARCHAR(30)` | No | `'VEG'` | CHECK `IN ('VEG', 'NON_VEG', 'VEGAN', 'EGG')` | Index `(dietary_type)` | Dietary Info | Dietary classification |
| `allergens_json` | `allergensJson` | `JSONB` | No | `'["UNKNOWN"]'` | None | None | Food Safety | FSSAI allergen tags (`MILK`, `PEANUTS`, `TREE_NUTS`, `GLUTEN`, `SOY`, `EGG`, etc.) |
| `is_spicy` | `isSpicy` | `BOOLEAN` | No | `false` | None | None | Nutritional | Spicy flag |
| `spice_level` | `spiceLevel` | `SMALLINT` | No | `0` | None | None | Nutritional | Heat rating (0 = Mild to 3 = Extra Hot) |
| `preparation_time_minutes` | `preparationTimeMinutes` | `INTEGER` | No | `15` | None | None | Operational | Average kitchen preparation time |
| `is_available` | `isAvailable` | `BOOLEAN` | No | `true` | None | None | Operational | 86'd / temporary availability flag |
| `out_of_stock_reason` | `outOfStockReason` | `VARCHAR(255)` | Yes | None | None | None | Operational | Detailed reason for 86ing (e.g. "Ran out of fresh dough") |
| `packaging_fee` | `packagingFee` | `NUMERIC(12, 2)`| No | `0.00` | None | None | Financial | Mandatory delivery container fee |
| `display_order` | `displayOrder` | `INTEGER` | No | `0` | None | None | UI Order | Position within section |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Record creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Record update timestamp |

---

### 3. `menu_item_modifiers`
Modifier and customization groups attached to restaurant menu items (e.g. "Choose Crust", "Add Toppings").
- **Physical Table**: `menu_item_modifiers` | **Prisma Model**: `MenuItemModifier`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Modifier group UUID |
| `menu_item_id` | `menuItemId` | `UUID` | No | None | FK -> `restaurant_menu_items(id)` ON DELETE CASCADE | Index `(menu_item_id, display_order)` | Parent Link | Target menu item |
| `group_name` | `groupName` | `VARCHAR(100)` | No | None | None | None | Descriptive | Group title (e.g. "Size") |
| `min_selections`| `minSelections`| `INTEGER` | No | `0` | None | None | Validation | Minimum allowed choices (1 = mandatory) |
| `max_selections`| `maxSelections`| `INTEGER` | No | `1` | None | None | Validation | Maximum allowed choices |
| `is_required` | `isRequired` | `BOOLEAN` | No | `false` | None | None | Business Rule | Enforces mandatory selection |
| `display_order` | `displayOrder` | `INTEGER` | No | `0` | None | None | UI Order | Sequence on menu page |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Record creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Record update timestamp |

---

### 4. `modifier_options`
Individual selectable options within a modifier group with price deltas.
- **Physical Table**: `modifier_options` | **Prisma Model**: `ModifierOption`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Option UUID |
| `modifier_group_id` | `modifierGroupId` | `UUID` | No | None | FK -> `menu_item_modifiers(id)` ON DELETE CASCADE | Index `(modifier_group_id, display_order)` | Parent Link | Target modifier group |
| `option_name` | `optionName` | `VARCHAR(100)` | No | None | None | None | Descriptive | Option label (e.g. "Extra Mozzarella") |
| `price_adjustment` | `priceAdjustment` | `NUMERIC(12, 2)`| No | `0.00` | None | None | Financial | Additional fee added to base variant price |
| `is_default` | `isDefault` | `BOOLEAN` | No | `false` | None | None | UI Default | Pre-selected default flag |
| `is_available` | `isAvailable` | `BOOLEAN` | No | `true` | None | None | Operational | Stock/ingredient availability |
| `display_order` | `displayOrder` | `INTEGER` | No | `0` | None | None | UI Order | Option sequence |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Record creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Record update timestamp |

---

### 5. `kot_sequence_counters`
Atomic daily sequence counter per branch per business date for gapless sequential KOT numbering (`KOT-BRANCH-YYYYMMDD-0001`).
- **Physical Table**: `kot_sequence_counters` | **Prisma Model**: `KotSequenceCounter`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Composite PK `(branch_id, business_date)` | Tenant Scope | Owning restaurant branch |
| `business_date` | `businessDate` | `VARCHAR(10)` | No | None | Composite PK `(branch_id, business_date)` | Composite PK | Sequence Window | Local business date string (`YYYY-MM-DD`) |
| `last_sequence` | `lastSequence` | `INTEGER` | No | `0` | CHECK `last_sequence >= 0` | Counter | Sequence State | Most recent assigned sequence number (e.g. 42) |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Last counter increment timestamp |

---

### 6. `kitchen_order_tickets`
Kitchen Order Tickets dispatched to preparation stations with priority and preparation lifecycle.
- **Physical Table**: `kitchen_order_tickets` | **Prisma Model**: `KitchenOrderTicket`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | Clustered PK b-tree index | Internal ID | Ticket UUID |
| `vendor_order_id` | `vendorOrderId` | `UUID` | No | None | FK -> `vendor_orders(id)` ON DELETE CASCADE | Unique `(vendor_order_id, kitchen_station)` | Suborder Link | Parent vendor order |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Index `(branch_id, status, created_at)` | Tenant Scope | Branch preparing the order |
| `kot_number` | `kotNumber` | `VARCHAR(60)` | No | None | Unique `kot_number` | Unique constraint | Kitchen Display | Human-readable gapless KOT number (`KOT-ROMA-20261103-0001`) |
| `kitchen_station` | `kitchenStation` | `VARCHAR(50)` | No | `'MAIN_KITCHEN'` | None | Index `(kitchen_station, status)` | Dispatch Target | Kitchen station (`MAIN_KITCHEN`, `BAR`, `DESSERT`, etc.) |
| `status` | `status` | `VARCHAR(30)` | No | `'QUEUED'` | CHECK `IN ('QUEUED', 'IN_PREPARATION', 'READY_FOR_HANDOVER', 'ON_HOLD', 'CANCELLED', 'REJECTED')` | State machine index | Operational State | KOT status lifecycle |
| `priority` | `priority` | `VARCHAR(20)` | No | `'STANDARD'` | CHECK `IN ('STANDARD', 'URGENT', 'VIP')` | KDS sorting | Priority flag for KDS feed ordering |
| `preparation_notes` | `preparationNotes` | `TEXT` | Yes | None | None | None | Kitchen Notes | Customer cooking requests (e.g. "Less oil, allergy alert") |
| `estimated_prep_minutes` | `estimatedPrepMinutes` | `INTEGER` | No | `15` | CHECK `estimated_prep_minutes > 0` | None | SLA Tracking | Expected time until food ready |
| `items_count` | `itemsCount` | `INTEGER` | No | `0` | CHECK `items_count >= 0` | None | Summary | Total distinct dish items on ticket |
| `preparation_started_at` | `preparationStartedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | SLA Metric | Timestamp when kitchen commenced preparation |
| `ready_at` | `readyAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | SLA Metric | Timestamp when food marked ready for handover |
| `cancelled_at` | `cancelledAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Exception | Cancellation timestamp |
| `cancellation_reason` | `cancellationReason` | `VARCHAR(255)` | Yes | None | None | None | Exception | Reason for kitchen ticket cancellation |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Ticket generation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Last update timestamp |

---

### 7. `kot_items`
Itemized dish lines assigned to a Kitchen Order Ticket with modifiers and special preparation notes.
- **Physical Table**: `kot_items` | **Prisma Model**: `KotItem`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Item ticket UUID |
| `kot_id` | `kotId` | `UUID` | No | None | FK -> `kitchen_order_tickets(id)` ON DELETE CASCADE | Index `(kot_id)` | Parent Link | Parent KOT |
| `order_item_id` | `orderItemId` | `UUID` | Yes | None | FK -> `order_items(id)` ON DELETE SET NULL | Index `(order_item_id)` | Audit Link | Originating order item line |
| `dish_name` | `dishName` | `VARCHAR(150)` | No | None | None | None | Kitchen Display | Dish label (e.g. "Margherita Pizza") |
| `variant_title` | `variantTitle` | `VARCHAR(100)` | Yes | None | None | None | Kitchen Display | Size/variation (e.g. "12-inch Medium") |
| `quantity` | `quantity` | `NUMERIC(12, 3)`| No | `1.000` | CHECK `quantity > 0` | None | Kitchen Display | Quantity to prepare |
| `modifiers_summary` | `modifiersSummary` | `TEXT` | Yes | None | None | None | Kitchen Display | Readable modifier notes (e.g. "+ Burrata Cheese, Thin Crust") |
| `special_instructions` | `specialInstructions` | `TEXT` | Yes | None | None | None | Kitchen Display | Customer cooking notes |
| `status` | `status` | `VARCHAR(30)` | No | `'PENDING'` | CHECK `IN ('PENDING', 'PREPARING', 'READY', 'CANCELLED')` | None | Line State | Line-level preparation status |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Record creation timestamp |

---

# Domain 17: Service Offerings & Bookings

### 5. `service_offerings`
Extension of `vendor_listings` for service-based verticals (salons, plumbing, repairs, consulting).
- **Physical Table**: `service_offerings` | **Prisma Model**: `ServiceOffering`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Service offering UUID |
| `listing_id` | `listingId` | `UUID` | No | None | FK -> `vendor_listings(id)` ON DELETE CASCADE | Unique index `(listing_id)` | 1-to-1 Link | Base listing being extended |
| `pricing_model` | `pricingModel` | `VARCHAR(30)` | No | `'FIXED'` | CHECK `IN ('FIXED','STARTING_AT','HOURLY','QUOTE_REQUIRED')` | None | Commercial | Billing type |
| `duration_minutes` | `durationMinutes` | `INTEGER` | No | `60` | None | None | Operational | Standard appointment duration |
| `buffer_minutes` | `bufferMinutes` | `INTEGER` | No | `15` | None | None | Operational | Turnaround/travel buffer |
| `location_type` | `locationType` | `VARCHAR(30)` | No | `'AT_BRANCH'` | CHECK `IN ('AT_BRANCH','AT_CUSTOMER_HOME','ONLINE','HYBRID')` | None | Logistics | Where service takes place |
| `is_quote_required` | `isQuoteRequired` | `BOOLEAN` | No | `false` | None | None | Business Rule | Quote must be accepted before booking |
| `max_parallel_bookings` | `maxParallelBookings` | `INTEGER` | No | `1` | None | None | Concurrency | Simultaneous appointments allowed |
| `cancellation_window_hours`| `cancellationWindowHours`| `INTEGER` | No | `24` | None | None | Policy | Free cancellation cutoff |
| `advance_booking_days` | `advanceBookingDays` | `INTEGER` | No | `30` | None | None | Scheduling | Max future booking horizon |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 6. `service_availability_slots`
Recurring weekly calendar slots for staff and branch capacity allocation.
- **Physical Table**: `service_availability_slots` | **Prisma Model**: `ServiceAvailabilitySlot`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Slot UUID |
| `service_offering_id` | `serviceOfferingId` | `UUID` | No | None | FK -> `service_offerings(id)` ON DELETE CASCADE | Composite unique `(service_offering_id, branch_id, day_of_week, start_time)` | Schedule Key | Offered service |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Index `(branch_id, day_of_week)` | Tenant/Loc | Branch where slot is offered |
| `staff_member_id` | `staffMemberId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Staff Link | Assigned professional (optional) |
| `day_of_week` | `dayOfWeek` | `SMALLINT` | No | None | None | Index `(branch_id, day_of_week)` | Scheduling | 1=Monday ... 7=Sunday |
| `start_time` | `startTime` | `TIME(6)` | No | None | None | None | Scheduling | Slot commencement time |
| `end_time` | `endTime` | `TIME(6)` | No | None | None | None | Scheduling | Slot termination time |
| `slot_capacity` | `slotCapacity` | `INTEGER` | No | `1` | None | None | Capacity | Max simultaneous bookings in slot |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | None | Operational | Availability switch |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 7. `service_bookings`
Confirmed and requested customer service appointments with location links and status history.
- **Physical Table**: `service_bookings` | **Prisma Model**: `ServiceBooking`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Booking UUID |
| `booking_number`| `bookingNumber`| `VARCHAR(50)` | No | None | Unique constraint | Unique index on `booking_number` | Human Ref | Display code (e.g. "SB-2026-9021") |
| `service_offering_id`| `serviceOfferingId`| `UUID` | No | None | FK -> `service_offerings(id)` ON DELETE RESTRICT | None | Service Ref | Booked service |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index `(vendor_id, booking_status)` | Tenant Key | Providing vendor |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index `(branch_id, scheduled_start_time)` | Location Key | Servicing branch (trigger guarded) |
| `customer_id` | `customerId` | `UUID` | No | None | FK -> `users(id)` ON DELETE RESTRICT | Index `(customer_id, booking_status)` | Customer Ref | Booking customer |
| `customer_address_id`| `customerAddressId`| `UUID` | Yes | None | FK -> `user_addresses(id)` ON DELETE SET NULL | None | Saved Address| Location for home service |
| `slot_id` | `slotId` | `UUID` | Yes | None | FK -> `service_availability_slots(id)` ON DELETE SET NULL | None | Slot Ref | Calendar slot reference |
| `scheduled_start_time`| `scheduledStartTime`| `TIMESTAMPTZ(6)`| No | None | CHECK `scheduled_end_time > scheduled_start_time` | Index on start time | Scheduling | Appointment start |
| `scheduled_end_time`| `scheduledEndTime`| `TIMESTAMPTZ(6)`| No | None | None | None | Scheduling | Appointment end |
| `booking_status`| `bookingStatus`| `VARCHAR(30)` | No | `'REQUESTED'`| CHECK `IN ('REQUESTED','CONFIRMED','IN_PROGRESS','COMPLETED','CANCELLED','DECLINED','NO_SHOW')` | Index on status | Lifecycle | State machine tracking |
| `agreed_price` | `agreedPrice` | `NUMERIC(12, 2)`| No | None | CHECK `agreed_price >= 0` | None | Financial | Agreed service price snapshot |
| `currency` | `currency` | `CHAR(3)` | No | `'INR'` | None | None | Financial | ISO-4217 currency |
| `customer_notes`| `customerNotes`| `TEXT` | Yes | None | None | None | Customer PI | Customer special requests |
| `provider_notes`| `providerNotes`| `TEXT` | Yes | None | None | None | Vendor PI | Internal service notes |
| `cancellation_reason`| `cancellationReason`| `TEXT` | Yes | None | None | None | Audit | Cancellation explanation |
| `cancelled_by_user_id`| `cancelledByUserId`| `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | Who initiated cancellation |
| `cancelled_at` | `cancelledAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Audit | Cancellation timestamp |
| `vendor_order_id`| `vendorOrderId`| `UUID` | Yes | None | FK -> `vendor_orders(id)` ON DELETE SET NULL | None | Commerce Link| Commerce order bridge |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 8. `service_quotations`
Negotiated cost estimates for custom or quote-required services prior to commitment.
- **Physical Table**: `service_quotations` | **Prisma Model**: `ServiceQuotation`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Quotation UUID |
| `quotation_number`| `quotationNumber`| `VARCHAR(50)` | No | None | Unique constraint | Unique index on `quotation_number` | Human Ref | Display code (e.g. "QT-2026-4401") |
| `booking_id` | `bookingId` | `UUID` | Yes | None | FK -> `service_bookings(id)` ON DELETE SET NULL | None | Booking Link | Associated booking request |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index `(vendor_id, status)` | Tenant Key | Issuing vendor |
| `customer_id` | `customerId` | `UUID` | No | None | FK -> `users(id)` ON DELETE RESTRICT | Index `(customer_id)` | Customer Ref | Receiving customer |
| `total_estimated_amount`| `totalEstimatedAmount`| `NUMERIC(12, 2)`| No | None | None | None | Financial | Total sum of quote line items |
| `currency` | `currency` | `CHAR(3)` | No | `'INR'` | None | None | Financial | ISO-4217 currency |
| `valid_until` | `validUntil` | `TIMESTAMPTZ(6)` | No | None | None | None | Commercial | Expiration deadline |
| `status` | `status` | `VARCHAR(30)` | No | `'DRAFT'` | CHECK `IN ('DRAFT','SENT','ACCEPTED','REJECTED','EXPIRED')` | Index on status | Lifecycle | Negotiation state |
| `notes` | `notes` | `TEXT` | Yes | None | None | None | Operational | Scope of work details |
| `accepted_at` | `acceptedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Legal Record | Timestamp of customer acceptance |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 9. `quotation_line_items`
Itemized breakdown of parts, labor, and materials comprising a service quotation.
- **Physical Table**: `quotation_line_items` | **Prisma Model**: `QuotationLineItem`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Line item UUID |
| `quotation_id` | `quotationId` | `UUID` | No | None | FK -> `service_quotations(id)` ON DELETE CASCADE | Index on `quotation_id` | Parent Link | Parent quotation |
| `description` | `description` | `VARCHAR(255)` | No | None | None | None | Itemized Spec | Line item description |
| `quantity` | `quantity` | `NUMERIC(12, 3)`| No | `1.000` | None | None | Quantity | Units / labor hours |
| `unit_price` | `unitPrice` | `NUMERIC(12, 2)`| No | None | None | None | Financial | Rate per unit |
| `total_amount` | `totalAmount` | `NUMERIC(12, 2)`| No | None | None | None | Financial | Computed line total |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |

---

# Domain 18: Rentals & Asset Management

### 10. `rental_offerings`
Extension of `vendor_listings` for rentable equipment, vehicles, machinery, and tools.
- **Physical Table**: `rental_offerings` | **Prisma Model**: `RentalOffering`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Rental offering UUID |
| `listing_id` | `listingId` | `UUID` | No | None | FK -> `vendor_listings(id)` ON DELETE CASCADE | Unique index `(listing_id)` | 1-to-1 Link | Base listing being extended |
| `billing_cycle` | `billingCycle` | `VARCHAR(30)` | No | `'DAILY'` | CHECK `IN ('HOURLY','DAILY','WEEKLY','MONTHLY')` | None | Commercial | Pricing rate interval |
| `rate_per_cycle`| `ratePerCycle`| `NUMERIC(12, 2)`| No | None | None | None | Financial | Rental fee per cycle |
| `security_deposit_amount`| `securityDepositAmount`| `NUMERIC(12, 2)`| No | `0.00` | None | None | Escrow Link | Mandatory refundable deposit |
| `min_rental_cycles`| `minRentalCycles`| `INTEGER` | No | `1` | None | None | Policy | Minimum duration constraint |
| `max_rental_cycles`| `maxRentalCycles`| `INTEGER` | Yes | None | None | None | Policy | Maximum duration constraint |
| `late_return_penalty_per_cycle`| `lateReturnPenaltyPerCycle`| `NUMERIC(12, 2)`| No | `0.00` | None | None | Financial | Fee charged per overdue cycle |
| `requires_inspection`| `requiresInspection`| `BOOLEAN` | No | `true` | None | None | Operational | Mandatory check-in/out reports |
| `cancellation_window_hours`| `cancellationWindowHours`| `INTEGER` | No | `24` | None | None | Policy | Free cancellation cutoff |
| `currency` | `currency` | `CHAR(3)` | No | `'INR'` | None | None | Financial | ISO-4217 currency |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 11. `rental_assets`
Physical serialized units or vehicles available for rental at specific branches.
- **Physical Table**: `rental_assets` | **Prisma Model**: `RentalAsset`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Physical asset UUID |
| `rental_offering_id`| `rentalOfferingId`| `UUID` | No | None | FK -> `rental_offerings(id)` ON DELETE RESTRICT | Index `(rental_offering_id, status)` | Offering Link | Catalog rental specification |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Composite unique `(branch_id, asset_tag)` | Location Link | Physical branch location |
| `asset_tag` | `assetTag` | `VARCHAR(100)` | No | None | Unique constraint per branch | Index on asset tag | Identification | Internal barcode/inventory tag |
| `serial_number` | `serialNumber` | `VARCHAR(100)` | Yes | None | None | None | Identification | Manufacturer VIN or chassis number |
| `asset_name` | `assetName` | `VARCHAR(150)` | No | None | None | None | Descriptive | Display name (e.g. "JCB 3DX #4") |
| `asset_condition`| `assetCondition`| `VARCHAR(50)` | No | `'EXCELLENT'`| CHECK `IN ('NEW','EXCELLENT','GOOD','FAIR','DAMAGED','UNDER_MAINTENANCE')` | None | Operational | Physical grading |
| `is_exclusive` | `isExclusive` | `BOOLEAN` | No | `true` | None | None | Concurrency | If true, enables exclusion constraint |
| `status` | `status` | `VARCHAR(30)` | No | `'AVAILABLE'`| CHECK `IN ('AVAILABLE','RENTED','MAINTENANCE','RETIRED')` | Index on status | Operational | Immediate availability |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 12. `rental_bookings`
Active and completed rental reservations enforced by PostgreSQL range exclusion constraints.
- **Physical Table**: `rental_bookings` | **Prisma Model**: `RentalBooking`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Rental booking UUID |
| `booking_number`| `bookingNumber`| `VARCHAR(50)` | No | None | Unique constraint | Unique index on `booking_number` | Human Ref | Display code (e.g. "RENT-2026-1188") |
| `rental_offering_id`| `rentalOfferingId`| `UUID` | No | None | FK -> `rental_offerings(id)` ON DELETE RESTRICT | None | Offering Link | Catalog rental product |
| `asset_id` | `assetId` | `UUID` | Yes | None | FK -> `rental_assets(id)` ON DELETE RESTRICT | Exclusion constraint `ex_rental_bookings_no_overlap` | Concurrency | Allocated physical unit |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index `(vendor_id, booking_status)` | Tenant Key | Equipment owner |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index on branch | Location Key | Handover branch (trigger guarded) |
| `customer_id` | `customerId` | `UUID` | No | None | FK -> `users(id)` ON DELETE RESTRICT | Index on `customer_id` | Customer Ref | Renting customer |
| `rental_start_time`| `rentalStartTime`| `TIMESTAMPTZ(6)`| No | None | Range constraint | Index `(rental_start_time, rental_end_time)` | Scheduling | Reserved pickup timestamp |
| `rental_end_time`| `rentalEndTime`| `TIMESTAMPTZ(6)`| No | None | CHECK `rental_end_time > rental_start_time` | Range constraint | Scheduling | Expected return timestamp |
| `actual_handover_at`| `actualHandoverAt`| `TIMESTAMPTZ(6)`| Yes | None | None | None | Audit | Real-world asset release timestamp |
| `actual_returned_at`| `actualReturnedAt`| `TIMESTAMPTZ(6)`| Yes | None | None | None | Audit | Real-world asset check-in timestamp |
| `booking_status`| `bookingStatus`| `VARCHAR(30)` | No | `'RESERVED'` | CHECK `IN ('RESERVED','HANDED_OVER','RETURNED','COMPLETED','CANCELLED','DISPUTED')` | Index on status | Lifecycle | State machine tracking |
| `rental_charge_amount`| `rentalChargeAmount`| `NUMERIC(12, 2)`| No | None | CHECK `rental_charge_amount >= 0` | None | Financial | Total rental charge for period |
| `deposit_required_amount`| `depositRequiredAmount`| `NUMERIC(12, 2)`| No | None | CHECK `deposit_required_amount >= 0` | None | Financial | Security deposit collected |
| `late_fee_amount`| `lateFeeAmount`| `NUMERIC(12, 2)`| No | `0.00` | CHECK `late_fee_amount >= 0` | None | Financial | Penalty assessed for late return |
| `damage_claim_amount`| `damageClaimAmount`| `NUMERIC(12, 2)`| No | `0.00` | CHECK `damage_claim_amount >= 0` | None | Financial | Assessed repair liability |
| `currency` | `currency` | `CHAR(3)` | No | `'INR'` | None | None | Financial | ISO-4217 currency |
| `vendor_order_id`| `vendorOrderId`| `UUID` | Yes | None | FK -> `vendor_orders(id)` ON DELETE SET NULL | None | Commerce Link| Commerce order bridge |
| `cancellation_reason`| `cancellationReason`| `TEXT` | Yes | None | None | None | Audit | Cancellation notes |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 13. `rental_inspections`
Condition check-in/out reports documenting damage, fuel/battery level, and photos.
- **Physical Table**: `rental_inspections` | **Prisma Model**: `RentalInspection`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Inspection report UUID |
| `rental_booking_id`| `rentalBookingId`| `UUID` | No | None | FK -> `rental_bookings(id)` ON DELETE CASCADE | Index on `rental_booking_id` | Booking Link | Inspected rental reservation |
| `asset_id` | `assetId` | `UUID` | Yes | None | FK -> `rental_assets(id)` ON DELETE SET NULL | None | Asset Link | Unit inspected |
| `inspection_type`| `inspectionType`| `VARCHAR(30)` | No | None | CHECK `IN ('PRE_HANDOVER', 'POST_RETURN')` | Index on `inspection_type` | Audit | Handover vs Return report |
| `inspector_user_id`| `inspectorUserId`| `UUID` | No | None | FK -> `users(id)` ON DELETE RESTRICT | None | Staff Link | Authorized staff performing check |
| `checklist_json`| `checklistJson`| `JSONB` | No | `'{}'` | None | None | Audit | Dynamic itemized check sheet |
| `fuel_or_battery_level`| `fuelOrBatteryLevel`| `NUMERIC(5, 2)`| Yes | None | None | None | Physical State | Fuel/charge percentage |
| `has_damage_reported`| `hasDamageReported`| `BOOLEAN` | No | `false` | None | None | Claim Link | Triggers dispute status |
| `damage_description`| `damageDescription`| `TEXT` | Yes | None | None | None | Claim Link | Detailed physical defect log |
| `photo_media_ids`| `photoMediaIds`| `JSONB` | No | `'[]'` | None | None | Media Link | S3 media asset UUIDs of damage |
| `notes` | `notes` | `TEXT` | Yes | None | None | None | Operational | Remarks |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Inspection completion timestamp |

---

### 14. `rental_deposits`
Escrow balance ledger tracking held security deposits, damage deductions, and customer refunds.
- **Physical Table**: `rental_deposits` | **Prisma Model**: `RentalDeposit`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Escrow record UUID |
| `rental_booking_id`| `rentalBookingId`| `UUID` | No | None | FK -> `rental_bookings(id)` ON DELETE RESTRICT | Unique index `(rental_booking_id)` | 1-to-1 Link | Linked booking reservation |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index `(vendor_id, deposit_status)` | Tenant Key | Custodian vendor |
| `held_amount` | `heldAmount` | `NUMERIC(12, 2)`| No | None | CHECK `held_amount >= 0` | None | Financial | Total deposit held in escrow |
| `deducted_amount`| `deductedAmount`| `NUMERIC(12, 2)`| No | `0.00` | CHECK `deducted_amount >= 0` | None | Financial | Forfeited amount for damage/late fees |
| `refunded_amount`| `refundedAmount`| `NUMERIC(12, 2)`| No | `0.00` | CHECK `refunded_amount >= 0` | None | Financial | Returned amount to customer |
| `currency` | `currency` | `CHAR(3)` | No | `'INR'` | None | None | Financial | ISO-4217 currency |
| `deposit_status`| `depositStatus`| `VARCHAR(30)` | No | `'HELD'` | CHECK `IN ('HELD','PARTIALLY_REFUNDED','FULLY_REFUNDED','FORFEITED')` | Index on status | Escrow State | Settlement progress |
| `refunded_at` | `refundedAt` | `TIMESTAMPTZ(6)` | Yes | None | None | None | Audit | Settlement completion timestamp |
| `ledger_entry_id`| `ledgerEntryId`| `UUID` | Yes | None | FK -> `vendor_ledger_entries(id)` ON DELETE SET NULL | None | Ledger Link | Financial ledger reconciliation |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Deposit hold timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

# Domain 19: Vendor Subscriptions & Entitlements

### 15. `subscription_plans`
Tier definitions specifying listing limits, branch allowances, and commission discount rates.
- **Physical Table**: `subscription_plans` | **Prisma Model**: `SubscriptionPlan`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Plan UUID |
| `plan_code` | `planCode` | `VARCHAR(50)` | No | None | Unique constraint | Unique index on `plan_code` | Plan Key | Unique code (e.g. "TIER_GROWTH_M") |
| `name` | `name` | `VARCHAR(100)` | No | None | None | None | Commercial | Display name (e.g. "Growth Merchant") |
| `description` | `description` | `TEXT` | Yes | None | None | None | Commercial | Plan description |
| `billing_interval`| `billingInterval`| `VARCHAR(20)` | No | None | CHECK `IN ('MONTHLY', 'QUARTERLY', 'ANNUAL')` | None | Commercial | Billing period |
| `price` | `price` | `NUMERIC(12, 2)`| No | None | CHECK `price >= 0` | None | Financial | Recurring subscription cost |
| `currency` | `currency` | `CHAR(3)` | No | `'INR'` | None | None | Financial | ISO-4217 currency |
| `max_listings` | `maxListings` | `INTEGER` | No | `50` | None | None | Entitlement | Listing limit cap |
| `max_branches` | `maxBranches` | `INTEGER` | No | `1` | None | None | Entitlement | Physical branch limit |
| `commission_discount_rate`| `commissionDiscountRate`| `NUMERIC(5, 4)`| No | `0.0000`| CHECK `BETWEEN 0 AND 1` | None | Financial | Platform commission rebate |
| `features_json` | `featuresJson` | `JSONB` | No | `'{}'` | None | None | Entitlement | Dynamic capability flags |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Index on `is_active` | Operational | New subscription availability |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 16. `vendor_subscriptions`
Active and historical recurring subscriptions held by vendor tenants.
- **Physical Table**: `vendor_subscriptions` | **Prisma Model**: `VendorSubscription`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Vendor subscription UUID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index `(vendor_id, status)` | Tenant Key | Subscribing vendor |
| `plan_id` | `planId` | `UUID` | No | None | FK -> `subscription_plans(id)` ON DELETE RESTRICT | None | Plan Link | Enrolled plan tier |
| `status` | `status` | `VARCHAR(30)` | No | `'ACTIVE'` | CHECK `IN ('TRIAL','ACTIVE','PAST_DUE','CANCELLED','EXPIRED')` | Index on status | Lifecycle | Subscription state |
| `current_period_start`| `currentPeriodStart`| `TIMESTAMPTZ(6)`| No | None | None | None | Billing | Current billing cycle start |
| `current_period_end`| `currentPeriodEnd`| `TIMESTAMPTZ(6)`| No | None | None | Index on `current_period_end` | Billing | Renewal/expiration timestamp |
| `cancel_at_period_end`| `cancelAtPeriodEnd`| `BOOLEAN` | No | `false` | None | None | Billing | Graceful cancellation toggle |
| `external_subscription_id`| `externalSubscriptionId`| `VARCHAR(100)`| Yes | None | Unique constraint | Unique index | Gateway Link | Stripe/Razorpay subscription ID |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

# Domain 20: Verified Leads & Monetization

### 17. `verified_leads`
Customer inquiries generated for direct-pay services with consent verification.
- **Physical Table**: `verified_leads` | **Prisma Model**: `VerifiedLead`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Lead UUID |
| `lead_number` | `leadNumber` | `VARCHAR(50)` | No | None | Unique constraint | Unique index on `lead_number` | Human Ref | Display code (e.g. "LEAD-2026-8802") |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index `(vendor_id, status)` | Tenant Key | Target vendor tenant |
| `branch_id` | `branchId` | `UUID` | Yes | None | FK -> `vendor_branches(id)` ON DELETE SET NULL | Index on branch (trigger guarded) | Location Key | Preferred branch |
| `service_offering_id`| `serviceOfferingId`| `UUID` | Yes | None | FK -> `service_offerings(id)` ON DELETE SET NULL | None | Service Link | Target service offering |
| `customer_id` | `customerId` | `UUID` | No | None | FK -> `users(id)` ON DELETE RESTRICT | Index on `customer_id` | Customer Ref | Inquiring user |
| `customer_name` | `customerName` | `VARCHAR(100)` | No | None | None | None | PII | Contact name |
| `customer_phone`| `customerPhone`| `VARCHAR(20)` | No | None | None | None | PII | Contact phone number |
| `customer_email`| `customerEmail`| `VARCHAR(255)` | Yes | None | None | None | PII | Optional contact email |
| `inquiry_details`| `inquiryDetails`| `TEXT` | No | None | None | None | Customer Request| Project or problem description |
| `preferred_date`| `preferredDate`| `TIMESTAMPTZ(6)`| Yes | None | None | None | Scheduling | Customer requested date |
| `status` | `status` | `VARCHAR(30)` | No | `'NEW'` | CHECK `IN ('NEW','CONTACTED','QUOTED','WON','LOST','SPAM')` | Index on status | Lifecycle | Lead qualification status |
| `consent_given_at`| `consentGivenAt`| `TIMESTAMPTZ(6)`| No | `now()` | None | None | Compliance | DPDP / GDPR consent timestamp |
| `lead_source` | `leadSource` | `VARCHAR(50)` | No | `'ORGANIC_SEARCH'`| None | None | Attribution | Source channel |
| `is_charged` | `isCharged` | `BOOLEAN` | No | `false` | None | None | Monetization | Flag preventing duplicate charging |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 18. `lead_charge_events`
Monetization debit records assessed for verified customer inquiries.
- **Physical Table**: `lead_charge_events` | **Prisma Model**: `LeadChargeEvent`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Charge event UUID |
| `lead_id` | `leadId` | `UUID` | No | None | FK -> `verified_leads(id)` ON DELETE RESTRICT | Unique index on `lead_id` | Idempotency | Charged lead (1-to-1) |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index on `vendor_id` | Tenant Key | Billed vendor tenant |
| `charge_amount` | `chargeAmount` | `NUMERIC(12, 2)`| No | None | CHECK `charge_amount >= 0` | None | Financial | Fixed lead fee assessed |
| `currency` | `currency` | `CHAR(3)` | No | `'INR'` | None | None | Financial | ISO-4217 currency |
| `charge_status` | `chargeStatus` | `VARCHAR(30)` | No | `'CHARGED'` | CHECK `IN ('CHARGED','DISPUTED','REFUNDED','WAIVED')` | None | Commercial | Payment collection status |
| `ledger_entry_id`| `ledgerEntryId`| `UUID` | Yes | None | FK -> `vendor_ledger_entries(id)` ON DELETE SET NULL | None | Ledger Link | Financial journal entry |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Charge assessment timestamp |

---

# Domain 21: Advertising & Campaigns

### 19. `ad_campaigns`
Vendor promotional campaigns for sponsored listing placements, search boosts, and category banners.
- **Physical Table**: `ad_campaigns` | **Prisma Model**: `AdCampaign`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Campaign UUID |
| `campaign_number`| `campaignNumber`| `VARCHAR(50)` | No | None | Unique constraint | Unique index on `campaign_number` | Human Ref | Display code (e.g. "CMP-2026-301") |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index `(vendor_id, status)` | Tenant Key | Sponsoring vendor tenant |
| `campaign_name` | `campaignName` | `VARCHAR(150)` | No | None | None | None | Descriptive | Campaign title |
| `campaign_type` | `campaignType` | `VARCHAR(30)` | No | `'SPONSORED_LISTING'`| CHECK `IN ('SPONSORED_LISTING','BANNER_AD','FEATURED_BRANCH')`| Index `(campaign_type, status)`| Ad Format | Placement type |
| `listing_id` | `listingId` | `UUID` | Yes | None | FK -> `vendor_listings(id)` ON DELETE SET NULL | None | Catalog Link | Boosted commercial listing |
| `target_branch_id`| `targetBranchId`| `UUID` | Yes | None | FK -> `vendor_branches(id)` ON DELETE SET NULL | None | Branch Target | Target branch (trigger guarded) |
| `target_category_id`| `targetCategoryId`| `UUID` | Yes | None | FK -> `categories(id)` ON DELETE SET NULL | None | Category Target| Sponsored category placement |
| `daily_budget` | `dailyBudget` | `NUMERIC(12, 2)`| No | None | CHECK `daily_budget > 0` | None | Financial | Daily spend limit cap |
| `total_budget` | `totalBudget` | `NUMERIC(12, 2)`| No | None | CHECK `total_budget >= daily_budget` | None | Financial | Lifetime campaign budget cap |
| `spent_amount` | `spentAmount` | `NUMERIC(12, 2)`| No | `0.00` | CHECK `spent_amount >= 0` | None | Financial | Cumulative spend debit |
| `start_date` | `startDate` | `TIMESTAMPTZ(6)`| No | None | None | Index `(start_date, end_date)` | Scheduling | Campaign launch time |
| `end_date` | `endDate` | `TIMESTAMPTZ(6)`| No | None | CHECK `end_date >= start_date` | None | Scheduling | Campaign conclusion time |
| `status` | `status` | `VARCHAR(30)` | No | `'DRAFT'` | CHECK `IN ('DRAFT','PENDING_REVIEW','ACTIVE','PAUSED','COMPLETED','BUDGET_EXHAUSTED')` | Index on status | Lifecycle | Campaign delivery state |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 20. `ad_spend_ledger`
Aggregated daily impressions, clicks, conversions, and debited spend per campaign.
- **Physical Table**: `ad_spend_ledger` | **Prisma Model**: `AdSpendLedger`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Daily record UUID |
| `campaign_id` | `campaignId` | `UUID` | No | None | FK -> `ad_campaigns(id)` ON DELETE RESTRICT | Composite unique `(campaign_id, event_date)` | Idempotency | Targeted campaign |
| `event_date` | `eventDate` | `DATE` | No | None | Unique constraint with `campaign_id` | Index on campaign | Audit | Aggregated calendar day |
| `impressions_count`| `impressionsCount`| `INTEGER` | No | `0` | CHECK `impressions_count >= 0` | None | Performance | Total ad views delivered |
| `clicks_count` | `clicksCount` | `INTEGER` | No | `0` | CHECK `clicks_count >= 0` | None | Performance | Total ad clicks registered |
| `conversions_count`| `conversionsCount`| `INTEGER` | No | `0` | CHECK `conversions_count >= 0` | None | Performance | Orders/bookings generated |
| `spend_amount` | `spendAmount` | `NUMERIC(12, 2)`| No | `0.00` | CHECK `spend_amount >= 0` | None | Financial | Total monetary debit for day |
| `currency` | `currency` | `CHAR(3)` | No | `'INR'` | None | None | Financial | ISO-4217 currency |
| `ledger_entry_id`| `ledgerEntryId`| `UUID` | Yes | None | FK -> `vendor_ledger_entries(id)` ON DELETE SET NULL | None | Ledger Link | Financial journal entry |
| `created_at` | `createdAt` | `TIMESTAMPTZ(6)` | No | `now()` | None | None | Immutable | Aggregation timestamp |


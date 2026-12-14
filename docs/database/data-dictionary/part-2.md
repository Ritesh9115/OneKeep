# ONE KEEP — Part 2 Detailed Data Dictionary

This document provides the complete, column-by-column data dictionary for all 27 implemented Part 2 tables in the ONE KEEP database.

---

# Domain 8: Cart & Checkout

### 1. `carts`
Active customer shopping carts. Supports both authenticated user carts and anonymous session carts via cart tokens.
- **Physical Table**: `carts` | **Prisma Model**: `Cart`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | Clustered PK b-tree index | Internal ID | Unique cart UUID |
| `user_id` | `userId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | Index on `user_id` | Customer ID | Cart owner (null for guest cart) |
| `cart_token` | `cartToken` | `VARCHAR(64)` | No | None | Unique constraint | Unique index on `cart_token` | Session | Anonymous guest cart cookie token |
| `status` | `status` | `VARCHAR(20)` | No | `'ACTIVE'` | CHECK `status IN ('ACTIVE','MERGED','ABANDONED','CONVERTED')` | Index on `status` | State | Cart lifecycle status |
| `last_activity_at` | `lastActivityAt` | `TIMESTAMPTZ` | Yes | None | None | Index on `last_activity_at` | Operational | Timestamp of customer's most recent interaction; enforces 7-day inactivity expiration window |
| `expires_at` | `expiresAt` | `TIMESTAMPTZ` | No | None | None | Index on `expires_at` for cleanup | Operational | Cart TTL absolute expiration timestamp (30 days from creation) |
| `cart_type` | `cartType` | `VARCHAR(20)` | No | `'PERSONAL'` | CHECK `cart_type IN ('PERSONAL', 'GROUP_CART')` | None | State | Distinguishes personal carts from verified backend group carts |
| `applied_coupon_code` | `appliedCouponCode` | `VARCHAR(50)` | Yes | None | None | None | Promotions | Coupon code currently attached to cart |
| `applied_coupon_campaign_id` | `appliedCouponCampaignId` | `UUID` | Yes | None | FK -> `coupon_campaigns(id)` ON DELETE SET NULL | Index `carts_applied_coupon_campaign_id_idx` | Promotions | Linked active coupon campaign |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Cart creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Cart update timestamp |

---

### 2. `cart_items`
Individual items added into customer carts with server-side price snapshots.
- **Physical Table**: `cart_items` | **Prisma Model**: `CartItem`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Cart line item UUID |
| `cart_id` | `cartId` | `UUID` | No | None | FK -> `carts(id)` ON DELETE CASCADE | Index on `cart_id` | Foreign Key | Parent cart reference |
| `listing_variant_id`| `listingVariantId`| `UUID` | No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | Index on `listing_variant_id` | Foreign Key | Referenced SKU variant |
| `branch_id` | `branchId` | `UUID` | Yes | None | FK -> `vendor_branches(id)` ON DELETE SET NULL | Index on `branch_id` (`idx_cart_items_branch_id`) | Multi-Tenant | Explicit fulfilling branch ID for multi-branch listings |
| `quantity` | `quantity` | `DECIMAL(12, 3)`| No | None | CHECK `quantity > 0` | None | Commercial | Quantity added (supports weighted goods) |
| `added_price` | `addedPrice` | `DECIMAL(12, 2)`| No | None | CHECK `added_price >= 0` | None | Financial | Unit selling price snapshot at addition time |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | ISO-4217 currency code |
| `selected_options` | `selectedOptions` | `JSONB` | Yes | None | None | None | Commercial | Product/variant options selected by customer (e.g. weight, packaging, modifier selections) |
| `notes` | `notes` | `TEXT` | Yes | None | None | None | Operational | Special customer instructions |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Addition timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 3. `checkout_sessions`
Time-locked checkout session locking prices, delivery fees, and inventory reservations with 5–15 minute TTL.
- **Physical Table**: `checkout_sessions` | **Prisma Model**: `CheckoutSession`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Checkout session UUID |
| `session_token` | `sessionToken` | `VARCHAR(64)` | No | None | Unique constraint | Unique index on `session_token` | Security | Opaque checkout token |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE RESTRICT | Index on `user_id` | Customer ID | Checkout purchaser user UUID |
| `cart_id` | `cartId` | `UUID` | Yes | None | FK -> `carts(id)` ON DELETE SET NULL | Index on `cart_id` | Foreign Key | Source cart reference |
| `shipping_address_id`| `shippingAddressId`| `UUID`| Yes | None | FK -> `user_addresses(id)` ON DELETE SET NULL | FK index | Delivery | Destination address reference |
| `billing_address_id` | `billingAddressId` | `UUID`| Yes | None | FK -> `user_addresses(id)` ON DELETE SET NULL | FK index | Billing | Billing address reference |
| `fulfillment_type` | `fulfillmentType` | `VARCHAR(30)` | No | `'DELIVERY'` | CHECK `fulfillment_type IN ('DELIVERY','PICKUP','DINE_IN')` | Index on `fulfillment_type` | Operational | Selected fulfillment method |
| `subtotal_amount` | `subtotalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `subtotal_amount >= 0` | None | Financial | Item subtotal sum before tax/fees |
| `delivery_fee_amount`| `deliveryFeeAmount`| `DECIMAL(12, 2)`| No | `0.00` | CHECK `delivery_fee_amount >= 0` | None | Financial | Apportioned delivery charges |
| `tax_amount` | `taxAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `tax_amount >= 0` | None | Financial | Total calculated tax |
| `packaging_fee_amount` | `packagingFeeAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `packaging_fee_amount >= 0` | None | Financial | Packaging charges |
| `platform_fee_amount` | `platformFeeAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `platform_fee_amount >= 0` | None | Financial | Platform convenience/service fee |
| `discount_amount` | `discountAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `discount_amount >= 0` | None | Financial | Promotion discount deducted |
| `vendor_discount_amount` | `vendorDiscountAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `vendor_discount_amount >= 0` | None | Financial | Vendor-funded discount total |
| `platform_coupon_discount` | `platformCouponDiscount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `platform_coupon_discount >= 0` | None | Financial | ONE KEEP platform-funded coupon subsidy |
| `applied_coupon_campaign_id` | `appliedCouponCampaignId` | `UUID` | Yes | None | FK -> `coupon_campaigns(id)` ON DELETE SET NULL | None | Promotions | Coupon campaign bound to checkout session |
| `applied_coupon_grant_id` | `appliedCouponGrantId` | `UUID` | Yes | None | FK -> `coupon_grants(id)` ON DELETE SET NULL | None | Promotions | Single-use coupon grant bound to session |
| `applied_coupon_code` | `appliedCouponCode` | `VARCHAR(50)` | Yes | None | None | None | Promotions | Coupon code snapshot on session |
| `pricing_breakdown_json` | `pricingBreakdownJson` | `JSONB` | Yes | None | None | None | Financial | Authoritative line/vendor breakdown JSON |
| `total_amount` | `totalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `total_amount >= 0` | None | Financial | Total payable by customer |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | ISO currency code |
| `status` | `status` | `VARCHAR(20)` | No | `'PENDING'` | CHECK `status IN ('PENDING','COMPLETED','EXPIRED','CANCELLED')` | Index on `status` | State | Session state |
| `expires_at` | `expiresAt` | `TIMESTAMPTZ` | No | None | None | Index on `expires_at` | Concurrency | Session expiration timestamp |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Update timestamp |

---

### 4. `checkout_items`
Frozen item snapshots attached to checkout sessions.
- **Physical Table**: `checkout_items` | **Prisma Model**: `CheckoutItem`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Checkout line item UUID |
| `checkout_session_id`| `checkoutSessionId`| `UUID`| No | None | FK -> `checkout_sessions(id)` ON DELETE CASCADE | Index on `checkout_session_id` | Foreign Key | Parent checkout session |
| `listing_variant_id` | `listingVariantId` | `UUID`| No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | Index on `listing_variant_id` | Foreign Key | Listing variant reference |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index on `vendor_id` | Multi-Tenant | Vendor owner |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index on `branch_id` | Multi-Tenant | Physical branch fulfilling item |
| `quantity` | `quantity` | `DECIMAL(12, 3)`| No | None | CHECK `quantity > 0` | None | Commercial | Locked item quantity |
| `unit_price` | `unitPrice` | `DECIMAL(12, 2)`| No | None | CHECK `unit_price >= 0` | None | Financial | Frozen purchase-time unit price |
| `subtotal_amount` | `subtotalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `subtotal_amount >= 0` | None | Financial | `quantity * unit_price` |
| `tax_amount` | `taxAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `tax_amount >= 0` | None | Financial | Applicable item tax |
| `total_amount` | `totalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `total_amount >= 0` | None | Financial | Subtotal + Tax |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | ISO currency |
| `item_title_snapshot`| `itemTitleSnapshot`| `VARCHAR(255)`| No | None | None | None | Snapshot | Product title frozen at checkout |
| `vendor_sku_snapshot`| `vendorSkuSnapshot`| `VARCHAR(100)`| Yes | None | None | None | Snapshot | Vendor SKU frozen at checkout |

---

# Domain 9: Orders & Multi-Vendor Decomposition

### 5. `customer_orders`
Master customer order spanning one or multiple vendors.
- **Physical Table**: `customer_orders` | **Prisma Model**: `CustomerOrder`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Master customer order UUID |
| `order_number` | `orderNumber` | `VARCHAR(64)` | No | None | Unique constraint | Unique index on `order_number` | Reference | User-facing order code (`"ORD-..."`) |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE RESTRICT | Index on `user_id` | Customer ID | Customer purchaser UUID |
| `checkout_session_id`| `checkoutSessionId`| `UUID`| Yes | None | Unique constraint; FK -> `checkout_sessions(id)` | Unique index (Idempotency) | Traceability | Checkout session source |
| `shipping_address_id`| `shippingAddressId`| `UUID`| Yes | None | FK -> `user_addresses(id)` ON DELETE SET NULL | FK index | Delivery | Destination address reference |
| `billing_address_id` | `billingAddressId` | `UUID`| Yes | None | FK -> `user_addresses(id)` ON DELETE SET NULL | FK index | Billing | Billing address reference |
| `shipping_address_snapshot`| `shippingAddressSnapshot`| `JSONB`| No | None | None | None | Snapshot | Frozen shipping address details |
| `billing_address_snapshot` | `billingAddressSnapshot` | `JSONB`| Yes | None | None | None | Snapshot | Frozen billing address details |
| `subtotal_amount` | `subtotalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `subtotal_amount >= 0` | None | Financial | Master items subtotal |
| `delivery_fee_amount`| `deliveryFeeAmount`| `DECIMAL(12, 2)`| No | `0.00` | CHECK `delivery_fee_amount >= 0` | None | Financial | Total delivery fees |
| `tax_amount` | `taxAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `tax_amount >= 0` | None | Financial | Master order taxes |
| `packaging_fee_amount` | `packagingFeeAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `packaging_fee_amount >= 0` | None | Financial | Total packaging fees |
| `platform_fee_amount` | `platformFeeAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `platform_fee_amount >= 0` | None | Financial | Platform fee snapshot |
| `discount_amount` | `discountAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `discount_amount >= 0` | None | Financial | Master order discounts |
| `vendor_discount_amount` | `vendorDiscountAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `vendor_discount_amount >= 0` | None | Financial | Vendor-funded discount snapshot |
| `platform_coupon_discount` | `platformCouponDiscount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `platform_coupon_discount >= 0` | None | Financial | Platform coupon subsidy snapshot |
| `applied_coupon_campaign_id` | `appliedCouponCampaignId` | `UUID` | Yes | None | FK -> `coupon_campaigns(id)` ON DELETE SET NULL | None | Promotions | Redeemed coupon campaign |
| `applied_coupon_grant_id` | `appliedCouponGrantId` | `UUID` | Yes | None | FK -> `coupon_grants(id)` ON DELETE SET NULL | None | Promotions | Redeemed single-use coupon grant |
| `coupon_code_snapshot` | `couponCodeSnapshot` | `VARCHAR(50)` | Yes | None | None | None | Promotions | Coupon code used at purchase time |
| `total_amount` | `totalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `total_amount >= 0` | None | Financial | Grand total payable |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | Currency code |
| `payment_status` | `paymentStatus` | `VARCHAR(30)` | No | `'PENDING'` | CHECK `payment_status IN ('PENDING','AUTHORIZED','PAID','PARTIALLY_PAID','COLLECTION_DUE','PARTIALLY_REFUNDED','REFUND_PENDING','REFUNDED','FAILED')` | Index on `payment_status` | Financial State| High-level payment state |
| `order_status` | `orderStatus` | `VARCHAR(40)` | No | `'PLACED'` | CHECK `order_status IN ('PLACED','CONFIRMED','CONFIRMED_PENDING_POD_PAYMENT','PROCESSING','COMPLETED','CANCELLED','EXPIRED_RESERVATION_REFUND_PENDING')` | Index on `order_status` | Fulfillment | High-level master status |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | Index on `created_at` | Timeline | Order placement time |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification time |

---

### 6. `vendor_orders`
Independent vendor sub-order decomposed by `(vendor_id, branch_id)` with separate fulfillment lifecycle, platform commission, and payout amount.
- **Physical Table**: `vendor_orders` | **Prisma Model**: `VendorOrder`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Vendor sub-order UUID |
| `vendor_order_number`| `vendorOrderNumber`| `VARCHAR(64)`| No | None | Unique constraint | Unique index on order code | Reference | Code (`"ORD-123-V1"`) |
| `customer_order_id`| `customerOrderId`| `UUID` | No | None | FK -> `customer_orders(id)` ON DELETE CASCADE | Index on `customer_order_id` | Foreign Key | Master order link |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index on `vendor_id` | Multi-Tenant | Tenant boundary |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index on `branch_id` | Multi-Tenant | Fulfilling physical branch |
| `subtotal_amount` | `subtotalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `subtotal_amount >= 0` | None | Financial | Subtotal of vendor items |
| `delivery_fee_amount`| `deliveryFeeAmount`| `DECIMAL(12, 2)`| No | `0.00` | CHECK `delivery_fee_amount >= 0` | None | Financial | Apportioned delivery fee |
| `tax_amount` | `taxAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `tax_amount >= 0` | None | Financial | Vendor tax collected |
| `packaging_fee_amount` | `packagingFeeAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `packaging_fee_amount >= 0` | None | Financial | Vendor packaging fee |
| `discount_amount` | `discountAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `discount_amount >= 0` | None | Financial | Vendor discount deducted |
| `vendor_discount_amount` | `vendorDiscountAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `vendor_discount_amount >= 0` | None | Financial | Vendor-funded coupon/offer portion (reduces commission base) |
| `platform_coupon_discount` | `platformCouponDiscount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `platform_coupon_discount >= 0` | None | Financial | Platform-funded coupon portion (netted in settlement, never alters vendor commission base) |
| `total_amount` | `totalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `total_amount >= 0` | None | Financial | Total gross order value |
| `commission_rate` | `commissionRate` | `DECIMAL(5, 4)` | No | `0.1000`| CHECK `commission_rate >= 0` | None | Financial | Platform commission % (e.g. 10%) |
| `commission_amount`| `commissionAmount`| `DECIMAL(12, 2)`| No | `0.00` | CHECK `commission_amount >= 0` | None | Financial | Calculated platform fee |
| `vendor_payout_amount`| `vendorPayoutAmount`| `DECIMAL(12, 2)`| No | None | CHECK `vendor_payout_amount >= 0`| None | Financial | Net payout owed to vendor |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | ISO currency code |
| `fulfillment_status`| `fulfillmentStatus`| `VARCHAR(30)`| No | `'PENDING_ACCEPTANCE'`| CHECK `fulfillment_status IN (...)` | Index on `(vendor_id, fulfillment_status)` | Operational State | Sub-order fulfillment status |
| `payment_status` | `paymentStatus` | `VARCHAR(30)` | No | `'PENDING'` | None | Index on `payment_status` | Financial State | Sub-order payment status (`PENDING`, `COLLECTION_DUE`, `AWAITING_DOORSTEP_QR_PAYMENT`, `PAID`, `CANCELLED`) |
| `accepted_at` | `acceptedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Operational | Vendor acceptance time |
| `cancelled_at` | `cancelledAt` | `TIMESTAMPTZ` | Yes | None | None | None | Operational | Order cancellation time |
| `cancellation_reason`| `cancellationReason`| `TEXT` | Yes | None | None | None | Operational | Reason for cancellation |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | Index on `created_at` | Timeline | Sub-order placement time |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification time |

---

### 7. `order_items`
Individual line items belonging to a vendor sub-order.
- **Physical Table**: `order_items` | **Prisma Model**: `OrderItem`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Order line item UUID |
| `vendor_order_id` | `vendorOrderId` | `UUID` | No | None | FK -> `vendor_orders(id)` ON DELETE CASCADE | Index on `vendor_order_id` | Foreign Key | Sub-order parent reference |
| `listing_variant_id`| `listingVariantId`| `UUID` | No | None | FK -> `listing_variants(id)` ON DELETE RESTRICT | Index on `listing_variant_id` | Foreign Key | Variant reference |
| `quantity` | `quantity` | `DECIMAL(12, 3)`| No | None | CHECK `quantity > 0` | None | Commercial | Ordered quantity |
| `unit_price` | `unitPrice` | `DECIMAL(12, 2)`| No | None | CHECK `unit_price >= 0` | None | Financial | Purchase unit price snapshot |
| `tax_rate` | `taxRate` | `DECIMAL(5, 4)` | No | `0.0000`| CHECK `tax_rate >= 0` | None | Financial | Applicable tax rate |
| `tax_amount` | `taxAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `tax_amount >= 0` | None | Financial | Calculated tax amount |
| `discount_amount` | `discountAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `discount_amount >= 0` | None | Financial | Line item discount |
| `total_amount` | `totalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `total_amount >= 0` | None | Financial | Total line price |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | Currency code |
| `item_title_snapshot`| `itemTitleSnapshot`| `VARCHAR(255)`| No | None | None | None | Snapshot | Frozen product/variant title |
| `vendor_sku_snapshot`| `vendorSkuSnapshot`| `VARCHAR(100)`| Yes | None | None | None | Snapshot | Frozen SKU snapshot |
| `item_status` | `itemStatus` | `VARCHAR(30)` | No | `'PENDING'` | CHECK `item_status IN (...)` | None | Operational | Line status (SUBSTITUTED, etc.) |

---

### 8. `order_status_history`
Immutable chronological audit log of all fulfillment status transitions per vendor order.
- **Physical Table**: `order_status_history` | **Prisma Model**: `OrderStatusHistory`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Status history UUID |
| `vendor_order_id` | `vendorOrderId` | `UUID` | No | None | FK -> `vendor_orders(id)` ON DELETE CASCADE | Index on `(vendor_order_id, created_at)` | Traceability | Sub-order reference |
| `previous_status` | `previousStatus` | `VARCHAR(30)` | Yes | None | None | None | State | Status before transition |
| `new_status` | `newStatus` | `VARCHAR(30)` | No | None | None | None | State | Status after transition |
| `changed_by_user_id`| `changedByUserId`| `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | FK index | Security | User initiating transition |
| `reason` | `reason` | `TEXT` | Yes | None | None | None | Operational | Reason for state change |
| `metadata` | `metadata` | `JSONB` | Yes | None | None | None | Diagnostic | Context payload |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Transition timestamp |

---

### 9. `order_policy_snapshots`
Frozen return, cancellation, and exchange policy rules captured at the exact moment of order placement.
- **Physical Table**: `order_policy_snapshots` | **Prisma Model**: `OrderPolicySnapshot`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Snapshot UUID |
| `vendor_order_id` | `vendorOrderId` | `UUID` | No | None | Unique constraint; FK -> `vendor_orders(id)` | Unique index | Traceability | Sub-order reference (1-to-1) |
| `return_window_days`| `returnWindowDays`| `INTEGER` | No | `7` | CHECK `return_window_days >= 0` | None | Legal | Allowed days to request return |
| `cancellation_window_minutes`| `cancellationWindowMinutes`| `INTEGER` | No | `15` | CHECK `cancellation_window_minutes >= 0`| None | Legal | Free cancellation window |
| `policy_text_snapshot`| `policyTextSnapshot`| `TEXT` | No | None | None | None | Legal | Full frozen terms and policy text |
| `policy_version` | `policyVersion` | `VARCHAR(50)` | No | None | None | None | Reference | Policy revision tag (`"v1.0"`) |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |

---

# Domain 10: Payments & Allocations

### 10. `payment_intents`
Payment gateway authorization and capture attempts.
- **Physical Table**: `payment_intents` | **Prisma Model**: `PaymentIntent`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Intent UUID |
| `customer_order_id`| `customerOrderId`| `UUID` | No | None | FK -> `customer_orders(id)` ON DELETE RESTRICT | Index on `customer_order_id` | Traceability | Master order link |
| `vendor_order_id` | `vendorOrderId` | `UUID` | Yes | None | FK -> `vendor_orders(id)` ON DELETE SET NULL | Index on `vendor_order_id` | Multi-Tenant | Sub-order link for individual suborder collection |
| `gateway_provider` | `gatewayProvider` | `VARCHAR(30)` | No | None | None | Index on provider | Integration | Provider (`"RAZORPAY"`, `"STRIPE"`) |
| `gateway_order_id` | `gatewayOrderId` | `VARCHAR(100)`| Yes | None | None | Index on gateway order ID | Traceability | Gateway order ID |
| `cashfree_order_id`| `cashfreeOrderId`| `VARCHAR(100)`| Yes | None | None | Index on cashfree order ID | Traceability | Cashfree PG Order ID (`cf_...`) |
| `cashfree_payment_id`| `cashfreePaymentId`| `VARCHAR(100)`| Yes | None | None | None | Traceability | Cashfree Payment ID (`cf_pay_...`) |
| `cashfree_payment_session_id`| `cashfreePaymentSessionId`| `VARCHAR(255)`| Yes | None | None | None | Integration | Cashfree Checkout Session ID |
| `gateway_transaction_id`| `gatewayTransactionId`| `VARCHAR(100)`| Yes | None | None | Index on transaction ID | Traceability | Gateway charge/payment ID |
| `idempotency_key` | `idempotencyKey` | `VARCHAR(100)`| No | None | Unique constraint | Unique index on idempotency key | Security | Client retry deduplication |
| `amount` | `amount` | `DECIMAL(12, 2)`| No | None | CHECK `amount > 0` | None | Financial | Payable amount |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | Currency code |
| `status` | `status` | `VARCHAR(30)` | No | `'CREATED'` | CHECK `status IN (...)` | Index on `status` | State | Status (`"SUCCEEDED"`, etc.) |
| `payment_method_type`| `paymentMethodType`| `VARCHAR(30)`| Yes | None | None | None | Financial | Method (`"UPI"`, `"CARD"`) |
| `captured_at` | `capturedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Financial | Gateway capture timestamp |
| `failure_reason` | `failureReason` | `TEXT` | Yes | None | None | None | Diagnostic | Failure message |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 11. `webhook_events`
Idempotent inbox for incoming payment gateway webhook notifications.
- **Physical Table**: `webhook_events` | **Prisma Model**: `WebhookEvent`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Webhook record UUID |
| `gateway_provider` | `gatewayProvider` | `VARCHAR(30)` | No | None | Unique constraint `(gateway_provider, event_id)` | Deduplication index | Integration | Provider name |
| `event_id` | `eventId` | `VARCHAR(100)`| No | None | Part of unique pair | Deduplication index | Integration | Gateway event ID |
| `event_type` | `eventType` | `VARCHAR(100)`| No | None | None | Index on `event_type` | Dispatch | Event (`"payment.captured"`) |
| `payload_json` | `payloadJson` | `JSONB` | No | None | None | None | Diagnostic | Raw gateway webhook payload |
| `status` | `status` | `VARCHAR(20)` | No | `'RECEIVED'`| CHECK `status IN ('RECEIVED','PROCESSED','FAILED','IGNORED')`| Index on `status` | Processing | Processing status |
| `processing_error` | `processingError` | `TEXT` | Yes | None | None | None | Diagnostic | Error details if failed |
| `received_at` | `receivedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Ingestion time |
| `processed_at` | `processedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Auditable | Processing completion time |

---

### 12. `payment_allocations`
Apportionment of master customer payment captures across child vendor sub-orders.
- **Physical Table**: `payment_allocations` | **Prisma Model**: `PaymentAllocation`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Allocation UUID |
| `payment_intent_id`| `paymentIntentId`| `UUID` | No | None | FK -> `payment_intents(id)`; Unique with vendor order | Composite unique index | Traceability | Captured payment intent |
| `vendor_order_id` | `vendorOrderId` | `UUID` | No | None | FK -> `vendor_orders(id)`; Unique with intent | Composite unique index | Multi-Tenant | Child vendor order |
| `allocated_amount` | `allocatedAmount` | `DECIMAL(12, 2)`| No | None | CHECK `allocated_amount >= 0` | None | Financial | Apportioned gross sum |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | Currency code |
| `split_status` | `splitStatus` | `VARCHAR(30)` | Yes | `'PENDING'` | None | Index on `split_status` | Operational | Easy Split status (`"PENDING"`, `"SPLIT_CREATED"`, `"ADJUSTED_REFUND"`) |
| `cashfree_split_id`| `cashfreeSplitId`| `VARCHAR(100)`| Yes | None | None | None | Integration | Cashfree Split ID (`cf_split_...`) |
| `settlement_status`| `settlementStatus`| `VARCHAR(30)`| Yes | `'UNSETTLED'`| None | Index on `settlement_status` | Financial | Merchant payout state (`"UNSETTLED"`, `"SETTLED"`, `"REFUND_DEDUCTED"`) |
| `settled_at` | `settledAt` | `TIMESTAMPTZ` | Yes | None | None | None | Financial | Timestamp when payout was cleared |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |

---

### 12b. `doorstep_pod_qrs`
Unique, fixed-amount, single-use dynamic UPI QR codes generated per vendor suborder at customer doorstep for Digital POD.
- **Physical Table**: `doorstep_pod_qrs` | **Prisma Model**: `DoorstepPodQr`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | QR record UUID |
| `vendor_order_id` | `vendorOrderId` | `UUID` | No | None | FK -> `vendor_orders(id)` ON DELETE RESTRICT | Composite index `(vendor_order_id, status)` | Multi-Tenant | Exact vendor suborder mapped to QR |
| `customer_order_id`| `customerOrderId`| `UUID` | No | None | FK -> `customer_orders(id)` ON DELETE RESTRICT | Index on `customer_order_id` | Traceability | Parent customer order |
| `payment_intent_id`| `paymentIntentId`| `UUID` | Yes | None | FK -> `payment_intents(id)` ON DELETE SET NULL | FK index | Traceability | Suborder payment intent attempt |
| `qr_code_id` | `qrCodeId` | `VARCHAR(100)`| No | None | Unique constraint | Unique index on QR code ID | Security | Provider/internal dynamic QR identifier |
| `qr_payload` | `qrPayload` | `TEXT` | No | None | None | None | Operational | Standard NPCI UPI URI string (`upi://pay?...`) |
| `amount` | `amount` | `DECIMAL(12, 2)`| No | None | CHECK `amount > 0` | None | Financial | Exact fixed suborder payable amount |
| `currency` | `currency` | `CHAR(3)` | No | `'INR'` | None | None | Financial | ISO currency code |
| `status` | `status` | `VARCHAR(30)` | No | `'ACTIVE'` | CHECK `status IN ('ACTIVE','PAID','EXPIRED','INVALIDATED')` | Index on status | Operational | Single-use QR lifecycle state |
| `gateway_provider` | `gatewayProvider` | `VARCHAR(50)` | No | `'RAZORPAY'` | None | None | Integration | Gateway adapter provider |
| `gateway_transaction_id` | `gatewayTransactionId` | `VARCHAR(100)` | Yes | None | None | None | Traceability | Gateway captured transaction ID |
| `cashfree_order_id`      | `cashfreeOrderId`      | `VARCHAR(100)` | Yes | None | None | None | Integration | Cashfree PG Order ID |
| `expires_at` | `expiresAt` | `TIMESTAMPTZ` | No | None | None | Index on `expires_at` for doorstep TTL | Operational | 15-minute doorstep expiration |
| `paid_at` | `paidAt` | `TIMESTAMPTZ` | Yes | None | None | None | Financial | Provider capture confirmation timestamp |
| `invalidated_at` | `invalidatedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Operational | QR invalidation/replacement timestamp |
| `invalidation_reason` | `invalidationReason` | `TEXT` | Yes | None | None | None | Audit | Reason for invalidation |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

# Domain 11: Refunds, Cancellations & Returns

### 13. `refunds`
Full or partial customer refunds against vendor orders with idempotency and balance enforcement.
- **Physical Table**: `refunds` | **Prisma Model**: `Refund`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Refund UUID |
| `refund_number` | `refundNumber` | `VARCHAR(64)` | No | None | Unique constraint | Unique index on code | Reference | Code (`"REF-..."`) |
| `vendor_order_id` | `vendorOrderId` | `UUID` | No | None | FK -> `vendor_orders(id)` ON DELETE RESTRICT | Index on `vendor_order_id` | Multi-Tenant | Sub-order reference |
| `payment_intent_id`| `paymentIntentId`| `UUID` | No | None | FK -> `payment_intents(id)` ON DELETE RESTRICT | Index on `payment_intent_id` | Financial | Source payment capture |
| `amount` | `amount` | `DECIMAL(12, 2)`| No | None | CHECK `amount > 0` | None | Financial | Refunded amount |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | Currency code |
| `reason` | `reason` | `TEXT` | No | None | None | None | Operational | Refund reason |
| `status` | `status` | `VARCHAR(30)` | No | `'INITIATED'`| CHECK `status IN ('INITIATED','COMPLETED','FAILED')`| Index on `status` | State | Gateway refund status |
| `idempotency_key` | `idempotencyKey` | `VARCHAR(100)`| No | None | Unique constraint | Unique index for retry safety | Security | Client idempotency key |
| `gateway_refund_id`| `gatewayRefundId`| `VARCHAR(100)`| Yes | None | None | Index on gateway refund ID | Integration | Provider refund reference |
| `cashfree_refund_id`| `cashfreeRefundId`| `VARCHAR(100)`| Yes | None | None | Index on cashfree refund ID | Integration | Cashfree Refund Reference (`cf_ref_...`) |
| `initiated_by_user_id`|`initiatedByUserId`|`UUID`| Yes | None | FK -> `users(id)` ON DELETE SET NULL | FK index | Security | Staff or customer UUID |
| `processed_at` | `processedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Financial | Disbursal timestamp |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 14. `refund_items`
Line item breakdown for item-specific partial refunds.
- **Physical Table**: `refund_items` | **Prisma Model**: `RefundItem`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Refund item UUID |
| `refund_id` | `refundId` | `UUID` | No | None | FK -> `refunds(id)` ON DELETE CASCADE | Index on `refund_id` | Foreign Key | Parent refund |
| `order_item_id` | `orderItemId` | `UUID` | No | None | FK -> `order_items(id)` ON DELETE RESTRICT | Index on `order_item_id` | Foreign Key | Target order item |
| `quantity` | `quantity` | `DECIMAL(12, 3)`| No | None | CHECK `quantity > 0` | None | Commercial | Refunded quantity |
| `refund_amount` | `refundAmount` | `DECIMAL(12, 2)`| No | None | CHECK `refund_amount >= 0` | None | Financial | Refund amount for item |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |

---

### 15. `return_requests`
Customer return and exchange requests filed within the policy window.
- **Physical Table**: `return_requests` | **Prisma Model**: `ReturnRequest`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Return request UUID |
| `return_number` | `returnNumber` | `VARCHAR(64)` | No | None | Unique constraint | Unique index on code | Reference | Code (`"RET-..."`) |
| `vendor_order_id` | `vendorOrderId` | `UUID` | No | None | FK -> `vendor_orders(id)` ON DELETE RESTRICT | Index on `vendor_order_id` | Multi-Tenant | Parent vendor order |
| `user_id` | `userId` | `UUID` | No | None | FK -> `users(id)` ON DELETE RESTRICT | Index on `user_id` | Customer ID | Customer filing return |
| `request_type` | `requestType` | `VARCHAR(20)` | No | `'RETURN'` | CHECK `request_type IN ('RETURN','EXCHANGE')` | None | Operational | Return vs Exchange |
| `status` | `status` | `VARCHAR(30)` | No | `'REQUESTED'`| CHECK `status IN (...)` | Index on `status` | State | Status of return flow |
| `customer_reason` | `customerReason` | `TEXT` | No | None | None | None | Operational | Customer explanation |
| `admin_notes` | `adminNotes` | `TEXT` | Yes | None | None | None | Operational | Staff assessment notes |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Submission timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 16. `return_items`
Individual line items requested for return/exchange with reason code and condition report.
- **Physical Table**: `return_items` | **Prisma Model**: `ReturnItem`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Return item UUID |
| `return_request_id`| `returnRequestId`| `UUID` | No | None | FK -> `return_requests(id)` ON DELETE CASCADE | Index on `return_request_id` | Foreign Key | Parent return request |
| `order_item_id` | `orderItemId` | `UUID` | No | None | FK -> `order_items(id)` ON DELETE RESTRICT | Index on `order_item_id` | Foreign Key | Target order line |
| `quantity` | `quantity` | `DECIMAL(12, 3)`| No | None | CHECK `quantity > 0` | None | Commercial | Return quantity |
| `reason_code` | `reasonCode` | `VARCHAR(50)` | No | None | None | None | Classification | Reason (`"DEFECTIVE"`) |
| `condition_report` | `conditionReport` | `TEXT` | Yes | None | None | None | Inspection | Condition notes |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |

---

# Domain 12: Grocery Substitutions

### 17. `grocery_substitutions`
Out-of-stock grocery replacement proposals with automatic approval (Rule DEC-08) and customer approval state machine.
- **Physical Table**: `grocery_substitutions` | **Prisma Model**: `GrocerySubstitution`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Substitution UUID |
| `order_item_id` | `orderItemId` | `UUID` | No | None | FK -> `order_items(id)` ON DELETE RESTRICT | Index on `order_item_id` | Traceability | Original order item |
| `original_variant_id`| `originalVariantId`| `UUID` | No | None | FK -> `listing_variants(id)` | FK index | Catalog | Ordered variant SKU |
| `proposed_variant_id`| `proposedVariantId`| `UUID` | No | None | FK -> `listing_variants(id)` | FK index | Catalog | Proposed replacement SKU |
| `original_unit_price`| `originalUnitPrice`| `DECIMAL(12, 2)`| No | None | CHECK `original_unit_price >= 0` | None | Financial | Original price snapshot |
| `proposed_unit_price`| `proposedUnitPrice`| `DECIMAL(12, 2)`| No | None | CHECK `proposed_unit_price >= 0` | None | Financial | Proposed price snapshot |
| `price_difference` | `priceDifference` | `DECIMAL(12, 2)`| No | None | None | None | Financial | `proposed - original` |
| `status` | `status` | `VARCHAR(30)` | No | `'PENDING_APPROVAL'`| CHECK `status IN ('AUTO_APPROVED','PENDING_APPROVAL','ACCEPTED','REJECTED')` | Index on `status` | State | Approval status |
| `auto_approved_reason`| `autoApprovedReason`| `TEXT` | Yes | None | None | None | Audit | DEC-08 justification |
| `customer_decision_at`| `customerDecisionAt`| `TIMESTAMPTZ`| Yes | None | None | None | Audit | Decision timestamp |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Proposal timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

# Domain 13: Fulfilment & 3PL Delivery (MOD-08)

### 18. `shipments`
Physical packages prepared by vendor branches for dispatch.
- **Physical Table**: `shipments` | **Prisma Model**: `Shipment`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Shipment UUID |
| `shipment_number` | `shipmentNumber` | `VARCHAR(50)` | No | None | Unique constraint | Unique index on code | Reference | Code (`"SHP-..."`) |
| `vendor_order_id` | `vendorOrderId` | `UUID` | No | None | FK -> `vendor_orders(id)` ON DELETE RESTRICT | Index on `vendor_order_id` | Multi-Tenant | Parent vendor order |
| `carrier_code` | `carrierCode` | `VARCHAR(50)` | Yes | `'WYNKIE_FLEET'` | None | Index on `carrier_code` | Logistics | Carrier identifier (`"SHADOWFAX"`, `"DUNZO"`, `"SHIPROCKET"`, `"WYNKIE_FLEET"`) |
| `tracking_number` | `trackingNumber` | `VARCHAR(100)` | Yes | None | Unique constraint | Unique index on `tracking_number` | Public Reference | Waybill / AWB code |
| `label_url` | `labelUrl` | `TEXT` | Yes | None | None | None | Media | Carrier shipping label PDF URL |
| `external_shipment_id` | `externalShipmentId` | `VARCHAR(100)` | Yes | None | None | None | Integration | Carrier external reference ID |
| `status` | `status` | `VARCHAR(30)` | No | `'PREPARED'` | None | Index on `status` | State | Status (`"PREPARED"`, `"IN_TRANSIT"`, `"DELIVERED"`) |
| `package_weight_kg`| `packageWeightKg`| `DECIMAL(6, 3)` | Yes | None | None | None | Logistics | Package weight in kg |
| `dimensions_length_cm` | `dimensionsLengthCm` | `DECIMAL(6, 2)` | Yes | None | None | None | Logistics | Length in cm |
| `dimensions_width_cm` | `dimensionsWidthCm` | `DECIMAL(6, 2)` | Yes | None | None | None | Logistics | Width in cm |
| `dimensions_height_cm` | `dimensionsHeightCm` | `DECIMAL(6, 2)` | Yes | None | None | None | Logistics | Height in cm |
| `parcel_metadata` | `parcelMetadata` | `JSONB` | Yes | None | None | None | Logistics | Carrier parcel details |
| `dispatched_at` | `dispatchedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Logistics | Dispatch time |
| `picked_up_at` | `pickedUpAt` | `TIMESTAMPTZ` | Yes | None | None | None | Logistics | Pickup time |
| `delivered_at` | `deliveredAt` | `TIMESTAMPTZ` | Yes | None | None | None | Logistics | Delivery time |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 19. `delivery_tasks`
3rd-party logistics (3PL) on-demand dispatch tasks, pickups, and drop-offs.
- **Physical Table**: `delivery_tasks` | **Prisma Model**: `DeliveryTask`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Task UUID |
| `task_number` | `taskNumber` | `VARCHAR(50)` | No | None | Unique constraint | Unique index on task number | Reference | Code (`"TSK-..."`) |
| `shipment_id` | `shipmentId` | `UUID` | No | None | FK -> `shipments(id)` ON DELETE RESTRICT | Index on `shipment_id` | Foreign Key | Associated shipment |
| `branch_id` | `branchId` | `UUID` | No | None | FK -> `vendor_branches(id)` ON DELETE RESTRICT | Index on `branch_id` | Multi-Tenant | Origin pickup branch |
| `vendor_order_id` | `vendorOrderId` | `UUID` | Yes | None | FK -> `vendor_orders(id)` ON DELETE RESTRICT | Index on `vendor_order_id` | Multi-Tenant | Associated vendor order |
| `provider_name` | `providerName` | `VARCHAR(50)` | No | `'WYNKIE_FLEET'` | None | Index on provider | Integration | Partner (`"WYNKIE_FLEET"`, `"SHADOWFAX"`, `"DUNZO"`) |
| `provider_task_id`| `providerTaskId`| `VARCHAR(100)`| Yes | None | None | Index on 3PL task ID | Integration | 3PL external ID |
| `task_status` | `taskStatus` | `VARCHAR(50)` | No | `'ASSIGNED'` | State machine validated (`chk_dt_status`) | Index on `task_status` | State | Task state (`"ASSIGNED"`, `"ACCEPTED"`, `"AT_PICKUP"`, `"PICKED_UP"`, `"OUT_FOR_DELIVERY"`, `"HANDOVER_VERIFIED_PAYMENT_PENDING"`, `"DELIVERED"`) |
| `delivery_type` | `deliveryType` | `VARCHAR(20)` | No | `'STANDARD'` | None | None | Operational | Delivery SLA (`"STANDARD"`, `"EXPRESS"`) |
| `assigned_rider_id` | `assignedRiderId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | Index on `assigned_rider_id` | Operations | Assigned platform rider |
| `driver_name` | `driverName` | `VARCHAR(100)` | Yes | None | None | None | Operational | Rider display name |
| `driver_phone` | `driverPhone` | `VARCHAR(20)` | Yes | None | None | None | Sensitive | Rider contact phone (stripped from public DTO) |
| `tracking_url` | `trackingUrl` | `TEXT` | Yes | None | None | None | Integration | Live 3PL tracking URL |
| `pickup_address_snapshot`| `pickupAddressSnapshot`| `JSONB`| No | None | None | None | Logistics | Frozen vendor branch address |
| `drop_address_snapshot` | `dropAddressSnapshot` | `JSONB`| No | None | None | None | Logistics | Frozen customer delivery address |
| `delivery_fee_charged` | `deliveryFeeCharged` | `DECIMAL(12, 2)`| No | `0.00` | None | None | Financial | Fee billed |
| `estimated_delivery_at` | `estimatedDeliveryAt` | `TIMESTAMPTZ` | Yes | None | None | None | SLA | Target arrival time |
| `picked_up_at` | `pickedUpAt` | `TIMESTAMPTZ` | Yes | None | None | None | Logistics | Physical pickup timestamp |
| `delivered_at` | `deliveredAt` | `TIMESTAMPTZ` | Yes | None | None | None | Logistics | Physical delivery timestamp |
| `otp_hash` | `otpHash` | `VARCHAR(128)` | Yes | None | None | None | Cryptographic | HMAC-SHA256 hex hash of 6-digit delivery OTP |
| `otp_expires_at` | `otpExpiresAt` | `TIMESTAMPTZ` | Yes | None | None | None | Security | OTP validity expiration |
| `is_otp_verified` | `isOtpVerified` | `BOOLEAN` | No | `false` | None | None | Security | Handover verification flag |
| `otp_verified_at` | `otpVerifiedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Security | Verification timestamp |
| `otp_attempts` | `otpAttempts` | `INTEGER` | No | `0` | None | None | Rate Limiting | Failed verification attempt count |
| `pickup_latitude` | `pickupLatitude` | `DECIMAL(10, 7)` | Yes | None | None | None | Geospatial | Branch latitude |
| `pickup_longitude` | `pickupLongitude` | `DECIMAL(10, 7)` | Yes | None | None | None | Geospatial | Branch longitude |
| `delivery_latitude` | `deliveryLatitude` | `DECIMAL(10, 7)` | Yes | None | None | None | Geospatial | Last recorded delivery latitude |
| `delivery_longitude` | `deliveryLongitude` | `DECIMAL(10, 7)` | Yes | None | None | None | Geospatial | Last recorded delivery longitude |
| `gps_accuracy_meters` | `gpsAccuracyMeters` | `DECIMAL(6, 2)` | Yes | None | None | None | Geospatial | GPS reading accuracy |
| `gps_captured_at` | `gpsCapturedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Audit | GPS timestamp |
| `failure_reason` | `failureReason` | `TEXT` | Yes | None | None | None | Operations | Delivery failure note |
| `exception_details` | `exceptionDetails` | `JSONB` | Yes | None | None | None | Operations | Delivery incident metadata |
| `reassignment_count` | `reassignmentCount` | `INTEGER` | No | `0` | None | None | Audit | Number of rider reassignments |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 20. `delivery_tracking_events`
Real-time GPS coordinates and milestone tracking events streamed from 3PL delivery partners.
- **Physical Table**: `delivery_tracking_events` | **Prisma Model**: `DeliveryTrackingEvent`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Event UUID |
| `delivery_task_id` | `deliveryTaskId` | `UUID` | No | None | FK -> `delivery_tasks(id)` ON DELETE CASCADE | Index on `delivery_task_id` | Foreign Key | Parent delivery task |
| `provider_event_id`| `providerEventId`| `VARCHAR(100)`| Yes | None | Unique with task | Deduplication unique `(delivery_task_id, provider_event_id)` | Integration | Provider event identifier |
| `event_type` | `eventType` | `VARCHAR(50)` | No | None | None | None | Tracking | Event (`"PICKED_UP"`, `"OUT_FOR_DELIVERY"`) |
| `status` | `status` | `VARCHAR(50)` | No | None | None | Index on `(delivery_task_id, status)` | State | Status (`"IN_TRANSIT"`) |
| `latitude` | `latitude` | `DECIMAL(10, 7)`| Yes | None | None | None | Geospatial | Rider latitude coordinate |
| `longitude` | `longitude` | `DECIMAL(10, 7)`| Yes | None | None | None | Geospatial | Rider longitude coordinate |
| `accuracy_meters` | `accuracyMeters` | `DECIMAL(6, 2)` | Yes | None | None | None | Geospatial | GPS accuracy in meters |
| `description` | `description` | `TEXT` | Yes | None | None | None | Status | Milestone description |
| `metadata` | `metadata` | `JSONB` | Yes | None | None | None | Audit | Raw provider payload |
| `event_timestamp` | `eventTimestamp` | `TIMESTAMPTZ` | No | `now()` | None | Index on `(delivery_task_id, event_timestamp)` | Timeline | Milestone timestamp |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Timeline | Record timestamp |

---

### 21. `delivery_fee_rules`
Distance-based delivery fee computation rules configured per branch or platform-wide.
- **Physical Table**: `delivery_fee_rules` | **Prisma Model**: `DeliveryFeeRule`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Rule UUID |
| `vendor_id` | `vendorId` | `UUID` | Yes | None | FK -> `vendors(id)` ON DELETE CASCADE | Index on `(vendor_id, branch_id, is_active)` | Multi-Tenant | Optional vendor scope |
| `branch_id` | `branchId` | `UUID` | Yes | None | FK -> `vendor_branches(id)` ON DELETE CASCADE | Index on `branch_id` | Multi-Tenant | Optional branch scope |
| `delivery_type` | `deliveryType` | `VARCHAR(20)` | No | `'STANDARD'` | None | Index on `(delivery_type, is_active)` | Operations | Service tier (`"STANDARD"`, `"EXPRESS"`) |
| `min_distance_km`| `minDistanceKm`| `DECIMAL(6, 2)` | No | `0.00` | CHECK `min_distance_km >= 0` | None | Range | Minimum distance threshold |
| `max_distance_km`| `maxDistanceKm`| `DECIMAL(6, 2)` | No | None | CHECK `max_distance_km > min_distance_km` | None | Range | Maximum distance threshold |
| `base_fee_amount`| `baseFeeAmount`| `DECIMAL(12, 2)`| No | None | CHECK `base_fee_amount >= 0` | None | Financial | Minimum base delivery fee |
| `per_km_fee_amount`| `perKmFeeAmount`| `DECIMAL(12, 2)`| No | `0.00` | CHECK `per_km_fee_amount >= 0` | None | Financial | Extra rate per km beyond min distance |
| `free_delivery_threshold_amount`| `freeDeliveryThresholdAmount`| `DECIMAL(12, 2)`| Yes | None | CHECK `free_delivery_threshold_amount > 0` | None | Financial | Cart subtotal for free delivery |
| `surge_multiplier` | `surgeMultiplier` | `DECIMAL(4, 2)` | No | `1.00` | None | None | Financial | Surge multiplier (e.g. 1.20) |
| `effective_from` | `effectiveFrom` | `TIMESTAMPTZ` | Yes | None | None | None | Temporal | Rule validity start |
| `effective_until` | `effectiveUntil` | `TIMESTAMPTZ` | Yes | None | None | None | Temporal | Rule validity expiration |
| `created_by_user_id` | `createdByUserId` | `UUID` | Yes | None | FK -> `users(id)` ON DELETE SET NULL | None | Audit | Admin user who created rule |
| `is_active` | `isActive` | `BOOLEAN` | No | `true` | None | Index on `is_active` | Operational | Active flag |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

# Domain 14: Invoicing & Taxes

### 22. `invoices`
Tax invoices generated for fulfilled vendor orders.
- **Physical Table**: `invoices` | **Prisma Model**: `Invoice`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Invoice UUID |
| `invoice_number` | `invoiceNumber` | `VARCHAR(64)` | No | None | Unique constraint | Unique index on invoice code | Legal | GST Invoice Number (`"INV-..."`) |
| `vendor_order_id` | `vendorOrderId` | `UUID` | No | None | FK -> `vendor_orders(id)` ON DELETE RESTRICT | Index on `vendor_order_id` | Multi-Tenant | Fulfilled order reference |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index on `vendor_id` | Multi-Tenant | Seller vendor tenant |
| `subtotal_amount` | `subtotalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `subtotal_amount >= 0` | None | Financial | Pre-tax invoice subtotal |
| `tax_amount` | `taxAmount` | `DECIMAL(12, 2)`| No | None | CHECK `tax_amount >= 0` | None | Financial | Total tax assessed |
| `total_amount` | `totalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `total_amount >= 0` | None | Financial | Total invoice value |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | Currency code |
| `status` | `status` | `VARCHAR(20)` | No | `'ISSUED'` | CHECK `status IN ('ISSUED','VOID','PAID')` | Index on `status` | State | Invoice status |
| `issued_at` | `issuedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Legal | Date of invoice issue |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |

---

### 23. `invoice_lines`
Individual line item breakdown on tax invoice with CGST, SGST, and IGST tax values.
- **Physical Table**: `invoice_lines` | **Prisma Model**: `InvoiceLine`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Invoice line UUID |
| `invoice_id` | `invoiceId` | `UUID` | No | None | FK -> `invoices(id)` ON DELETE CASCADE | Index on `invoice_id` | Foreign Key | Parent invoice |
| `order_item_id` | `orderItemId` | `UUID` | No | None | FK -> `order_items(id)` ON DELETE RESTRICT | Index on `order_item_id` | Foreign Key | Source order item |
| `quantity` | `quantity` | `DECIMAL(12, 3)`| No | None | CHECK `quantity > 0` | None | Commercial | Invoiced quantity |
| `unit_price` | `unitPrice` | `DECIMAL(12, 2)`| No | None | CHECK `unit_price >= 0` | None | Financial | Pre-tax unit price |
| `cgst_amount` | `cgstAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `cgst_amount >= 0` | None | Tax | Central GST amount |
| `sgst_amount` | `sgstAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `sgst_amount >= 0` | None | Tax | State GST amount |
| `igst_amount` | `igstAmount` | `DECIMAL(12, 2)`| No | `0.00` | CHECK `igst_amount >= 0` | None | Tax | Integrated GST amount |
| `total_amount` | `totalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `total_amount >= 0` | None | Financial | Total line price |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |

---

# Domain 15: Financial Ledger, Payouts & Settlement

### 24. `vendor_ledger_entries`
Immutable double-entry financial journal tracking all vendor debits, credits, platform commissions, clawbacks, and clearing.
- **Physical Table**: `vendor_ledger_entries` | **Prisma Model**: `VendorLedgerEntry`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Ledger entry UUID |
| `journal_batch_id` | `journalBatchId` | `UUID` | No | None | None | Index on `journal_batch_id` (Balanced equation) | Financial Audit | Batch UUID linking balanced entries |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index on `(vendor_id, account_type)` | Multi-Tenant | Tenant ledger owner |
| `vendor_order_id` | `vendorOrderId` | `UUID` | Yes | None | FK -> `vendor_orders(id)` ON DELETE SET NULL | Index on `vendor_order_id` | Traceability | Sub-order reference |
| `account_type` | `accountType` | `VARCHAR(40)` | No | None | CHECK `account_type IN (...)` | Filter index | Financial Class | Account type (`"LIABILITY_VENDOR_PAYABLE"`) |
| `entry_type` | `entryType` | `VARCHAR(10)` | No | None | CHECK `entry_type IN ('DEBIT','CREDIT')` | None | Accounting | Double-entry type |
| `amount` | `amount` | `DECIMAL(12, 2)`| No | None | CHECK `amount > 0` | None | Financial | Positive entry amount |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | ISO currency code |
| `description` | `description` | `TEXT` | No | None | None | None | Audit | Journal entry narrative |
| `reference_type` | `referenceType` | `VARCHAR(40)` | No | None | Composite unique with reference ID | Idempotency | Transaction type (`"ORDER_PAYMENT"`) |
| `reference_id` | `referenceId` | `VARCHAR(100)`| Yes | None | Part of idempotency key | Idempotency | Reference ID (`"vo-123"`) |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | Index on `created_at` | Immutable | Journal posting timestamp |

---

### 25. `vendor_payout_accounts`
Verified bank accounts and UPI IDs configured for vendor settlement disbursements.
- **Physical Table**: `vendor_payout_accounts` | **Prisma Model**: `VendorPayoutAccount`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Account UUID |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE CASCADE | Index on `vendor_id` | Multi-Tenant | Vendor owner |
| `account_holder_name`| `accountHolderName`| `VARCHAR(150)`| No | None | None | None | Financial | Legal beneficiary name |
| `bank_name` | `bankName` | `VARCHAR(100)`| No | None | None | None | Financial | Bank name |
| `account_number_encrypted`| `accountNumberEncrypted`| `VARCHAR(255)`| No | None | None | None | PII / Cipher | AES-256 encrypted account number |
| `account_number_masked`| `accountNumberMasked`| `VARCHAR(30)` | No | None | None | None | Display | Masked number (`"XXXX1234"`) |
| `ifsc_code` | `ifscCode` | `VARCHAR(20)` | No | None | None | None | Financial | Bank IFSC code |
| `upi_id` | `upiId` | `VARCHAR(100)`| Yes | None | None | None | Financial | Vendor VPA / UPI ID |
| `is_primary` | `isPrimary` | `BOOLEAN` | No | `true` | None | None | Operational | Primary disbursement account |
| `verification_status`| `verificationStatus`| `VARCHAR(30)` | No | `'PENDING'` | CHECK `verification_status IN ('PENDING','VERIFIED','REJECTED')` | Index on `verification_status` | Compliance | Penny-drop verification state |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Creation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 26. `settlement_batches`
Periodic settlement runs aggregating net earnings across vendors for payout execution.
- **Physical Table**: `settlement_batches` | **Prisma Model**: `SettlementBatch`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Settlement batch UUID |
| `batch_number` | `batchNumber` | `VARCHAR(50)` | No | None | Unique constraint | Unique index on batch code | Reference | Code (`"SETTLE-..."`) |
| `start_date` | `startDate` | `TIMESTAMPTZ` | No | None | None | None | Financial Period| Aggregation start window |
| `end_date` | `endDate` | `TIMESTAMPTZ` | No | None | None | None | Financial Period| Aggregation end window |
| `total_amount` | `totalAmount` | `DECIMAL(12, 2)`| No | None | CHECK `total_amount >= 0` | None | Financial | Gross batch settlement value |
| `total_orders_count`| `totalOrdersCount`| `INTEGER` | No | `0` | CHECK `total_orders_count >= 0` | None | Metric | Total orders settled |
| `status` | `status` | `VARCHAR(30)` | No | `'OPEN'` | CHECK `status IN ('OPEN','PROCESSING','SETTLED','FAILED')` | Index on `status` | State | Batch processing state |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Generation timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

### 27. `payout_requests`
Individual bank transfer and payout disbursement requests generated per vendor.
- **Physical Table**: `payout_requests` | **Prisma Model**: `PayoutRequest`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Payout request UUID |
| `payout_number` | `payoutNumber` | `VARCHAR(50)` | No | None | Unique constraint | Unique index on payout code | Reference | Code (`"PAYOUT-..."`) |
| `vendor_id` | `vendorId` | `UUID` | No | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index on `vendor_id` | Multi-Tenant | Beneficiary vendor |
| `settlement_batch_id`| `settlementBatchId`| `UUID` | Yes | None | FK -> `settlement_batches(id)` | FK index | Traceability | Parent settlement run |
| `payout_account_id`| `payoutAccountId`| `UUID` | No | None | FK -> `vendor_payout_accounts(id)` | FK index | Destination | Destination bank/UPI account |
| `amount` | `amount` | `DECIMAL(12, 2)`| No | None | CHECK `amount > 0` | None | Financial | Net payout disbursement amount |
| `currency` | `currency` | `VARCHAR(3)` | No | `'INR'` | None | None | Financial | Currency code |
| `status` | `status` | `VARCHAR(30)` | No | `'REQUESTED'` | CHECK `status IN ('REQUESTED','PROCESSING','PROCESSED','FAILED')`| Index on `(vendor_id, status)` | State | Transfer status |
| `gateway_payout_id`| `gatewayPayoutId`| `VARCHAR(100)`| Yes | None | Unique constraint | Unique index on bank transfer reference | Banking | Bank UTR / transfer reference |
| `failure_reason` | `failureReason` | `TEXT` | Yes | None | None | None | Diagnostic | Rejection/failure details |
| `processed_at` | `processedAt` | `TIMESTAMPTZ` | Yes | None | None | None | Banking | Confirmation timestamp |
| `created_at` | `createdAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Immutable | Request timestamp |
| `updated_at` | `updatedAt` | `TIMESTAMPTZ` | No | `now()` | None | None | Auditable | Modification timestamp |

---

# Domain 12B: Promotional Coupons & Budget Ledger (Appendix D)

### 28. `coupon_campaigns`
Promotional coupon campaign definitions with funding source isolation, discount calculation bounds, and budget caps.
- **Physical Table**: `coupon_campaigns` | **Prisma Model**: `CouponCampaign`

| Column Name | Prisma Field | Type & Precision | Nullable | Default | Keys & Constraints | Indexes & Justification | Audit / Sensitivity | Purpose & Example |
|---|---|---|---|---|---|---|---|---|
| `id` | `id` | `UUID` | No | `gen_random_uuid()` | Primary Key | PK index | Internal ID | Campaign UUID |
| `code` | `code` | `VARCHAR(50)` | Yes | None | Unique constraint | Unique index | Promotions | Customer-facing coupon code |
| `name` | `name` | `VARCHAR(150)` | No | None | None | None | Display | Internal campaign name |
| `description` | `description` | `TEXT` | Yes | None | None | None | Display | Offer terms description |
| `status` | `status` | `VARCHAR(30)` | No | `'DRAFT'` | CHECK `IN ('DRAFT','PENDING_APPROVAL','APPROVED','SCHEDULED','ACTIVE','PAUSED','ENDED','REJECTED','ARCHIVED')` | Index `(status, starts_at, ends_at)` | Lifecycle | Campaign workflow state |
| `funding_source` | `fundingSource` | `VARCHAR(20)` | No | `'ONE_KEEP'` | CHECK `IN ('ONE_KEEP','VENDOR','MIXED')` | None | Accounting | Subsidy payer (`ONE_KEEP` vs `VENDOR`) |
| `distribution_mode` | `distributionMode` | `VARCHAR(30)` | No | `'PROMO_CODE'` | CHECK `IN ('PROMO_CODE','AUTO_APPLY','CLAIM_TO_WALLET')` | None | Distribution | Code vs wallet vs auto-apply |
| `discount_type` | `discountType` | `VARCHAR(20)` | No | None | CHECK `IN ('FIXED_AMOUNT','PERCENTAGE')` | None | Pricing | Flat paise or % bps discount |
| `fixed_amount_paise` | `fixedAmountPaise` | `INTEGER` | Yes | None | CHECK `>= 0` | None | Financial | Flat discount in paise |
| `percentage_basis_points` | `percentageBasisPoints` | `INTEGER` | Yes | None | CHECK `0..10000` | None | Financial | Percentage in bps (`1000` = 10%) |
| `max_discount_paise` | `maxDiscountPaise` | `INTEGER` | No | None | CHECK `>= 0` | None | Financial | Maximum discount cap in paise |
| `min_eligible_subtotal_paise` | `minEligibleSubtotalPaise` | `INTEGER` | No | `0` | CHECK `>= 0` | None | Eligibility | Minimum eligible basket subtotal |
| `total_budget_paise` | `totalBudgetPaise` | `INTEGER` | Yes | None | CHECK `>= 0` | None | Accounting | Campaign hard spend limit |
| `reserved_budget_paise` | `reservedBudgetPaise` | `INTEGER` | No | `0` | CHECK `>= 0` | None | Concurrency | Budget held by pending checkouts |
| `spent_budget_paise` | `spentBudgetPaise` | `INTEGER` | No | `0` | CHECK `>= 0` | None | Accounting | Budget finalized on paid orders |
| `max_redemptions` | `maxRedemptions` | `INTEGER` | Yes | None | CHECK `>= 1` | None | Cap | Total redemption cap |
| `redemption_count` | `redemptionCount` | `INTEGER` | No | `0` | CHECK `>= 0` | None | Metric | Redeemed count |
| `per_customer_limit` | `perCustomerLimit` | `INTEGER` | No | `1` | CHECK `>= 1` | None | Eligibility | Max redemptions per user |
| `stack_with_vendor_discount` | `stackWithVendorDiscount` | `BOOLEAN` | No | `true` | None | None | Eligibility | Allows stacking with merchant markdowns |
| `vendor_id` | `vendorId` | `UUID` | Yes | None | FK -> `vendors(id)` ON DELETE RESTRICT | Index `(vendor_id)` | Multi-Tenant | Sponsoring vendor if `VENDOR` funded |
| `eligible_vendor_ids` | `eligibleVendorIds` | `JSONB` | No | `'[]'` | None | None | Eligibility | Allowed vendor UUID array |
| `eligible_category_ids` | `eligibleCategoryIds` | `JSONB` | No | `'[]'` | None | None | Eligibility | Allowed category UUID array |
| `eligible_listing_ids` | `eligibleListingIds` | `JSONB` | No | `'[]'` | None | None | Eligibility | Allowed listing UUID array |
| `starts_at` | `startsAt` | `TIMESTAMPTZ` | No | None | None | Schedule index | Window | Campaign start time |
| `ends_at` | `endsAt` | `TIMESTAMPTZ` | No | None | CHECK `ends_at > starts_at` | Schedule index | Window | Campaign end time |

### 29. `coupon_grants`, 30. `coupon_redemptions`, 31. `campaign_budget_ledger`
Per-customer snapshotted coupon grants (`coupon_grants`), unique verified-payment redemptions (`coupon_redemptions` with unique `grant_id` and `customer_order_id`), and immutable append-only reserve/spend/release ledger (`campaign_budget_ledger` protected by `trg_prevent_campaign_budget_ledger_mutation`).

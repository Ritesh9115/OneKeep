# ADR 0003: Catalogue, Listing, and Inventory Separation

## Status
Accepted

## Context
A critical failure mode in local e-commerce databases is conflating the canonical identity of a product (e.g. "Coca-Cola 500ml Bottle") with a vendor's commercial offer (e.g. "Vendor A's offer at ₹40 with SKU-123") and the physical stock at a specific retail branch (e.g. "Indiranagar Branch has 14 units on shelf"). Conflating these three concepts prevents multi-vendor catalog reuse, causes stock sync errors between online and offline POS, and breaks pricing history.

## Decision
Establish a strict three-tier relational hierarchy:
1. **Tier 1: Canonical Catalogue (`catalog_products`, `catalog_variants`, `brands`, `product_identifiers`)**:
   - Platform-wide specifications, global manufacturer barcodes (EAN/UPC), and canonical images.
   - Independent of vendors, pricing, and physical store locations.
2. **Tier 2: Vendor Listing & Commercial Offer (`vendor_listings`, `listing_variants`, `listing_attribute_values`)**:
   - The vendor-specific commercial proposition.
   - Contains seller SKU, custom listing title, listing status, MRP, and selling price.
   - References `catalog_products.id` as an optional foreign key (allowing vendors to offer canonical items or publish unlinked, unique local offerings).
3. **Tier 3: Branch Inventory Balance (`inventory_balances`, `inventory_movements`, `stock_reservations`)**:
   - Physical stock units held at a specific `vendor_branches.id` for a specific `listing_variants.id`.
   - Shared concurrently between online eCommerce checkouts and offline in-store POS cashiers.

## Alternatives Considered
- *Single "Products" Table with Vendor ID*: Traditional simple eCommerce model. Fails when 50 local grocery stores sell the identical Amul butter, requiring duplicate product data entry and preventing centralized catalog management.
- *Virtual Inventory / Drop-shipping Model*: Tracking inventory only at the vendor level without branch specificity. Fails because customer pickup and 30-minute hyper-local delivery depend on physical branch stock availability.

## Consequences
- **Positive**: High catalog reusability, seamless multi-vendor listing for identical products, unified online/POS inventory, clean separation between commercial pricing and physical logistics.
- **Negative**: Requires multi-table joins for full product page rendering; easily optimized via composite indexes and caching.

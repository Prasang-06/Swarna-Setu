# AURIVON — Home Delivery & Fulfilment Architecture
**Document Version:** 1.0.0  
**Scope:** Module 09B — Shop & Deliver + Shop & Collect Coexistence  
**Marketplace Brand:** AURIVON  

---

## 1. Executive Summary & Core Paradigm

AURIVON operates as a luxury multi-vendor jewellery and bullion marketplace. Fulfilment is fundamentally bi-modal:
1. **Shop & Collect (Showroom Collection — Module 09):** High-touch, in-store customer collection accompanied by physical inspection, gemstone verification, biometric/government photo identification check, and single-use collection passcode redemption.
2. **Shop & Deliver (Home Delivery — Module 09B):** Secure door-to-door delivery with tamper-evident packaging, insured courier tracking, real-time dispatch milestones, and one-time delivery passcode (OTP) verification upon handover.

Module 09B extends Module 09 without replacing or breaking any existing showroom collection workflow. Both fulfilment methods coexist seamlessly at the product catalogue, shopping bag, checkout, order lifecycle, and inventory management layers.

---

## 2. Product-Level Fulfilment Eligibility & Backward Compatibility

Each product in the AURIVON catalogue specifies its eligible fulfilment method via `products.fulfilment_options`:
- `collect_only`: Product can strictly be collected at the jeweller's physical showroom branch. Ideal for ultra-high-ticket bespoke solitaires, uncut diamond necklaces, or items requiring tailored in-person sizing.
- `deliver_only`: Product is dispatched exclusively via insured courier delivery (e.g., standard catalogue bullion coins or lightweight daily-wear pieces stored in central vaults).
- `both`: Customer freely chooses between showroom collection or home delivery at checkout.

### Backward-Compatibility Safeguard
To guarantee 100% backward compatibility with legacy products created prior to Module 09B:
- The database column `products.fulfilment_options` defaults to `'collect_only'` (`DEFAULT 'collect_only'::text`).
- All pre-existing products in the database default to showroom collection, preventing unintended dispatch obligations for existing jeweller inventory.

---

## 3. Customer Delivery Address Architecture & Immutability

Customers manage saved delivery addresses in their private account dashboard (`/customer/account` and checkout):
- **Database Table:** `customer_addresses`
- **Ownership & Tenant Isolation:** Every address is bound to `customer_id = auth.uid()` via PostgreSQL Row-Level Security (RLS). Cross-customer reading or modification is blocked at the database engine level.
- **Single Default Rule:** A database partial unique index (`uq_customer_addresses_single_default`) guarantees that at most one active address per customer can have `is_default = true`. Setting a new default atomically clears prior defaults.
- **Soft-Archive:** Customer addresses are soft-deleted via `deleted_at = now()` rather than permanently purged. This preserves historical referential integrity while hiding archived addresses from active checkout selectors.

### Immutable Order Delivery Snapshot
When a customer places a home delivery order, the destination address is duplicated verbatim into `order_delivery_details`:
- `order_delivery_details` stores: `recipient_name`, `phone`, `alternate_phone`, `address_line1`, `address_line2`, `landmark`, `city`, `state`, `postal_code`, `country_code`, and `delivery_instructions`.
- This record is permanently bound to the specific `order_id` and is **immutable**. Subsequent edits, deletions, or profile changes by the customer will never alter the legal destination snapshot recorded at checkout.

---

## 4. Multi-Vendor Order Grouping & Partitioning

AURIVON supports unified multi-vendor carts:
1. A customer can place a single checkout operation containing items from multiple distinct jeweller showrooms.
2. The platform generates a shared `orderGroupId` (UUID), linking the collection of vendor orders.
3. For each distinct jeweller showroom (`shop_id`):
   - A distinct, autonomous `Order` record is created.
   - An independent invoice reference (`order_number`) is generated.
   - Separate seller fulfilment obligations, SLA timers, and inventory reservations apply.
   - An independent `Shipment` record is created for each seller order opting for home delivery.
4. If a customer orders from Jeweller A and Jeweller B simultaneously, Jeweller A dispatches via Blue Dart, while Jeweller B dispatches via Sequel Logistics. Neither vendor's dispatch status or fulfillment delay affects the other.

---

## 5. Non-Fabricating Shipping Calculation Engine

AURIVON strictly prohibits hardcoding or inventing fictitious shipping fees:
- Each showroom defines its delivery configuration in `shop_delivery_settings`:
  - `delivery_enabled`: Master switch allowing or disabling home delivery.
  - `rate_type`: Calculation model (`flat_rate`, `weight_based`, `order_value_tiered`, `free`, `pending_quotation`, `unconfigured`).
  - `base_rate`: Base delivery fee.
  - `free_shipping_threshold`: Minimum order subtotal qualifying for ₹0 shipping.
  - `serviceable_pincodes`: Array of serviced Indian postal PIN codes (empty array denotes nationwide serviceability).
- **Checkout Enforcement:**
  - If a showroom has `rate_type: 'unconfigured'` or `rate_type: 'pending_quotation'`, checkout for home delivery is **halted**. An actionable error instructs the customer to select showroom collection or contact the showroom.
  - If the customer's PIN code is not present in `serviceable_pincodes` (when populated), the checkout rejects the order with an explicit serviceability message.
  - Shipping amounts are never fabricated as ₹0 unless explicitly configured as free or qualifying for the verified free shipping threshold.

---

## 6. Inventory Reservation & Double-Spend Protection

Fulfilment parity across both methods guarantees total inventory safety:
1. **Checkout Reservation:**
   - On order placement, inventory is atomically reserved in `product_inventory` (`quantity_reserved += quantity`).
   - An `inventory_movements` record is recorded with movement type `order_reservation`.
   - `quantity_on_hand` remains unchanged, representing physical items held in the showroom or vault.
2. **Showroom Collection Handover (Module 09):**
   - In-store staff verifies the collection passcode.
   - `quantity_on_hand -= quantity` and `quantity_reserved -= quantity`.
   - Movement type: `order_fulfillment`.
3. **Home Delivery Completion (Module 09B):**
   - Delivery agent enters the customer's 6-digit delivery OTP at the door.
   - The verified handover atomically decrements both:
     - `quantity_on_hand -= quantity`
     - `quantity_reserved -= quantity`
   - Movement type: `order_fulfillment`.
4. **Order Cancellation or Return to Origin (RTO):**
   - If an order is cancelled prior to dispatch or returned to origin:
     - `quantity_reserved -= quantity`
     - Movement type: `order_release` (or `restock` on returned shipments).
   - Overselling and phantom stock errors are mathematically impossible.

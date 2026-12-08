# AURIVON — PRODUCT TAXONOMY, VARIANTS & INVENTORY ENGINE

**Module:** 15 (Phases 2, 3 & 4)  
**Key Code Files:**
- [`lib/catalogue/materials.ts`](../../lib/catalogue/materials.ts)
- [`lib/catalogue/purchasing.ts`](../../lib/catalogue/purchasing.ts)
- [`lib/catalogue/schemas.ts`](../../lib/catalogue/schemas.ts)
- [`lib/catalogue/variants-pricing-sync.ts`](../../lib/catalogue/variants-pricing-sync.ts)
- [`lib/inventory/atomic.ts`](../../lib/inventory/atomic.ts)
- [`actions/catalogue.ts`](../../actions/catalogue.ts)
- [`actions/inventory.ts`](../../actions/inventory.ts)
- [`actions/orders.ts`](../../actions/orders.ts)
- [`lib/payments/service.ts`](../../lib/payments/service.ts)

---

## 1. Material Taxonomy, Styles & Compare-At Anti-Fabrication

1. **Canonical Material Classification (`PRODUCT_MATERIAL_TYPES`)**:
   - `artificial`, `imitation`, `fashion`, `oxidised`, `gold_plated`, `silver`, `sterling_silver`, `gold`, `diamond`, `platinum`, `gemstone`, `other`.
   - `normalizeProductMaterial()` normalizes legacy/spreadsheet aliases (`"925 Sterling"` -> `"sterling_silver"`, `"Brass"` -> `"imitation"`, `"Oxidized Silver"` -> `"oxidised"`, `"Rose Gold Plated"` -> `"gold_plated"`).
   - `resolvePricingMetalBucket()` cleanly maps materials to `ProductPricingProfile.metalType` so artificial/oxidised/plated pieces use `"fashion"` manual fixed pricing without breaking bullion gold rate links.
2. **Style & Occasion Classification**:
   - Supports fashion-first filters and product tags: `Traditional`, `Modern`, `Minimal`, `Ethnic`, `Oxidised`, `Bridal`, `Contemporary`, `Kundan & Polki` and occasions `Everyday`, `Office Wear`, `Party Wear`, `Festive`, `Wedding`, `Engagement`, `Anniversary`, `Gifting`.
3. **Strict Compare-At MRP Validation**:
   - `resolveCompareAtDiscount(unitPrice, compareAtPrice)` ONLY returns savings (`savingsInr`, `discountPercent`) when `compareAtPrice > unitPrice > 0`. Equal, zero, or inverted compare-at values are rejected server-side (`createProductAction`, `updateProductAction`, `validateCatalogueImport`) and never rendered.

---

## 2. Optional Product Variants & Fixed INR Price Sync

- `ProductVariant` stores optional variant SKUs, option labels (`Size`, `Colour / Finish`), prices (`priceInr`), weights, and stock allocation.
- When creating or updating a ready-stock item with `fixedPriceInr > 0` and `purchaseMode !== "quote_only"`, `syncManualFixedPriceForProduct` atomically upserts `ProductPricingProfile` (`pricingMode: "manual_fixed"`) and creates the active `ProductPriceSnapshot` (`isCurrent: true`) inside the same transaction.
- Checkout (`checkoutProductAction`, `checkoutMultiVendorAction`) validates selected `variantId` ownership/active state and applies variant pricing & SKU cleanly.

---

## 3. Atomic Ready-Stock Inventory & Safe Restock Guarantees

| Operation | Mechanism | Concurrency / Safety Guarantee |
| :--- | :--- | :--- |
| **Checkout Reservation** | `reserveInventoryAtomic` | Executes conditional SQL `UPDATE public.product_inventory SET quantity_reserved = quantity_reserved + $1 WHERE id = $2 AND (quantity_on_hand - quantity_reserved) >= $1`. Throws `ConflictError` if concurrent transaction took remaining units (`0` rows updated). Logs immutable `reservation_hold` movement. |
| **Unpaid Reservation TTL** | `orders.reserved_until` + `releaseExpiredOrderReservations` | Stamps 30-minute checkout reservation window (`CHECKOUT_RESERVATION_TTL_MINUTES = 30`). Sweep releases expired unpaid `pending_payment` reservations cleanly. |
| **Payment Capture Commit** | `commitReservedInventoryOnPayment` | Triggered inside `processPaymentWebhook` transaction upon verified capture. Idempotent via `orders.inventory_committed_at`; deducts `quantity_on_hand` & `quantity_reserved`, increments `quantity_sold`, logs `order_sale_commit`, and syncs `Product.availabilityStatus` (`in_stock` / `low_stock` / `reserved` / `out_of_stock`). |
| **Cancellation & Payment Failure** | `restockCancelledOrderInventory` | Idempotent via `orders.inventory_released_at`. **Blocks automatic restocking** if any shipment on the order is already `dispatched`, `in_transit`, `out_for_delivery`, or `delivered` without `return_initiated` / `returned_to_origin`! |
| **Low-Stock Alerts** | `getLowStockAlerts` (`actions/inventory.ts`) | Computes live `quantityOnHand - quantityReserved <= COALESCE(lowStockThreshold, policyDefault)` per shop and platform-wide. |

---

## 4. Implementation Status Breakdown

- **Implemented:** All material, style/occasion, compare-at pricing, variant CRUD, atomic SQL reservation, payment commit, restock safety, expiry sweep, and low-stock alert endpoints.
- **Tested locally:** Unit-tested via `tests/catalogue/module15-fashion-first.test.ts` (mocked Prisma transactions verifying concurrency rejection, dispatch-blocked restock, idempotent commit, and independent material/purchase mode policy) + `tests/catalogue/validation.test.ts` + `tests/catalogue/module05b-unit.test.ts`.
- **Not tested:** Live concurrent Postgres row-lock integration test (blocked by stopped local Docker Postgres daemon `127.0.0.1:54322`).
- **Requires production deployment:** Scheduling periodic cron call to `releaseExpiredOrderReservations` / admin sweep after production deployment.

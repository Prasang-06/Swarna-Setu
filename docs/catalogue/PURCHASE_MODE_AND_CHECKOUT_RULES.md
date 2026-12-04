# AURIVON — Purchase Mode, Checkout & Fulfilment Rules

**Source of Truth:**  
- Purchasing Policy Engine: `lib/catalogue/purchasing.ts` (`resolveProductPurchasePolicy`, `normalizePurchaseMode`, `isProductCustomisationAvailable`)  
- Payment Posture & Gateway Guard: `lib/payments/config.ts` (`getPaymentGatewayPosture`, `isLivePaymentGatewayConfigured`)  
- Server Order Execution: `actions/orders.ts` (`checkoutProductAction`, `checkoutMultiVendorAction`, `convertQuotationToOrderAction`)  
- Checkout UI: `app/checkout/page.tsx`, `app/checkout/checkout-view.tsx`

---

## 1. Product Purchase Modes

Every listing resolves a deterministic customer experience without overriding seller explicit choice using material alone:

| Mode (Seller Config / Spreadsheet) | Normalized Value | Customer UI CTAs | Behaviour |
| :--- | :--- | :--- | :--- |
| `DIRECT_PURCHASE` | `direct_buy` | **Buy Now** · **Add to Cart** | Enables immediate checkout when price, inventory, showroom status, and fulfilment are valid. Allowed for artificial/fashion, silver, diamond, and **seller-configured gold**. |
| `QUOTATION_REQUIRED` | `quote_only` | **Request Quotation** | Opens quotation enquiry workflow (`Customisation Details`, `Customer Notes`, `Submit Enquiry`) feeding Module 09 Formal Quotation -> Acceptance -> Collection/Fulfilment. Direct checkout is blocked server-side. |
| `both` | `both` | **Buy Now** · **Add to Cart** · **Request Quotation** | Allows customers either to buy ready stock online immediately or request a showroom quotation/customisation. |
| *(Unset / Smart Default)* | `null` | Material & status fallback | Non-gold ready fixed-price items default to `direct_buy`; fine gold bullion items and `made_to_order` / `custom_order` / `on_enquiry` pieces default to `quote_only`. |

### Hard Safety Blockers (Override All Toggles)
Direct Purchase (`canDirectBuy`) is blocked regardless of `purchaseMode` if:
1. Product `status` is not `active`/`published`, or shop `verificationStatus !== "verified"` / `sellingStatus !== "active"`.
2. `availabilityStatus` is `out_of_stock`, `unavailable`, `reserved`, `made_to_order`, `custom_order`, or `on_enquiry`.
3. `trackInventory` is true and available stock (`quantityOnHand - quantityReserved`) is `<= 0` or missing an inventory row.
4. `pricingMode === "quote_only"`, `isRateUnavailable`, or confirmed `unitPrice <= 0`.
5. `fulfilmentOptions === "deliver_only"` when showroom `deliveryEnabled` / `ShopDeliverySetting` is not configured.

---

## 2. Consistent CTAs Across Storefront & Mobile

All storefront surfaces (`ProductCard`, `ProductDetailView`, `CompareView`, `SavedDrawer`, Search, Category, and Shop pages) render unified labels:
- Direct Buy CTA: **Buy Now** and **Add to Cart**
- Quotation CTA: **Request Quotation**
- Unpriced / Quotation Price Label: **Price on Request**
- Customisation Badge: **Customisation Available** (or **Standard Design**)

---

## 3. Payment & Fulfilment Safety Rules

1. **No Simulated Payments & Production Gateway Guard:**
   - AURIVON never fabricates `payment_confirmed` or `captured` status on client actions. Capture occurs strictly via cryptographic HMAC-SHA256 verified webhooks (`/api/payments/webhook`).
   - When `NODE_ENV === "production"` and live gateway credentials (`PAYMENT_PROVIDER_KEY` and `PAYMENT_PROVIDER_SECRET`) are missing:
     - `getPaymentGatewayPosture().checkoutBlocked` evaluates `true`.
     - Server actions `checkoutProductAction`, `checkoutMultiVendorAction`, and `convertQuotationToOrderAction` reject requests with `PAYMENT_GATEWAY_NOT_CONFIGURED` (`503`).
     - `CheckoutView` disables order submission and advises the customer to use **Request Quotation** until live gateway credentials are active.
2. **Delivery Option Visibility & Validation:**
   - **Home Delivery (Shop & Deliver)** is displayed in checkout **only** when `product.fulfilmentOptions !== "collect_only"` **AND** the showroom has enabled `Shop.deliveryEnabled` with a configured `ShopDeliverySetting` (`rateType !== "unconfigured" && rateType !== "pending_quotation"`).
   - **Showroom Collection (Shop & Collect)** generates a verifiable `CLP-XXXX-XXXX` pass code and deducts inventory atomically upon showroom handover.
3. **Atomic Stock Reservation:**
   - Direct checkout locks and increments `ProductInventory.quantityReserved` inside a database transaction (`Prisma.$transaction`) and records an `InventoryMovement` (`order_reservation`), preventing overselling across concurrent buyers and multi-vendor cart orders.

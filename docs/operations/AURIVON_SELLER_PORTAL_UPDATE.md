# AURIVON — SELLER PORTAL & BULK IMPORT UPDATE

**Module:** 15 (Phase 5)  
**Key Code Files:**
- [`app/seller/seller-product-modal.tsx`](../../app/seller/seller-product-modal.tsx)
- [`app/seller/seller-dashboard-view.tsx`](../../app/seller/seller-dashboard-view.tsx)
- [`app/seller/components/seller-orders-panel.tsx`](../../app/seller/components/seller-orders-panel.tsx)
- [`lib/catalogue/csv-import.ts`](../../lib/catalogue/csv-import.ts)
- [`actions/catalogue.ts`](../../actions/catalogue.ts)

---

## 1. Dynamic Add / Edit Product Workflow

Updated [`SellerProductModal`](../../app/seller/seller-product-modal.tsx):
- **Primary Material Selection:** Sellers choose `Artificial`, `Imitation`, `Fashion Jewellery`, `Oxidised`, `Gold-Plated`, `925 Silver`, `Silver`, `Gold`, `Diamond`, `Platinum`, `Gemstone`, or `Other`.
- **Progressive Fine-Metal Fields:** When Artificial/Fashion/Oxidised/Gold-Plated/Silver is selected, bullion weight inputs (`grossWeight`, `netWeight`) collapse neatly behind an optional `+ Add Optional Gross / Net Weight (grams)` expander while opening automatically for fine `Gold` / `Platinum` or when editing weight-populated items.
- **Independent Purchase Mode & Pricing:** Sellers configure `purchaseMode` (`DIRECT_PURCHASE`, `QUOTATION_REQUIRED`, or `Both`), fixed INR selling price (`fixedPriceInr`), valid `compareAtPrice`, low-stock alert threshold (`lowStockThreshold`), customisation eligibility, same-day delivery toggle + prep time (minutes), style & occasion multi-select chips, and optional variants (`+ Add Variant` with option name, option value, SKU, variant price, and opening stock).

---

## 2. Seller Dashboard & Low-Stock Operational Controls

Updated [`SellerDashboardView`](../../app/seller/seller-dashboard-view.tsx):
- Surfaces a **Fashion-First Storefront & Inventory Alerts** workspace card on `Overview` with quick actions (`Add Product`, `Inventory (N Low)` deep-linking directly to the `low_stock` filter, and `Delivery & Orders`).
- Fetches live `lowStockAlerts` via `getShopLowStockAlertsAction(activeShopId)` showing product title, SKU, available vs threshold, and a one-click `Restock SKU` trigger opening `SellerInventoryModal`.

---

## 3. Seller Delivery Management Panel

Updated [`SellerOrdersPanel`](../../app/seller/components/seller-orders-panel.tsx):
- Expands **Configure Home Delivery** with:
  - Primary city (`Nagpur` default) and Showroom Dispatch Origin PIN code.
  - Preferred Third-Party Delivery Partner dropdown populated from `listThirdPartyPartnerStatusesAction()` (`manual_dispatch` ready; external hyperlocal partners clearly labelled when awaiting environment credentials).
  - **Same-Day Hyperlocal Delivery** toggle with IST cut-off time (`HH:MM`), order prep minutes, same-day fee, max radius km, and serviceable same-day PIN codes.
  - **Emergency Delivery Pause / Suspend** toggle with customer-facing suspension reason.

---

## 4. Bulk CSV / XLSX Catalogue Import

Extended [`lib/catalogue/csv-import.ts`](../../lib/catalogue/csv-import.ts) & [`actions/catalogue.ts`](../../actions/catalogue.ts):
- Preserves existing CSV/XLSX + ZIP image matching while supporting `Compare At Price` (`compareAtPrice > price` strictly enforced), `Low Stock Threshold`, `Same-Day Eligible`, `Style`, `Occasion`, and canonical `materialType` population alongside `fixedPriceInr`!

---

## 5. Implementation Status Breakdown

- **Implemented:** All Seller Modal fields, variant draft builder, low-stock overview alerts, extended Seller Delivery Management UI, and spreadsheet import field extensions.
- **Tested locally:** TypeScript compilation, ESLint (`0` errors), bulk CSV validation tests (`tests/catalogue/validation.test.ts` + `module15-fashion-first.test.ts`), and route rendering checks.
- **Not tested:** Live authenticated seller session end-to-end mutations against running PostgreSQL (Docker Desktop stopped during this run).
- **Requires external credentials:** Automated dispatch booking via external courier partners (currently uses `manual_dispatch` or dev-only `mock_courier`).

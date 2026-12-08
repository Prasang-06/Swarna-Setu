# AURIVON — HYPERLOCAL & SAME-DAY DELIVERY IMPLEMENTATION (MODULE 09B EXTENSION)

**Module:** 15 (Phases 7 & 8)  
**Target Market:** Nagpur, Maharashtra, India (extensible zone architecture)  
**Key Code Files:**
- [`lib/fulfilment/delivery-eligibility.ts`](../../lib/fulfilment/delivery-eligibility.ts)
- [`lib/fulfilment/shipping-calculator.ts`](../../lib/fulfilment/shipping-calculator.ts)
- [`lib/fulfilment/partners.ts`](../../lib/fulfilment/partners.ts)
- [`lib/fulfilment/courier/registry.ts`](../../lib/fulfilment/courier/registry.ts)
- [`actions/fulfilment.ts`](../../actions/fulfilment.ts)
- [`app/api/fulfilment/webhook/[provider]/route.ts`](../../app/api/fulfilment/webhook/%5Bprovider%5D/route.ts)
- [`app/admin/components/admin-payments-shipments-panels.tsx`](../../app/admin/components/admin-payments-shipments-panels.tsx)

---

## 1. Central Delivery Eligibility Engine

Implemented cleanly in [`evaluateDeliveryEligibilityCore`](../../lib/fulfilment/delivery-eligibility.ts) and invoked across customer PIN checks (`checkProductPinDeliveryAction`), checkout validation (`calculateOrderShipping`), and product cards:

1. **Five Explicit Non-Fabricated Outcomes**:
   - `SAME_DAY_AVAILABLE`
   - `STANDARD_DELIVERY`
   - `SHOP_COLLECTION`
   - `DELIVERY_UNAVAILABLE`
   - `SELLER_CONFIRMATION_REQUIRED`
2. **Strict Same-Day Eligibility Checklist**:
   - Product is `active`, `stockMode === "standard"`, and ready stock is available (`inStock !== false`).
   - Product opted into `sameDayEligible === true`.
   - Seller has enabled delivery AND `sameDayEnabled === true` AND `deliverySuspended === false`.
   - Destination 6-digit PIN matches shop `sameDayPincodes` OR an active `DeliveryZone` with `sameDaySupported === true`.
   - Current wall-clock time evaluated strictly in **IST (`Asia/Kolkata`)** via `isBeforeIstCutoff(cutoffHHMM)` is strictly prior to the shop's configured cut-off time (default `16:00 IST`). After cut-off -> clearly falls back to `STANDARD_DELIVERY` (`reasonCode: "AFTER_SAME_DAY_CUTOFF"`).
   - Configured courier/hyperlocal partner passes environment configuration check (`isPartnerConfiguredInEnvironment`).

---

## 2. Third-Party Delivery Partner Adapters & Fail-Closed Guardrails

Updated [`lib/fulfilment/partners.ts`](../../lib/fulfilment/partners.ts) & [`lib/fulfilment/courier/registry.ts`](../../lib/fulfilment/courier/registry.ts):
- **`manual_dispatch`:** Authorized showroom-managed dispatch / local runner workflow (always available).
- **`mock_courier`:** Restricted strictly to `NODE_ENV !== "production"` or explicit `ALLOW_MOCK_COURIER=true` (blocks fake bookings in production!).
- **External Third-Party Hyperlocal & Courier Registry:** Pre-registered blueprints (`shadowfax_hyperlocal`, `borzo_local`, `porter_local`, `delhivery_express`, `shiprocket_agg`) remain **fail-closed** until their required environment secrets (`*_API_KEY` / `*_TOKEN` + `*_WEBHOOK_SECRET`) are provisioned.
- Existing signed HMAC webhook ingestion route (`/api/fulfilment/webhook/[provider]`) enforces constant-time signature checks and deduplicates events via `(shipment_id, event_code, occurred_at)`.

---

## 3. Admin Nagpur Zone & Failure Governance

Extended [`AdminShipmentsPanel`](../../app/admin/components/admin-payments-shipments-panels.tsx):
- **Nagpur Delivery Zone Matrix:** Displays seeded configurable Nagpur zones (`NGP-CENTRAL`, `NGP-WEST`, `NGP-SOUTH`, `NGP-EAST-NORTH`) with safe admin toggles for `sameDaySupported`. By design, zones start with `sameDaySupported = false` until operational partners & sellers go live.
- **Third-Party Partner Readiness Table:** Surfaces live environment credential status for every courier adapter.
- **Delivery Failure Filters & Reservation Sweep:** Filter shipments by `delivery_attempt_failed`, `undeliverable`, `returned_to_origin`, override stuck shipments with mandatory audit logs, and run `Sweep Expired Reservations` on stale unpaid checkouts.

---

## 4. Implementation Status Breakdown

- **Implemented:** Eligibility core, IST cut-off math, checkout `same_day` fee/cutoff guard, partner environment restrictions, Nagpur zone schema & admin UI, seller same-day configuration UI, and PDP PIN checker.
- **Tested locally:** Deterministic Vitest assertions covering before/after IST cut-off, out-of-stock, invalid PINs, suspended delivery, and production blocking of `mock_courier`.
- **Requires external credentials:** Live API dispatch bookings & automated rider webhooks from Shadowfax / Borzo / Porter / Delhivery / Shiprocket.
- **Requires founder decision:** Commercial SLA, per-zone same-day fee subsidies, and go-live approval per Nagpur zone.

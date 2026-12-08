# AURIVON — MODULE 15 REMAINING BLOCKERS & GO-LIVE GATES

**Date:** 2026-12-08  
**Environment Audited:** Local development (`04-development/Swarna-Setu`)

---

## 1. Requires Local Runtime / Infrastructure Step Before DB E2E Testing

1. **Docker Desktop Daemon Stopped on Host (`127.0.0.1:54322` Unreachable)**:
   - **Impact:** Local Supabase Postgres containers were stopped during this session, preventing live execution of forward-only migration [`20261208000001_module15_fashion_first_evolution.sql`](../../supabase/migrations/20261208000001_module15_fashion_first_evolution.sql) and live Postgres E2E Vitest suites (`tests/database/*`, `tests/orders/*`, `tests/fulfilment/*`).
   - **Resolution:** Start Docker Desktop / `supabase start`, apply `20261208000001_module15_fashion_first_evolution.sql` to local DB, and execute DB E2E suites.

---

## 2. Requires External Credentials (Fail-Closed by Design)

1. **Third-Party Hyperlocal & National Courier API Credentials**:
   - **Adapters Waiting for Credentials (`lib/fulfilment/partners.ts`):**
     - `shadowfax_hyperlocal` (`SHADOWFAX_API_KEY`, `SHADOWFAX_WEBHOOK_SECRET`)
     - `borzo_local` (`BORZO_API_TOKEN`, `BORZO_WEBHOOK_SECRET`)
     - `porter_local` (`PORTER_API_KEY`, `PORTER_WEBHOOK_SECRET`)
     - `delhivery_express` (`DELHIVERY_API_TOKEN`, `DELHIVERY_WEBHOOK_SECRET`)
     - `shiprocket_agg` (`SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_WEBHOOK_SECRET`)
   - **Current Safe Behavior:** `manual_dispatch` (showroom rider / self-managed courier) works today; `mock_courier` is restricted strictly to non-production / `ALLOW_MOCK_COURIER=true`. Automated third-party booking endpoints fail closed until live partner accounts and HTTP transport calls are wired cleanly.
2. **Production Payment Gateway Credentials**:
   - Razorpay / payment gateway merchant credentials + `PAYMENT_WEBHOOK_SECRET` required before production direct-buy payments can capture.
3. **Outbound Transactional Email / Notification Worker Credentials**:
   - SMTP / Resend API keys required for automated seller dispatch & customer order notifications.

---

## 3. Requires Founder / Operations Decisions Before Nagpur Public Rollout

1. **Same-Day Delivery Zone Activation (`public.delivery_zones`)**:
   - Four Nagpur zones (`NGP-CENTRAL`, `NGP-WEST`, `NGP-SOUTH`, `NGP-EAST-NORTH`) are seeded with `same_day_supported = false` by default so customers are never promised unavailable same-day slots. Founder/Operations must activate specific zones inside **Admin -> Collection & Shipments** once courier partner contracts & seller SLAs are signed.
2. **Commercial Same-Day SLA & Fee Rules**:
   - Confirm marketplace default IST cut-off window (default `16:00`), rider fee subsidies, and free-shipping thresholds per seller tier.
3. **Featured Showrooms & Initial Fashion-First Seller Catalogue**:
   - Onboard initial artificial/fashion & oxidised Nagpur sellers with real photos, verified fixed INR prices, and tracked stock counts.

---

## 4. Requires Production Deployment Governance

1. **Production Migration Execution**: Apply `20261208000001_module15_fashion_first_evolution.sql` to production Supabase only after staging verification and backup snapshot.
2. **Cron Job / Scheduled Expiry Sweep**: Schedule `releaseExpiredOrderReservations` (e.g., every 10–15 minutes) to release abandoned unpaid checkout reservations (`reserved_until < now()`).
3. **Production Env Guard**: Verify `ALLOW_MOCK_COURIER` is unset/false in Vercel Production so mock courier never handles live orders.
